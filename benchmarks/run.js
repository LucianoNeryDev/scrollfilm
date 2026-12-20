// Runs the benchmark: node benchmarks/run.js [--runs 5] [--browsers chromium,firefox,webkit]
//   [--impls scrollfilm,scrollfilm-video,video,images] [--out benchmarks/results/<name>]
// Needs benchmarks/media (node benchmarks/prepare.js) and Playwright's browsers.
//
// Each run is a fresh headless browser, a 1280x720 page, and the same scripted
// scroll: a slow drag, a fast flick forward, a fast flick back, then twelve
// jumps to fixed positions. The page records, at every refresh, the frame the
// scroll asks for and the frame on screen. Node samples the memory (PSS) and
// CPU time of the browser's processes from /proc. Runs are interleaved
// (run 1 of every browser and implementation, then run 2, ...) to spread the
// host's background load across them.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus, freemem, loadavg, release, totalmem } from 'node:os';
import { parseArgs } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { chromium, firefox, webkit } from 'playwright';

const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '5' },
    browsers: { type: 'string', default: 'chromium,firefox,webkit' },
    impls: { type: 'string', default: 'scrollfilm,scrollfilm-video,video,images' },
    out: { type: 'string', default: `benchmarks/results/${new Date().toISOString().slice(0, 10)}` },
    // Re-runs these browsers and implementations into an existing results
    // folder, replacing their earlier runs and keeping the others.
    replace: { type: 'boolean', default: false },
  },
});
const TYPES = { chromium, firefox, webkit };
const ARGS = { chromium: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], firefox: [], webkit: [] };
const PORT = 5198;
const root = new URL('..', import.meta.url).pathname;
// Resolves once the server listens; fails if it exits first (its port taken
// by another server would otherwise answer the requests unnoticed).
const listening = (server, port) => new Promise((ok, fail) => {
  server.stdout.once('data', ok);
  server.once('exit', (code) => fail(new Error(`the test server on port ${port} exited (${code}): is the port in use?`)));
});
const server = spawn(process.execPath, [`${root}scripts/serve.js`, 'benchmarks', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
await listening(server, PORT);

// ---------- the browser's processes, from /proc ----------
const CLK = 100; // USER_HZ on Linux
function children() {
  const parent = new Map();
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, 'utf8');
      parent.set(Number(d), Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]));
    } catch { /* gone */ }
  }
  const mine = new Set([process.pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [pid, pp] of parent) if (!mine.has(pid) && mine.has(pp)) { mine.add(pid); grew = true; }
  }
  mine.delete(process.pid);
  mine.delete(server.pid);
  return [...mine];
}
function sample() {
  let pss = 0, cpu = 0;
  for (const pid of children()) {
    try {
      const m = /Pss:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'));
      if (m) pss += Number(m[1]) * 1024;
      const f = readFileSync(`/proc/${pid}/stat`, 'utf8').slice(0).split(') ')[1].split(' ');
      cpu += (Number(f[11]) + Number(f[12])) / CLK;
    } catch { /* gone */ }
  }
  return { pss, cpu };
}

// ---------- the scroll, played in the page ----------
// [seconds, position 0..1, easing] keyframes: linear for the drag, ease-out
// for the flicks, as a finger lets go.
const PROFILE = [
  { name: 'rest', from: 0, to: 0, s: 0.5 },
  { name: 'slow drag', from: 0, to: 0.25, s: 4, ease: 'linear', moving: true },
  { name: 'rest', from: 0.25, to: 0.25, s: 1 },
  { name: 'flick', from: 0.25, to: 0.85, s: 0.6, ease: 'out', moving: true },
  { name: 'rest', from: 0.85, to: 0.85, s: 1.5 },
  { name: 'flick back', from: 0.85, to: 0.15, s: 0.6, ease: 'out', moving: true },
  { name: 'rest', from: 0.15, to: 0.15, s: 1.5 },
];
const JUMPS = [0.62, 0.08, 0.91, 0.33, 0.77, 0.2, 0.5, 0.97, 0.03, 0.44, 0.69, 0.27];

function playProfile(profile) {
  return new Promise((resolve) => {
    const b = window.bench, max = document.documentElement.scrollHeight - innerHeight;
    const trace = [];
    let t0 = 0, last = 0;
    const tick = (now) => {
      if (!t0) t0 = now;
      const t = (now - t0) / 1000;
      let at = 0, seg = -1, p = 0;
      for (let i = 0; i < profile.length; i++) {
        const s = profile[i];
        if (t < at + s.s) {
          const u = (t - at) / s.s, e = s.ease === 'out' ? 1 - (1 - u) ** 3 : u;
          seg = i; p = s.from + (s.to - s.from) * e;
          break;
        }
        at += s.s;
      }
      // What the page shows now answers the scroll set at the last refresh.
      trace.push([+(now - t0).toFixed(2), last ? +(now - last).toFixed(2) : 0, seg < 0 ? profile.length - 1 : seg, b.target(), b.shown]);
      last = now;
      if (seg < 0) { resolve(trace); return; }
      scrollTo(0, Math.round(p * max));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function jumps(list) {
  const b = window.bench, max = document.documentElement.scrollHeight - innerHeight;
  const out = [];
  for (const p of list) {
    scrollTo(0, Math.round(p * max));
    await new Promise((r) => requestAnimationFrame(r));
    const want = b.target(), t0 = performance.now();
    let ms = null;
    while (performance.now() - t0 < 5000) {
      await new Promise((r) => requestAnimationFrame(r));
      if (b.shown === want) { ms = performance.now() - t0; break; }
    }
    out.push(ms === null ? null : +ms.toFixed(1));
    await new Promise((r) => setTimeout(r, 300));
  }
  return out;
}

// ---------- one run ----------
async function once(browserName, impl, run) {
  if (freemem() < 700 * 2 ** 20) throw new Error('less than 700 MiB of free memory: stopped');
  const browser = await TYPES[browserName].launch({ args: ARGS[browserName] });
  const result = { browser: browserName, version: browser.version(), impl, run, loadavg: loadavg()[0] };
  let peak = 0, timer = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    // Bytes of media answered, from Content-Length (the test server sets it
    // on every file). Request.sizes() undercounted 600 parallel image requests.
    let media = 0;
    page.on('response', (res) => {
      if (!res.url().includes('/benchmarks/media/') || res.url().endsWith('sizes.json') || res.status() !== 200) return;
      media += Number(res.headers()['content-length'] || 0);
    });
    timer = setInterval(() => { peak = Math.max(peak, sample().pss); }, 200);
    await page.goto(`http://localhost:${PORT}/benchmarks/page.html?impl=${impl}`);
    await page.waitForFunction(() => window.bench && (window.bench.readyAt || window.bench.error) && window.bench.shown >= 0
      || window.bench?.error, null, { timeout: 120000 });
    const ready = await page.evaluate(() => ({ firstMs: window.bench.firstAt, readyMs: window.bench.readyAt, error: window.bench.error,
      backend: window.bench.backend, rvfc: window.bench.rvfc }));
    Object.assign(result, ready);
    if (ready.error) throw new Error(ready.error);
    await page.waitForTimeout(500);
    const cpu0 = sample().cpu;
    result.trace = await page.evaluate(playProfile, PROFILE);
    const late = await page.evaluate(() => window.bench.error);
    if (late) throw new Error(late);
    result.cpuSeconds = +(sample().cpu - cpu0).toFixed(2);
    result.jumps = await page.evaluate(jumps, JUMPS);
    result.pssEnd = sample().pss;
    result.pssPeak = Math.max(peak, result.pssEnd);
    result.mediaBytes = media;
    result.status = 'ok';
  } catch (e) {
    result.status = 'failed';
    result.error = e.message.split('\n')[0];
  } finally {
    clearInterval(timer);
    await browser.close();
  }
  return result;
}

// ---------- metrics ----------
const pct = (xs, q) => {
  const s = xs.filter((x) => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
};
function metrics(r) {
  if (r.status !== 'ok') return {};
  const rows = r.trace.slice(1); // the first has no frame time
  const dt = rows.map((x) => x[1]);
  const m = {
    refreshes: rows.length,
    frameP50: pct(dt, 0.5), frameP95: pct(dt, 0.95), frameP99: pct(dt, 0.99),
    longFrames: rows.filter((x) => x[1] > 25).length, // over 1.5 refreshes at 60 Hz
    cpuSeconds: r.cpuSeconds,
    firstMs: +r.firstMs.toFixed(0), readyMs: +r.readyMs.toFixed(0),
    jumpP50: pct(r.jumps, 0.5), jumpMax: r.jumps.some((x) => x === null) ? null : Math.max(...r.jumps),
    jumpTimeouts: r.jumps.filter((x) => x === null).length,
    pssPeakMiB: +(r.pssPeak / 2 ** 20).toFixed(0), mediaMB: +(r.mediaBytes / 1e6).toFixed(2),
  };
  // Per moving segment, with the rest after it (the catch-up counts).
  PROFILE.forEach((seg, i) => {
    if (!seg.moving) return;
    const key = seg.name.replace(/ (.)/g, (_, c) => c.toUpperCase());
    const moving = rows.filter((x) => x[2] === i);
    const after = rows.filter((x) => x[2] === i + 1);
    let fresh = 0, biggest = 0, prev = moving[0]?.[4];
    for (const x of moving) {
      if (x[4] !== prev) { fresh++; biggest = Math.max(biggest, Math.abs(x[4] - prev)); prev = x[4]; }
    }
    const lag = [...moving, ...after].map((x) => (x[4] < 0 ? null : Math.abs(x[3] - x[4])));
    const caught = after.find((x) => x[4] === x[3]);
    m[`${key}NewImage`] = +(fresh / moving.length).toFixed(3); // refreshes with a new image while the scroll moves
    m[`${key}BiggestStep`] = biggest; // frames skipped between two images in a row
    m[`${key}LagP95`] = pct(lag, 0.95); // frames between the scroll and the picture
    m[`${key}CatchUpMs`] = caught ? +(caught[0] - after[0][0]).toFixed(0) : null; // after the scroll stops
  });
  return m;
}

// ---------- main ----------
const runs = Number(values.runs);
const browsers = values.browsers.split(',');
const impls = values.impls.split(',');
const results = [];
const out = values.out.startsWith('/') ? values.out : `${root}${values.out}`;
mkdirSync(out, { recursive: true });
for (let run = 1; run <= runs; run++) {
  for (const b of browsers) {
    for (const impl of impls) {
      const r = await once(b, impl, run);
      r.metrics = metrics(r);
      results.push(r);
      const m = r.metrics;
      console.log(`run ${run} ${b} ${impl}: ${r.status}${r.error ? ` (${r.error})` : ''} `
        + (r.status === 'ok' ? `p95 ${m.frameP95} ms, flick new-image ${m.flickNewImage}, jump p50 ${m.jumpP50} ms, PSS ${m.pssPeakMiB} MiB` : ''));
    }
  }
}
server.kill();

const pkg = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const pw = JSON.parse(readFileSync(`${root}node_modules/playwright/package.json`, 'utf8')).version;
const sizes = JSON.parse(readFileSync(`${root}benchmarks/media/sizes.json`, 'utf8'));
const host = {
  cpu: cpus()[0].model, cores: cpus().length, memoryGiB: +(totalmem() / 2 ** 30).toFixed(1), kernel: release(),
  node: process.version, playwright: pw, scrollfilm: pkg.version,
  commit: spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root }).stdout?.toString().trim() || null, headless: true, gpu: 'none: SwiftShader (Chromium), software (Firefox, WebKit)',
};
const date = new Date().toISOString();
for (const r of results) r.date = date;
let kept = [], keptTraces = [];
if (values.replace) {
  const old = JSON.parse(readFileSync(`${out}/runs.json`, 'utf8'));
  const redone = (r) => browsers.includes(r.browser) && impls.includes(r.impl);
  kept = old.runs.filter((r) => !redone(r)).map((r) => ({ date: old.date, ...r }));
  keptTraces = gunzipSync(readFileSync(`${out}/traces.csv.gz`)).toString().trim().split('\n').slice(1)
    .filter((line) => { const [b, i] = line.split(','); return !redone({ browser: b, impl: i }); });
}
const all = [...kept, ...results];
const versions = Object.fromEntries(all.filter((r) => r.version).map((r) => [r.browser, r.version]));
writeFileSync(`${out}/runs.json`, `${JSON.stringify({ date, host, versions, media: sizes, profile: PROFILE, jumps: JUMPS,
  runs: all.map(({ trace, ...r }) => r) }, null, 1)}\n`);
const keys = [...new Set(all.flatMap((r) => Object.keys(r.metrics)))];
const csv = [['browser', 'version', 'impl', 'run', 'status', 'loadavg', ...keys].join(',')];
for (const r of all) csv.push([r.browser, r.version, r.impl, r.run, r.status, r.loadavg.toFixed(2), ...keys.map((k) => r.metrics[k] ?? '')].join(','));
writeFileSync(`${out}/runs.csv`, `${csv.join('\n')}\n`);
const traces = ['browser,impl,run,ms,frame_ms,segment,target,shown', ...keptTraces];
for (const r of results) for (const x of r.trace ?? []) traces.push([r.browser, r.impl, r.run, ...x].join(','));
writeFileSync(`${out}/traces.csv.gz`, gzipSync(`${traces.join('\n')}\n`));
console.log(`results in ${out}`);
