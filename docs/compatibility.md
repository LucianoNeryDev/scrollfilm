# Browser compatibility

What has been tested, how, and what hasn't. "Tested" means a run that
played the film and checked what it showed; nothing here is inferred from a
browser's feature list alone.

## Automated: `npm run test:browser`

Headless Playwright 1.65.1 builds on Linux (Debian 12, x86-64, no GPU),
run on 2026-12-20 against the code on `dev`. Each run plays the demo, scrolls
to six positions and checks that the film comes to rest on the exact frame
the scroll asks for; then the error, teardown and accessibility checks of
`test/browser/scenarios.js` run in a fresh page each.

| Engine (Playwright build) | Plays through | Renderer | Demo at rest on the exact frame | `<video>` path (forced) | Scenarios |
|---|---|---|---|---|---|
| Chromium 159.0.8154.6 (headless shell) | WebCodecs | WebGL2 on SwiftShader | yes | yes | 9 of 9 |
| Chromium 159.0.8154.6, `forceCanvas2d` | WebCodecs | 2D canvas | yes | | |
| Firefox 159.0 | WebCodecs | WebGL2 (software) | yes | yes | 9 of 9 |
| WebKit 27.2 (Linux build) | WebCodecs | WebGL2 (software) | yes | yes | 9 of 9 |

Notes:

- Chromium 143.0.7499.4 (Playwright 1.57 headless shell) under SwiftShader:
  its default H.264 decoder accepted the film and failed on every frame. With
  0.3.0 the film never showed (3 of 3 runs, no frame decoded). The player now
  retries with `hardwareAcceleration: 'prefer-software'` (*unreleased*): the
  same runs then showed the film (3 of 3). A scenario reproduces the failure
  in every engine.
- WebKit's Linux build couldn't decode a plain H.264 MP4 in a `<video>`
  element (`MEDIA_ERR_DECODE`, see [benchmarks](../benchmarks/README.md)),
  though it plays the same stream through WebCodecs and through Media Source
  Extensions. This is a property of that build, not known for Safari.
- These builds are not the browsers people install: Playwright's WebKit is
  not Safari, and its Firefox is patched for automation.
- The [benchmarks](../benchmarks/README.md) ran the same three engines and
  record frame times and memory, with the same limits.

## By hand, by the author (not re-run for this page)

| Device | Browser | Plays through | Source |
|---|---|---|---|
| Samsung Galaxy A14 4G (Helio G80, Android) | Chrome | WebCodecs | November 2026, real swipes over `adb`; numbers in the [README](../README.md) and [how it works](how-it-works.md) |
| Samsung Galaxy A14 4G | Firefox for Android | `<video>` (no `VideoDecoder`) | November 2026, same method |

## Not tested

- Safari on iPhone, iPad or Mac, on any version.
- Chrome, Edge or Samsung Internet on Android phones other than the A14,
  Chrome on ChromeOS, Edge on Windows, any browser on macOS or Windows.
- Any real GPU, any hardware video decoder on a desktop, any refresh rate
  other than 60 Hz.
- Touch input and real scrolling on a desktop; the automated runs scroll
  with `scrollTo()`.
- Screen readers.

## What the platforms should support

From MDN's browser compatibility data (read 2026-12-20), not tested here:

- `VideoDecoder` (the full player): Chrome and Edge 94, Firefox 130 on
  desktop, Safari 16.4 and later on macOS and iOS. Firefox for Android has
  none.
- `MediaSource` (the `<video>` path): every current desktop browser and
  Firefox for Android. Safari on iPhone has no `MediaSource` (only
  `ManagedMediaSource`, from iOS 17.1, which scrollfilm doesn't use), so an
  iPhone before iOS 16.4 can play the film neither way: `supported()` is
  `false` there, and the page should show its poster.
