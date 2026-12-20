// Records the demo for the README: node scripts/capture.js [FILM_DIR]
// Plays the demo in headless Firefox, steps the scroll through the film and
// writes docs/media/demo.webp, an animated loop. FILM_DIR is a film to show
// (default: demo/film); the README's capture uses the generated benchmark
// film (node benchmarks/prepare.js).
// Needs ffmpeg with libwebp, and Playwright's Firefox.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { firefox } from 'playwright';

const root = new URL('..', import.meta.url).pathname;
const film = process.argv[2];
const demoFilm = `${root}demo/film`;
const kept = film && existsSync(demoFilm) ? `${demoFilm}.kept` : null;
if (film) {
  if (kept) renameSync(demoFilm, kept);
  cpSync(film, demoFilm, { recursive: true });
}
const PORT = 5195;
// Resolves once the server listens; fails if it exits first (its port taken
// by another server would otherwise answer the requests unnoticed).
const listening = (server, port) => new Promise((ok, fail) => {
  server.stdout.once('data', ok);
  server.once('exit', (code) => fail(new Error(`the test server on port ${port} exited (${code}): is the port in use?`)));
});
const server = spawn(process.execPath, [`${root}scripts/serve.js`, 'demo', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
const shots = mkdtempSync(join(tmpdir(), 'scrollfilm-capture-'));
try {
  await listening(server, PORT);
  const browser = await firefox.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.goto(`http://localhost:${PORT}/demo/?debug`);
  await page.waitForFunction(() => window.film?.frame >= 0, null, { timeout: 60000 });
  const { top, len } = await page.evaluate(() => {
    const t = document.querySelector('.track');
    return { top: t.offsetTop, len: t.offsetHeight - innerHeight };
  });
  // 60 steps from the top of the film to 90% of it, eased at both ends.
  const STEPS = 60;
  for (let k = 0; k < STEPS; k++) {
    const u = k / (STEPS - 1), p = 0.02 + 0.88 * (0.5 - Math.cos(Math.PI * u) / 2);
    await page.evaluate((y) => scrollTo(0, y), Math.round(top + p * len));
    await page.waitForTimeout(90);
    await page.screenshot({ path: join(shots, `${String(k).padStart(3, '0')}.png`) });
  }
  await browser.close();
  const ff = (...a) => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: 'inherit' });
    if (r.status) throw new Error('ffmpeg failed');
  };
  ff('-framerate', '15', '-i', join(shots, '%03d.png'), '-vf', 'scale=640:-2:flags=lanczos',
    '-c:v', 'libwebp_anim', '-loop', '0', '-quality', '55', '-compression_level', '6', `${root}docs/media/demo.webp`);
  console.log('docs/media/demo.webp written');
} finally {
  server.kill();
  rmSync(shots, { recursive: true, force: true });
  if (film) {
    rmSync(demoFilm, { recursive: true, force: true });
    if (kept) renameSync(kept, demoFilm);
  }
}
