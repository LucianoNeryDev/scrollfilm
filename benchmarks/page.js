// One way of scrubbing a film with the scroll, picked by ?impl=:
//   scrollfilm         the library, WebCodecs where the browser has it
//   scrollfilm-video   the library's fallback: Media Source Extensions and a <video>
//   video              a plain <video> (the MP4 downloaded first, as a blob),
//                      its currentTime set to the scroll's frame whenever it is not seeking
//   images             one JPEG per frame, all loaded first, drawn on a 2D canvas
// Each sets window.bench.shown to the frame on screen; run.js drives the scroll.
const impl = new URLSearchParams(location.search).get('impl');
const track = document.querySelector('.track');
const { frames: n } = await (await fetch('media/sizes.json')).json();
const FPS = 30;
const bench = window.bench = { impl, n, shown: -1, firstAt: 0, readyAt: 0, error: null };
const show = (i) => {
  bench.shown = i;
  if (!bench.firstAt) bench.firstAt = performance.now();
};
export const target = () => {
  const r = track.getBoundingClientRect();
  const p = Math.min(1, Math.max(0, -r.top / (r.height - innerHeight)));
  return Math.round(p * (n - 1));
};
bench.target = target;

function surface(tag) {
  const el = document.createElement(tag);
  el.className = 'surface';
  track.append(el);
  return el;
}

try {
  if (impl.startsWith('scrollfilm')) {
    const { Film } = await import('/src/index.js');
    const film = window.film = new Film(surface('canvas'), {
      forceVideo: impl === 'scrollfilm-video', forceCanvas2d: impl === 'scrollfilm-2d', reducedMotion: impl === 'scrollfilm-direct',
    });
    film.onDraw = ({ frame }) => show(frame);
    film.onError = (e) => { bench.error = String(e); };
    const loaded = film.load('media/film/manifest.json');
    film.follow(track);
    await loaded;
    bench.backend = film.state().backend;
  } else if (impl === 'video') {
    const v = surface('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = URL.createObjectURL(await (await fetch('media/video.mp4')).blob());
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(v.error); });
    v.onerror = () => { bench.error = `video error ${v.error.code}: ${v.error.message}`; };
    // The frame on screen: the time of the last finished seek, and where the
    // browser has requestVideoFrameCallback, the frame it presents (WebKit
    // 27.2 doesn't call it for a paused video's seeks, so both are needed).
    v.addEventListener('seeked', () => show(Math.floor(v.currentTime * FPS + 1e-3)));
    if ('requestVideoFrameCallback' in v) {
      const cb = (now, m) => { show(Math.min(n - 1, Math.floor(m.mediaTime * FPS + 1e-3))); v.requestVideoFrameCallback(cb); };
      v.requestVideoFrameCallback(cb);
    }
    let asked = -1;
    const tick = () => {
      const f = target();
      if (f !== asked && !v.seeking) { asked = f; v.currentTime = (f + 0.5) / FPS; }
      requestAnimationFrame(tick);
    };
    v.currentTime = 0.5 / FPS;
    requestAnimationFrame(tick);
    bench.rvfc = 'requestVideoFrameCallback' in v;
  } else if (impl === 'images') {
    const c = surface('canvas');
    c.width = 1280; c.height = 720;
    const ctx = c.getContext('2d', { alpha: false });
    const imgs = Array.from({ length: n }, (_, i) => {
      const im = new Image();
      im.src = `media/frames/${String(i + 1).padStart(4, '0')}.jpg`;
      return im;
    });
    await Promise.all(imgs.map((im) => (im.complete ? null : new Promise((r) => { im.onload = r; im.onerror = r; }))));
    let drawn = -1;
    const tick = () => {
      const f = target();
      if (f !== drawn && imgs[f].naturalWidth) { ctx.drawImage(imgs[f], 0, 0, 1280, 720); drawn = f; show(f); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  } else {
    throw new Error(`unknown impl ${impl}`);
  }
  bench.readyAt = performance.now();
} catch (e) {
  bench.error = String(e);
}
