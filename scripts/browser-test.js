// Plays the demo in headless browsers and checks the film decodes and follows
// the scroll, then runs the error and teardown checks of
// test/browser/scenarios.js: npm run demo:film, then npm run test:browser.
// Needs the playwright package (a dev dependency) and its browsers
// (npx playwright install chromium firefox webkit). A browser that will not
// launch is reported as skipped; if none launches the run fails.
//
// ONLY=<run name> runs one; RESULTS=<file> writes what each run found as JSON.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { chromium, firefox, webkit } from 'playwright';
import { scenarios } from '../test/browser/scenarios.js';

const PORT = 5199;
// Resolves once the server listens; fails if it exits first (its port taken
// by another server would otherwise answer the requests unnoticed).
const listening = (server, port) => new Promise((ok, fail) => {
  server.stdout.once('data', ok);
  server.once('exit', (code) => fail(new Error(`the test server on port ${port} exited (${code}): is the port in use?`)));
});
const server = spawn(process.execPath, [new URL('./serve.js', import.meta.url).pathname, 'demo', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
await listening(server, PORT);
const origin = `http://localhost:${PORT}`;
const base = `${origin}/demo/?debug`;
const SWIFTSHADER = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const results = [];
let failed = false;

async function launch(name, type, args) {
  try {
    return await type.launch({ args });
  } catch (e) {
    console.log(`${name}: skipped (${e.message.split('\n')[0]})`);
    results.push({ run: name, status: 'skipped', reason: e.message.split('\n')[0] });
    return null;
  }
}

async function check(name, type, args = [], query = '') {
  const browser = await launch(name, type, args);
  if (!browser) return;
  const result = { run: name, engine: type.name(), version: browser.version(), query };
  results.push(result);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(base + query);
    result.playback = await page.evaluate(async () => {
      const { playback } = await import('/src/index.js');
      return playback('film/manifest.json');
    });
    if (!result.playback) {
      result.status = 'unsupported';
      console.log(`${name}: no way to play H.264 here, the page says so`);
      return;
    }
    await page.waitForFunction(() => window.film?.frame >= 0, null, { timeout: 30000 });
    const seen = new Set();
    const height = await page.evaluate(() => document.querySelector('.track').offsetHeight - innerHeight);
    const top = await page.evaluate(() => document.querySelector('.track').offsetTop);
    for (const p of [0.1, 0.35, 0.6, 0.9, 0.5, 0.2]) {
      await page.evaluate((y) => scrollTo(0, y), top + height * p);
      // At rest: on the whole frame nearest the scroll, drawn alone.
      await page.waitForFunction((goal) => {
        const f = window.film, s = f.state(), n = f.source.n;
        return Math.abs(f.time - goal) <= 0.5 / (n - 1) + 1e-9 && s.position === s.target && Number.isInteger(s.position)
          && s.frame === s.position && f.stats.mix === 0;
      }, p, { timeout: 40000 });
      const s = await page.evaluate(() => window.film.state());
      seen.add(s.frame);
    }
    const s = await page.evaluate(() => window.film.state());
    Object.assign(result, { renderer: s.renderer, backend: s.backend, acceleration: s.acceleration });
    if (errors.length) throw new Error(errors.join('; '));
    if (s.backend !== (query.includes('video') ? 'video' : 'webcodecs')) throw new Error(`played through ${s.backend}`);
    if (seen.size < 6) throw new Error(`settled on ${seen.size} distinct frames, expected 6`);
    result.status = 'ok';
    console.log(`${name}: ok (${browser.version()}; ${s.renderer}, ${s.backend}${s.acceleration ? `, ${s.acceleration}` : ''}; frames ${[...seen].join(', ')})`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  } catch (e) {
    failed = true;
    result.status = 'failed';
    result.error = e.message.split('\n')[0];
    const s = await page.evaluate(() => ({ state: window.film?.state(), error: window.film?.stats?.error })).catch((err) => String(err));
    console.log(`${name}: FAILED ${e.message}`, JSON.stringify(s), errors.slice(0, 3));
  } finally {
    await browser.close();
  }
}

async function checkScenarios(name, type, args = []) {
  const browser = await launch(name, type, args);
  if (!browser) return;
  const result = { run: name, engine: type.name(), version: browser.version(), scenarios: {} };
  results.push(result);
  try {
    for (const sc of scenarios) {
      const context = await browser.newContext();
      const page = await context.newPage();
      try {
        await page.goto(`${origin}/test/browser/index.html`);
        if (sc.webcodecs && !(await page.evaluate(() => typeof VideoDecoder !== 'undefined'))) {
          result.scenarios[sc.name] = 'skipped: no VideoDecoder';
          continue;
        }
        await sc.run(page, origin);
        result.scenarios[sc.name] = 'ok';
        console.log(`${name}: ok, ${sc.name}`);
      } catch (e) {
        failed = true;
        result.scenarios[sc.name] = `failed: ${e.message.split('\n')[0]}`;
        console.log(`${name}: FAILED, ${sc.name}: ${e.message.split('\n')[0]}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

const only = process.env.ONLY;
const run = (n, f, ...a) => (!only || only === n ? f(n, ...a) : null);
await run('chromium', check, chromium, SWIFTSHADER);
await run('chromium-2d', check, chromium, [], '&canvas2d');
await run('firefox', check, firefox);
await run('webkit', check, webkit);
// Without WebCodecs: the same film through Media Source Extensions and a <video>.
await run('chromium-video', check, chromium, SWIFTSHADER, '&video');
await run('firefox-video', check, firefox, [], '&video');
await run('webkit-video', check, webkit, [], '&video');
await run('chromium-scenarios', checkScenarios, chromium, SWIFTSHADER);
await run('firefox-scenarios', checkScenarios, firefox);
await run('webkit-scenarios', checkScenarios, webkit);
server.kill();

if (process.env.RESULTS) writeFileSync(process.env.RESULTS, `${JSON.stringify(results, null, 2)}\n`);
const ran = results.filter((r) => r.status !== 'skipped');
if (!ran.length) {
  console.log('no browser launched: nothing was tested (npx playwright install chromium firefox webkit)');
  failed = true;
}
process.exit(failed ? 1 : 0);
