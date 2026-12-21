// Makes the benchmark's media in benchmarks/media/ (not in git): one
// generated clip, encoded three ways from the same source.
//   film/       scrollfilm encode, its defaults (CRF 20, a keyframe every 16 frames)
//   video.mp4   the same x264 settings in an MP4 with faststart, for <video>
//   frames/     one JPEG per frame (ffmpeg -q:v 3), for an image sequence
// node benchmarks/prepare.js [--frames 600]
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { frames: { type: 'string', default: '600' } } });
const frames = Number(values.frames);
const dir = new URL('./media/', import.meta.url).pathname;
rmSync(dir, { recursive: true, force: true });
mkdirSync(`${dir}frames`, { recursive: true });

const ff = (...args) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], { stdio: 'inherit' });
  if (r.status) throw new Error(`ffmpeg failed: ${args.join(' ')}`);
};

// A synthetic clip: moving test pattern (with a frame counter in the corner),
// drifting gradients and a cellular automaton for fine changing detail. It
// is generated, so it carries no licence; it is not camera footage.
const source = `${dir}source.mkv`;
ff('-f', 'lavfi', '-i', 'gradients=s=1280x720:r=30:n=5:speed=0.02:type=spiral',
  '-f', 'lavfi', '-i', 'life=s=320x180:r=30:mold=10:ratio=0.12:death_color=#000000:life_color=#ffffff,scale=1280:720:flags=bicubic,gblur=sigma=2',
  '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30',
  '-filter_complex', '[0][1]blend=all_mode=softlight[a];[a][2]blend=all_mode=normal:all_opacity=0.18,format=yuv420p',
  '-frames:v', String(frames), '-c:v', 'libx264', '-crf', '8', '-preset', 'veryfast', source);

const encode = spawnSync(process.execPath, [new URL('../bin/scrollfilm.js', import.meta.url).pathname, 'encode', source, `${dir}film`], { stdio: 'inherit' });
if (encode.status) process.exit(encode.status);

// The encoder's own x264 settings, so the two H.264 files differ only by container.
ff('-i', source, '-an', '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'slower', '-level:v', '4.0', '-crf', '20',
  '-g', '16', '-keyint_min', '16', '-sc_threshold', '0', '-bf', '0', '-movflags', '+faststart', `${dir}video.mp4`);
ff('-i', source, '-q:v', '3', `${dir}frames/%04d.jpg`);

const size = (p) => (statSync(p).isDirectory() ? readdirSync(p).reduce((a, f) => a + size(`${p}/${f}`), 0) : statSync(p).size);
const sizes = { frames, film: size(`${dir}film`), video: size(`${dir}video.mp4`), images: size(`${dir}frames`) };
writeFileSync(`${dir}sizes.json`, JSON.stringify(sizes));
console.log(sizes);
