# scrollfilm

A film you scrub with the scroll, smooth on a cheap phone: a JavaScript
player that decodes H.264 with WebCodecs around the playhead and draws it
with WebGL, with a `<video>` fallback where WebCodecs is missing, and a
command that encodes any video for it.

[![The scrollfilm demo: a generated test film scrubbed by the scroll, with the player's readout and a caption](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/raw/branch/master/docs/media/demo.webp)](https://scrollfilm.lucianonery.dev)

```sh
npm install scrollfilm
```

- **Live demo:** <https://scrollfilm.lucianonery.dev> (an excerpt of the
  Residenza Vela film). The capture above is the same demo with a generated
  test film, recorded by `scripts/capture.js`.
- **Public use:** [Residenza Vela](https://residenza-vela.lucianonery.dev), a
  2,399-frame architectural fly-through. It is a demonstration site by the
  author (the building is invented), and the only public site known to use
  scrollfilm.
- **Write-up:** [how it was built and measured](https://lucianonery.dev/blog/scrollfilm).
- **Release:** 0.3.0 on npm (2026-11-27). This README follows the
  repository; what is marked *unreleased* is not in 0.3.0 (see the
  [changelog](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/src/branch/master/CHANGELOG.md)).

scrollfilm plays a video frame by frame as the page scrolls, forwards and
back, at any speed.

The usual ways to do this both break down on phones. Seeking a `<video>`
element stutters, because browsers aren't built to seek on every scroll
event. A sequence of images, the approach Apple's product pages made famous,
means hundreds of separate downloads.

scrollfilm keeps the film as H.264 and decodes it itself with
[WebCodecs](https://developer.mozilla.org/docs/Web/API/WebCodecs_API):

- **Small window:** only the frames around the playhead are decoded, by the
  device's hardware decoder.
- **Straight to the GPU:** each frame goes from the decoder into a WebGL
  texture.
- **Sticky motion:** the film follows the scroll on a spring that never runs
  past what is decoded, so it glides instead of skipping.
- **Fast flicks and long jumps:** the player decodes only keyframes, which
  stand alone, so this works in both directions.

## Measured on a Galaxy A14

These are the author's measurements from November 2026, not reproduced by
the scripts in this repository (the [benchmarks](#benchmarks) are; they run
on a desktop). They come from real finger swipes (`adb shell input swipe`) on a
low-end Android phone (Helio G80, 60 Hz), with the Residenza Vela film at
864×1536.

"Before" is the same H.264 film when the player decoded every frame the scroll
asked for, drawing through a 2D canvas.

| Swipe | Refreshes with a new image, before | Jump between images (p90), before | scrollfilm: biggest jump | scrollfilm: refreshes stuck while behind |
|---|---|---|---|---|
| slow drag | 73% | 4 frames | 4 frames | 0 |
| medium flick | 16% | 111 frames | 4 frames | 0 |
| flick back | 12% | 176 frames | 4 frames | 0 |

The cost is lag. After a fast scroll the film trails it by up to a second
going forward, and one to two seconds going back, because the phone decodes
about 120 frames a second.

The [how it works](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/src/branch/master/docs/how-it-works.md) page explains what each change fixed
and how it was measured.

## Quick start

You need ffmpeg (with libx264) to encode. To play, a browser with WebCodecs
(Chrome or Edge 94, Safari 16.4, desktop Firefox 130, or later) gets the full
player. Firefox for Android has no `VideoDecoder`: there the same film plays
through Media Source Extensions and a `<video>`, smooth going forward and
slower going back (see [`playback()`](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/src/branch/master/docs/api.md#playbacksource)).

```sh
npm install scrollfilm
npx scrollfilm encode flythrough.mp4 public/film --width 1280
```

This writes `public/film/manifest.json` and the film in parts of at most
16 MiB (`00.bin`, `01.bin`, …), and (*unreleased*) `poster.jpg`, a still to
show where the film can't play.

```html
<section class="track" style="height: 800vh">
  <canvas style="position: sticky; top: 0; width: 100%; height: 100vh"></canvas>
</section>

<script type="module">
  import { Film, supported } from 'scrollfilm';

  const film = new Film(document.querySelector('canvas'));
  if (await supported('/film/manifest.json')) {
    film.load('/film/manifest.json');
    film.follow(document.querySelector('.track'));
  }
</script>
```

`follow()` maps the section's scroll to the film: the first frame shows when
the section's top reaches the top of the screen, and the last frame when its
bottom reaches the bottom. To drive the film yourself, call `film.seek(p)`
with a value from 0 to 1 and then `film.update()` on every animation frame.

## Accessibility

The film is a picture that moves with the scroll, so the page around it has
to carry its meaning and offer a way past it. What the demo does, and what we
suggest:

- **A text alternative.** Keep what the film says in the page as text (the
  demo's notes are ordinary paragraphs, readable by screen readers whether or
  not they are on screen), and mark the canvas `aria-hidden="true"`; or give
  the canvas `role="img"` and an `aria-label`.
- **Reduced motion.** With `prefers-reduced-motion: reduce` the film moves
  straight to the scroll position, with no glide; it still follows the scroll.
  (*Unreleased:* it also follows a change of the setting while the page is
  open; 0.3.0 reads it once.)
  The demo goes further: it shows the poster (`poster.jpg`, written by the
  encoder, *unreleased*) and the notes, downloads nothing, and offers a button to play the
  film.
- **A way past it.** A film over many screens of scrolling is long to cross
  with the keyboard. The demo has a skip link to the content after it.
- **Keyboard scrolling.** The film follows the page's scroll, so Page Down,
  Space, the arrow keys, Home and End move it like any other scroll.
- **A fallback.** Where `supported()` is false or `onError` runs, show the
  poster and the text.

`npm run test:browser` checks the demo's reduced-motion view, its keyboard
path and its fallback in Chromium, Firefox and WebKit. It has not been tried
with a screen reader.

## Benchmarks

[`benchmarks/`](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/src/branch/master/benchmarks)
compares scrollfilm with a plain `<video>` scrubbed through `currentTime` and
with a JPEG sequence, on the same film, in headless Chromium, Firefox and
WebKit: frame times, dropped frames, how often the picture changes, lag,
jump latency, CPU time, memory and download size, with the raw data and the
script that reproduces them. Those runs use software rendering on a desktop
CPU and say nothing about phones or real GPUs; the phone numbers above are
separate.

## Documentation

- [API](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/src/branch/master/docs/api.md): the `Film` class, its options and its hooks (overlays,
  progress, a source per orientation).
- [Encoder](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/src/branch/master/docs/encoder.md): the `scrollfilm encode` options and how to
  choose a size, quality and keyframe interval.
- [How it works](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/src/branch/master/docs/how-it-works.md): decoding around the playhead,
  keyframe travel, the sticky spring, and the measurements behind each choice.
- [Film format](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/src/branch/master/docs/format.md): the manifest and the parts, for writing your
  own encoder.

## Demo

```sh
npm run demo:film     # a generated test clip; or: npm run demo:film -- your.mp4 --width 1280
npm run demo          # http://localhost:5173/demo/
```

Add `?debug` to the demo's address to expose the player as `window.film`.
`npm run build:site` puts the demo in `site/` as a static site; a film in
`site/film/portrait/` and `site/film/landscape/` gets one per orientation.
The scripts go in a folder named by a hash of their content, so they can be
cached for long and a new release still reaches every visitor.

## Tests

```sh
npm test              # unit tests and an ffmpeg encode
npm run test:browser  # the demo in Chromium (WebGL and 2D), Firefox and WebKit, and through a <video>,
                      # plus error, teardown and accessibility checks, headless
```

`test:browser` needs `npm run demo:film` first and Playwright's browsers
(`npx playwright install chromium chromium-headless-shell firefox webkit`).
It fails if no browser launches. `node scripts/capture.js [FILM_DIR]`
records the capture at the top of this page.

## Browser support

The full player needs `VideoDecoder` (Chrome and Edge 94, desktop Firefox
130, Safari 16.4 or later, according to MDN); the `<video>` path needs Media
Source Extensions with H.264. What has actually been tested, and what hasn't
(Safari on any Apple device, most Android phones, real GPUs, screen readers),
is in [compatibility](https://git.lucianonery.dev/LucianoNeryDev/scrollfilm/src/branch/master/docs/compatibility.md).

## Status

One public site uses scrollfilm, the author's Residenza Vela demonstration;
no other deployments are known. It has been measured by hand on one low-end
Android phone (Chrome and Firefox), and is tested automatically in headless
Chromium, Firefox and WebKit on Linux. It hasn't been tried on an iPhone or
any Apple device. It is maintained for our own needs; issues and pull
requests are welcome, with no support commitment.

## License and credit

MIT, © Luciano Nery. If you use it, keep the copyright notice; a credit or a
link to [lucianonery.dev](https://lucianonery.dev) is appreciated.
