/**
 * Public entry point for the shared Bozo sprite player.
 *
 *   import { loadBozo } from '@bozo/sprites';
 *   const bozo = await loadBozo({ canvas, basePath: '/sprites' });
 *   bozo.setAnimation('wave');
 *   bozo.setFace('happy');
 *   bozo.start();
 */

export { BozoPlayer } from './player.ts';
export type { BozoPlayerOptions } from './player.ts';
export type {
  Atlas,
  AtlasMeta,
  AnimDef,
  AnimFrame,
  FaceDef,
  FaceFrame,
  Point,
  Rect,
} from './types.ts';

import { BozoPlayer } from './player.ts';
import type { Atlas } from './types.ts';

export interface LoadBozoOptions {
  canvas: HTMLCanvasElement;
  /** Directory holding bozo-anims.json and bozo-sheet.png. */
  basePath: string;
  scale?: number;
  animation?: string;
  face?: string;
  reduceMotion?: boolean;
  /**
   * Read the sheet's pixels so hitTest() works. Needed by the desktop
   * click-through; the website does not need it. Default true.
   */
  withHitTest?: boolean;
  /** Start the animation loop immediately. Default true. */
  autoStart?: boolean;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load sprite sheet: ${src}`));
    img.src = src;
  });
}

function readPixels(img: HTMLImageElement, w: number, h: number): ImageData | undefined {
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) return undefined;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  try {
    return ctx.getImageData(0, 0, w, h);
  } catch {
    // Tainted canvas (cross-origin sheet). Hit testing degrades to off.
    return undefined;
  }
}

/** Detects the user's reduce-motion preference, where the platform reports one. */
export function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export async function loadBozo(options: LoadBozoOptions): Promise<BozoPlayer> {
  const base = options.basePath.replace(/\/$/, '');

  const response = await fetch(`${base}/bozo-anims.json`);
  if (!response.ok) {
    throw new Error(`Could not load bozo-anims.json: ${response.status} ${response.statusText}`);
  }
  const atlas = (await response.json()) as Atlas;

  const sheet = await loadImage(`${base}/${atlas.meta.sheet}`);

  const sheetPixels =
    options.withHitTest === false
      ? undefined
      : readPixels(sheet, atlas.meta.sheetW, atlas.meta.sheetH);

  const player = new BozoPlayer({
    canvas: options.canvas,
    atlas,
    sheet,
    ...(options.scale !== undefined ? { scale: options.scale } : {}),
    ...(options.animation !== undefined ? { animation: options.animation } : {}),
    ...(options.face !== undefined ? { face: options.face } : {}),
    reduceMotion: options.reduceMotion ?? prefersReducedMotion(),
    ...(sheetPixels ? { sheetPixels } : {}),
  });

  player.draw();
  if (options.autoStart !== false) player.start();
  return player;
}
