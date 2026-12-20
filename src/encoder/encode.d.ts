// Type declarations for scrollfilm/encoder (Node 20 or later, with ffmpeg).
import type { FilmManifest } from '../index.js';

export interface EncodeOptions {
  width?: number;
  height?: number;
  crf?: number;
  gop?: number;
  preset?: string;
  level?: string;
  partBytes?: number;
  fps?: number;
  start?: number;
  duration?: number;
  frames?: number;
  times?: number[];
  /** The frame written as poster.jpg, or false for none. */
  poster?: number | false;
}

export const ENCODE_DEFAULTS: Readonly<Required<Omit<EncodeOptions, 'times'>>>;
export function encode(input: string, dir: string, options?: EncodeOptions): Promise<FilmManifest>;
export function writeFilm(stream: Uint8Array, dir: string, options?: { partBytes?: number; times?: number[] }): Promise<FilmManifest>;
export function ffmpegArgs(input: string, options: Required<Omit<EncodeOptions, 'times'>>): string[];
