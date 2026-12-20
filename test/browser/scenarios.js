// Checks of the player's error and teardown paths, each in a fresh page of
// test/browser/index.html, run by scripts/browser-test.js in every engine.
// A scenario throws to fail. The film is demo/film (npm run demo:film).

const FILM = '/demo/film/manifest.json';
const PAGE = '/test/browser/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Frames the page has drawn: waits for the first.
const firstFrame = (page, timeout = 20000) => page.waitForFunction(() => window.film?.frame >= 0, null, { timeout });

export const scenarios = [
  {
    // A decoder that takes the configuration and then fails on every frame,
    // as Chromium's GPU decoder does under SwiftShader: the film goes on with
    // a software decoder instead of giving up.
    name: 'a decoder failing every frame is replaced by a software one',
    webcodecs: true,
    async run(page, base) {
      await page.addInitScript(() => {
        const Real = globalThis.VideoDecoder;
        if (!Real) return;
        globalThis.VideoDecoder = class extends Real {
          constructor(init) { super(init); this.init = init; }
          configure(c) {
            this.broken = c.hardwareAcceleration !== 'prefer-software';
            super.configure(c);
          }
          decode(chunk) {
            if (!this.broken) { super.decode(chunk); return; }
            queueMicrotask(() => {
              if (this.state === 'closed') return;
              this.close();
              this.init.error(new DOMException('Decoding error.', 'EncodingError'));
            });
          }
        };
      });
      await page.goto(base + PAGE);
      await page.evaluate(async (src) => {
        const { Film } = await import('/src/index.js');
        window.film = new Film(document.querySelector('canvas'), { debug: true });
        window.film.load(src);
        window.film.follow(document.querySelector('.track'));
      }, FILM);
      await firstFrame(page);
      const s = await page.evaluate(() => window.film.state());
      if (s.acceleration !== 'prefer-software') throw new Error(`decoding with ${s.acceleration}`);
    },
  },
  {
    // destroy() ends the follow() loop: nothing keeps refreshing, and the
    // <video> of the fallback stays out of the page.
    name: 'destroy() stops follow() and removes the video',
    async run(page, base) {
      for (const forceVideo of [false, true]) {
        await page.goto(base + PAGE);
        const r = await page.evaluate(async ([src, forceVideo]) => {
          const { Film, playback } = await import('/src/index.js');
          if (!forceVideo && await playback(src) !== 'webcodecs') return 'skip';
          const film = window.film = new Film(document.querySelector('canvas'), { debug: true, forceVideo });
          film.load(src);
          film.follow(document.querySelector('.track'));
          return 'ok';
        }, [FILM, forceVideo]);
        if (r === 'skip') continue;
        await firstFrame(page);
        const after = await page.evaluate(async () => {
          const film = window.film;
          film.destroy();
          await new Promise((r) => setTimeout(r, 100));
          const a = film.stats.refreshes;
          await new Promise((r) => setTimeout(r, 400));
          return { refreshes: film.stats.refreshes - a, videos: document.querySelectorAll('video').length };
        });
        if (after.refreshes) throw new Error(`${after.refreshes} refreshes after destroy() (video: ${forceVideo})`);
        if (after.videos) throw new Error(`${after.videos} <video> left in the page (video: ${forceVideo})`);
      }
    },
  },
  {
    // destroy() while a part is still downloading: the download is cancelled
    // and the promise load() returned settles, instead of hanging for good.
    name: 'destroy() cancels downloads and settles load()',
    async run(page, base) {
      await page.route('**/demo/film/*.bin*', () => {}); // never answered
      await page.goto(base + PAGE);
      const r = await page.evaluate(async (src) => {
        const { Film } = await import('/src/index.js');
        const film = new Film(document.querySelector('canvas'));
        const loaded = film.load(src);
        await new Promise((r) => setTimeout(r, 500));
        film.destroy();
        return Promise.race([loaded.then(() => 'settled', () => 'settled'), new Promise((r) => setTimeout(() => r('hanging'), 3000))]);
      }, FILM);
      if (r !== 'settled') throw new Error(`load() is ${r} after destroy()`);
    },
  },
  {
    // Two load() calls in a row, the first answered last (a slow network,
    // or the screen turned twice): the film plays the one asked for last.
    name: 'the last load() wins over a slower earlier one',
    async run(page, base) {
      await page.route('**/slow/film/*', async (route) => {
        await sleep(800);
        const name = new URL(route.request().url()).pathname.split('/').pop();
        await route.fulfill({ path: new URL(`../../demo/film/${name}`, import.meta.url).pathname });
      });
      await page.goto(base + PAGE);
      const playing = await page.evaluate(async (src) => {
        const { Film } = await import('/src/index.js');
        const film = new Film(document.querySelector('canvas'));
        await Promise.all([film.load('/slow/film/manifest.json'), film.load(src)]);
        return new URL(film.source.base).pathname;
      }, FILM);
      if (playing !== '/demo/film/') throw new Error(`playing ${playing}`);
    },
  },
  {
    // A frame whose upload throws is still closed: a frame kept open stalls
    // a hardware decoder, which has only a few.
    name: 'a frame is closed even when its upload throws',
    webcodecs: true,
    async run(page, base) {
      await page.goto(base + PAGE);
      page.on('pageerror', () => {}); // the thrown uploads are reported, as they should be
      await page.evaluate(async (src) => {
        const { Film } = await import('/src/index.js');
        const film = window.film = new Film(document.querySelector('canvas'));
        const loading = film.load(src);
        await new Promise((r) => { const t = setInterval(() => { if (film.renderer) { clearInterval(t); r(); } }, 5); });
        const upload = film.renderer.upload;
        window.thrown = [];
        film.renderer.upload = (vf) => {
          if (window.thrown.length < 3) { window.thrown.push(vf); throw new Error('upload failed'); }
          return upload(vf);
        };
        film.follow(document.querySelector('.track'));
        await loading;
      }, FILM);
      await firstFrame(page);
      const open = await page.evaluate(() => window.thrown.filter((vf) => vf.codedWidth > 0).length);
      if (open) throw new Error(`${open} frames left open`);
    },
  },
];
