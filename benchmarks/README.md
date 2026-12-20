# Benchmarks

A reproducible comparison of scrollfilm with the two usual ways of scrubbing
a film with the scroll, on the same film, in headless Chromium, Firefox and
WebKit.

> **Limits, read first.** These runs are headless, on a desktop CPU, with
> software rendering: SwiftShader in Chromium and software compositing in
> Firefox and WebKit. No GPU or hardware video decoder was used, and no phone
> was tested. Software WebGL in particular is far slower than any real GPU
> (see the Chromium results), and a desktop CPU decodes JPEGs and H.264 much
> faster than a low-end phone. The scroll is scripted (`scrollTo()` at every
> refresh), which is steadier than a finger and never hides an address bar.
> The host was shared with other work while the runs went on; each run
> records the load average. **Do not read these numbers as what a phone or a
> computer with a GPU will do.** They compare the implementations with each
> other on one machine, and they can be reproduced.
>
> The phone measurements in the main README and in
> [how it works](../docs/how-it-works.md) are separate: they were taken by
> hand on a Galaxy A14 with real swipes, and are not reproduced here.

## What is compared

All four play the same 600-frame, 1280×720 synthetic clip (ffmpeg's
`testsrc2`, `gradients` and `life` sources, blended; generated, so it carries
no licence, and it is not camera footage) in a 1280×720 page.

| Name | What it is | Download |
|---|---|---|
| `scrollfilm` | The library, through WebCodecs and WebGL2, with its defaults. | the film: H.264, CRF 20, a keyframe every 16 frames |
| `scrollfilm-direct` | The same with `reducedMotion: true`: no spring, the film goes straight to the scroll position. This isolates decoding from the deliberate glide. | the same |
| `scrollfilm-2d` | The same through the 2D canvas renderer (`forceCanvas2d`). | the same |
| `scrollfilm-video` | The library's fallback without WebCodecs: Media Source Extensions and a `<video>` (`forceVideo`). | the same |
| `video` | A plain `<video>`: the MP4 is downloaded whole first (as a blob), and at every refresh, unless it is still seeking, `currentTime` is set to the frame the scroll asks for. The frame on screen is read with `requestVideoFrameCallback` where the browser has it. | an MP4 with the same x264 settings and `+faststart` |
| `images` | One JPEG per frame (ffmpeg `-q:v 3`), all loaded before the run, the one the scroll asks for drawn on a 2D canvas at every refresh. | 600 JPEGs |

## The run

Each run is a fresh browser and page. Once the film shows and everything has
downloaded, the page plays a fixed scroll and records, at every refresh, the
frame the scroll asks for and the frame on screen:

1. rest, 0.5 s;
2. a slow drag over a quarter of the film, 4 s (about 0.6 frames a refresh);
3. rest, 1 s;
4. a flick forward over 60% of the film, 0.6 s, easing out;
5. rest, 1.5 s;
6. a flick back over 70% of the film, 0.6 s, easing out;
7. rest, 1.5 s.

Then it jumps to twelve fixed positions and times how long until the exact
frame is on screen (up to 5 s each). Runs are interleaved: run 1 of every
browser and implementation, then run 2, and so on.

## Metrics

| Metric | How it is measured |
|---|---|
| refreshes | `requestAnimationFrame` callbacks during the 9.7 s scroll: about 580 at a full 60 Hz. |
| frame time p50/p95/p99 | The time between `requestAnimationFrame` callbacks over the whole scroll. 16.7 ms is a full 60 Hz rate. |
| refreshes over 25 ms | Refreshes that took longer than 1.5 frames at 60 Hz: dropped frames. |
| new image while dragging / flicking | The share of refreshes, while the scroll moves, on which the frame on screen changed. While dragging the scroll asks for about 0.6 new frames a refresh, so 60% is the most possible. |
| biggest step | The most frames skipped between two pictures in a row, during the flick. A picture that jumps far reads as a stutter. |
| lag p95 | Frames between the scroll's frame and the one on screen, during the flick and the rest after it. |
| catch-up | After the scroll stops, how long until the exact frame is on screen ("n/a": not within the 1.5 s rest). |
| jump to exact frame | See above: the time from the jump to the exact frame. For `scrollfilm` this includes its deliberate glide; `scrollfilm-direct` shows the decode time alone. |
| CPU time | User and system CPU time of all the browser's processes during the 9.7 s scroll, from `/proc`. It includes software rendering and compositing. |
| first frame | From navigation to the first frame on screen. |
| peak PSS | The largest proportional set size of all the browser's processes, sampled every 200 ms from `/proc/<pid>/smaps_rollup`. Linux only. |
| downloaded | Bytes of film, MP4 or JPEGs received (response bodies). |

## Reproduce

Needs ffmpeg with libx264, Node 20 or later, Linux (for the memory and CPU
figures) and Playwright's browsers.

```sh
npm ci
npx playwright install chromium chromium-headless-shell firefox webkit
node benchmarks/prepare.js                 # benchmarks/media/, about 62 MB, not in git
node benchmarks/run.js --runs 5 --out benchmarks/results/my-run
node benchmarks/summarize.js benchmarks/results/my-run
```

Options: `--browsers chromium,firefox,webkit`,
`--impls scrollfilm,scrollfilm-direct,scrollfilm-2d,scrollfilm-video,video,images`.
Chromium runs with `--use-angle=swiftshader --enable-unsafe-swiftshader`, as
in `npm run test:browser`.

Each results folder holds `runs.json` (every run: versions, host, settings,
metrics and jump times), `runs.csv` (the metrics, one row per run),
`traces.csv.gz` (every refresh of every run: time, frame time, segment, the
scroll's frame and the frame on screen) and `summary.md`.

## Results

Latest: [2026-12-20, Ryzen 7 5825U, headless](results/2026-12-20-ryzen7-5825u-headless/summary.md),
5 runs of each implementation in Chromium 159, Firefox 159 and WebKit 27.2
(Playwright 1.65.1), of the library at commit `014a51c` (dev after the
decoder and teardown fixes; later changes don't touch playback). Medians,
with the full tables and the raw data behind the link. What they show, within the limits above:

- **Software WebGL is the bottleneck in Chromium here, not decoding.** With
  SwiftShader, uploading each decoded frame to a WebGL texture held the page
  to about 217 refreshes in the 9.7 s scroll instead of about 580, 100–109 of
  them over 25 ms (frame time p95 133 ms). The same player through its 2D
  canvas renderer kept p95 at 16.8 ms. A real GPU
  uploads frames in hardware, so this says nothing about it; it does mean a
  page that ends up on software WebGL would do better with `forceCanvas2d`.
- **The 2D canvas renderer costs memory in Chromium:** 1,422 MiB peak PSS
  against 589 MiB through WebGL, because every decoded frame is kept as an
  `ImageBitmap`.
- **A plain `<video>` skips.** With `currentTime` set whenever it is not
  seeking, it showed a new image on 32–43% of refreshes while the scroll moved
  (against 56–83% for scrollfilm), and its picture jumped by a median of
  73 frames at once during the flick. It caught up as soon as the scroll stopped. WebKit's Linux build
  could not decode the MP4 at all (`MEDIA_ERR_DECODE`), though it played the
  same H.264 through WebCodecs and through Media Source Extensions, so there
  is no `<video>` result for WebKit.
- **On this desktop, the JPEG sequence was the most responsive**: a new image
  on 89% of refreshes during the flick, no lag, the exact frame 11–17 ms
  after a jump. It downloaded 2.9 times as much (37.3 MB against 12.7 MB in
  600 requests) and, in Firefox, peaked at 1,343 MiB. A desktop CPU decodes
  JPEGs far faster than a low-end phone; the phone measurements that led to
  scrollfilm (the main README) are the case this benchmark can't show.
- **scrollfilm trails a fast flick by design.** Its spring is capped at
  4 frames a refresh on a large screen (`cruise`), so after the flick it
  trailed by up to about 240 frames and took about 1.4–1.5 s to arrive in
  Firefox and WebKit, and a jump took 1.6–3.0 s to settle on the exact
  frame. Without the spring
  (`reducedMotion: true`) Firefox and WebKit caught up at once and showed the
  exact frame 67 ms and 111 ms after a jump: on this machine the decoder
  keeps up and the cap is what limits the film. Measuring the decoder and
  setting the cap from it is on the [roadmap](../ROADMAP.md).
- **The `<video>` fallback** (Media Source Extensions) showed a new image on
  38–67% of refreshes during the flick and needed 1.1–1.4 s to settle after
  a jump.
