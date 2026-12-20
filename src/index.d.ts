// Type declarations for scrollfilm. The library itself is plain JavaScript;
// see docs/api.md for what each option and method does.

export type Fit = 'cover' | 'contain';
export type Backend = 'webcodecs' | 'video';

/** The manifest written by `scrollfilm encode` (docs/format.md). */
export interface FilmManifest {
  format?: 'scrollfilm';
  version?: number;
  codec: string;
  description: string;
  width: number;
  height: number;
  parts: number[];
  sizes: number[];
  keys: number[];
  times?: number[];
  poster?: string;
  v?: string;
}

/** A film given as an object instead of a manifest URL. */
export interface FilmSource {
  base: string;
  video: FilmManifest;
  times?: number[];
  version?: string;
}

export interface FilmOptions {
  fit?: Fit;
  maxPixelRatio?: number;
  stiffness?: number;
  cruise?: number;
  travel?: number;
  far?: number;
  hold?: number;
  ahead?: number;
  behind?: number;
  queue?: number;
  keyQueue?: number;
  jump?: number;
  held?: number;
  fast?: [number, number];
  blend?: number;
  settle?: number;
  loads?: number;
  tries?: number;
  reducedMotion?: boolean;
  groups?: number;
  forceCanvas2d?: boolean;
  forceVideo?: boolean;
  debug?: boolean;
}

export interface DrawInfo {
  frame: number;
  position: number;
  time: number;
  target: number;
}

export type OverlayImage = HTMLImageElement | HTMLCanvasElement | ImageBitmap | OffscreenCanvas | HTMLVideoElement;
export type DrawOverlay = (image: OverlayImage, alpha?: number, fit?: Fit) => void;

export interface FilmState {
  renderer: 'webgl2' | '2d' | undefined;
  backend: Backend | null;
  frame: number;
  position: number;
  target: number;
  time: number;
  travelling: boolean;
  hopping: boolean;
  stride: number;
  pending: number;
  fed: number;
  decoder: CodecState | undefined;
  acceleration: 'no-preference' | 'prefer-software' | undefined;
  decoded: number[];
  got: number;
  total: number;
  parts: Array<'none' | 'loading' | 'waiting' | 'ready' | 'failed'>;
}

export interface OpenedSource {
  readonly base: string;
  readonly video: FilmManifest;
  /** Frames in the film. */
  readonly n: number;
  readonly times: number[];
  readonly got: number;
  readonly total: number;
}

export const DEFAULTS: Readonly<Required<FilmOptions>>;

export class Film {
  constructor(canvas: HTMLCanvasElement, options?: FilmOptions);
  readonly canvas: HTMLCanvasElement;
  /** The frame on screen (the nearer of two blended), or -1 before the first draw. */
  readonly frame: number;
  /** The film's position on screen, 0 to 1. */
  readonly time: number;
  /** The scroll position last given to seek(), 0 to 1. */
  readonly goal: number;
  readonly progress: { got: number; total: number; done: boolean };
  readonly source: OpenedSource | null;
  /** false: update() moves and draws nothing. */
  active: boolean;
  overlay: ((draw: DrawOverlay, info: DrawInfo) => void) | null;
  onDraw: ((info: DrawInfo) => void) | null;
  onProgress: ((got: number, total: number) => void) | null;
  onError: ((error: unknown) => void) | null;
  /** Counters, with `debug: true`. */
  stats: { refreshes: number; slow: number; drawn: number; decoded: number; log: unknown[] | null; error?: string; mix?: number } | null;
  load(source: string | FilmSource): Promise<unknown>;
  seek(p: number): void;
  update(now?: number): boolean;
  follow(element?: Element): () => void;
  invalidate(): void;
  resize(): void;
  state(): FilmState;
  destroy(): void;
}

export function playback(source: string | FilmSource): Promise<Backend | null>;
export function supported(source: string | FilmSource): Promise<boolean>;
export function fitRect(boxWidth: number, boxHeight: number, imageWidth: number, imageHeight: number, fit?: Fit):
  { x: number; y: number; w: number; h: number };
export function framePos(times: ArrayLike<number>, t: number): number;
export function timeAt(times: ArrayLike<number>, x: number): number;
export function evenTimes(n: number): number[];
