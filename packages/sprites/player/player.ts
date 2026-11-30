/**
 * The shared Bozo sprite player.
 *
 * Used by both apps/desktop and apps/website so the pet and the site animate
 * from the same atlas and cannot drift apart.
 *
 * Two layers: a body frame (pose) and a face frame (screen expression) drawn on
 * top at the body frame's per-frame face anchor, so any expression combines
 * with any pose.
 *
 * Rendering is strictly nearest-neighbour at integer scale — no smoothing, no
 * fractional positions — so the pixels stay crisp.
 */

import type { Atlas, AnimDef, FaceDef, Rect } from './types.ts';

export interface BozoPlayerOptions {
  canvas: HTMLCanvasElement;
  atlas: Atlas;
  /** The decoded bozo-sheet.png. */
  sheet: CanvasImageSource;
  /** Integer scale factor; 2, 3 or 4 in the product. Default 3. */
  scale?: number;
  animation?: string;
  face?: string;
  /**
   * Hold the first frame of everything instead of animating.
   * Wire this to prefers-reduced-motion.
   */
  reduceMotion?: boolean;
  /**
   * Pixel data for the sheet, enabling per-pixel hit testing. Optional: pass it
   * when you need hitTest(), which the desktop click-through needs.
   */
  sheetPixels?: ImageData;
}

interface LayerState {
  name: string;
  frame: number;
  elapsed: number;
  done: boolean;
  onComplete?: (() => void) | undefined;
}

export class BozoPlayer {
  readonly atlas: Atlas;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sheet: CanvasImageSource;
  private readonly sheetPixels: ImageData | undefined;

  private scale: number;
  private speed = 1;
  private reduceMotion: boolean;
  private running = false;
  private rafId = 0;
  private lastTime = 0;

  private body: LayerState;
  private faceLayer: LayerState;

  constructor(options: BozoPlayerOptions) {
    this.canvas = options.canvas;
    this.atlas = options.atlas;
    this.sheet = options.sheet;
    this.sheetPixels = options.sheetPixels;
    this.scale = Math.max(1, Math.floor(options.scale ?? 3));
    this.reduceMotion = options.reduceMotion ?? false;

    const ctx = this.canvas.getContext('2d', { alpha: true });
    if (!ctx) throw new Error('BozoPlayer: could not get a 2D context');
    this.ctx = ctx;

    const firstAnim = options.animation ?? Object.keys(this.atlas.animations)[0] ?? 'idle';
    const firstFace = options.face ?? 'neutral';
    this.body = { name: firstAnim, frame: 0, elapsed: 0, done: false };
    this.faceLayer = { name: firstFace, frame: 0, elapsed: 0, done: false };

    this.applyCanvasSize();
  }

  /* ------------------------------------------------------------- controls */

  get animation(): string {
    return this.body.name;
  }

  get face(): string {
    return this.faceLayer.name;
  }

  /** True once a non-looping animation has reached its last frame. */
  get finished(): boolean {
    return this.body.done;
  }

  /** Index of the body frame currently on screen. */
  get frameIndex(): number {
    return this.body.frame;
  }

  /**
   * Identifies the exact body frame on screen. Consumers that mirror the
   * silhouette elsewhere — the desktop click-through — use this to notice
   * when the shape has changed.
   */
  get frameKey(): string {
    return `${this.body.name}:${this.body.frame}`;
  }

  setAnimation(
    name: string,
    options: { restart?: boolean; onComplete?: () => void } = {},
  ): void {
    if (!this.atlas.animations[name]) {
      throw new Error(`BozoPlayer: unknown animation '${name}'`);
    }
    if (this.body.name === name && options.restart !== true) {
      if (options.onComplete) this.body.onComplete = options.onComplete;
      return;
    }
    this.body = {
      name,
      frame: 0,
      elapsed: 0,
      done: false,
      onComplete: options.onComplete,
    };
    this.draw();
  }

  setFace(name: string, options: { restart?: boolean } = {}): void {
    if (!this.atlas.faces[name]) throw new Error(`BozoPlayer: unknown face '${name}'`);
    if (this.faceLayer.name === name && options.restart !== true) return;
    this.faceLayer = { name, frame: 0, elapsed: 0, done: false };
    this.draw();
  }

  setScale(scale: number): void {
    const next = Math.max(1, Math.floor(scale));
    if (next === this.scale) return;
    this.scale = next;
    this.applyCanvasSize();
    this.draw();
  }

  getScale(): number {
    return this.scale;
  }

  /**
   * Playback rate. The music feature drives this from detected BPM so `dance`
   * lands on the beat: speed = bpm / 120.
   */
  setSpeed(speed: number): void {
    this.speed = Math.max(0.1, Math.min(4, speed));
  }

  setReduceMotion(reduce: boolean): void {
    this.reduceMotion = reduce;
    if (reduce) {
      this.body.frame = 0;
      this.body.elapsed = 0;
      this.faceLayer.frame = 0;
      this.faceLayer.elapsed = 0;
    }
    this.draw();
  }

  /* ----------------------------------------------------------- the loop */

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = 0;
    const step = (now: number) => {
      if (!this.running) return;
      if (this.lastTime === 0) this.lastTime = now;
      const dt = Math.min(now - this.lastTime, 250); // clamp after a tab stall
      this.lastTime = now;
      this.advance(dt);
      this.draw();
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  /** Stop the loop. The desktop app calls this when Bozo is hidden or the screen locks. */
  stop(): void {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /**
   * Step the body animation on by one frame immediately.
   *
   * For timing that comes from outside the clock: a word boundary while Bozo
   * is speaking, or a detected beat while he is dancing. Looping animations
   * wrap; a finished one stays put.
   */
  stepFrame(): void {
    const def = this.atlas.animations[this.body.name];
    if (!def || def.frames.length <= 1) return;

    const next = this.body.frame + 1;
    if (next < def.frames.length) {
      this.body.frame = next;
    } else if (def.loop) {
      this.body.frame = Math.min(def.loopFrom ?? 0, def.frames.length - 1);
    } else {
      return;
    }
    this.body.elapsed = 0;
    this.draw();
  }

  /** Advance by a delta in milliseconds. Exposed for tests and manual stepping. */
  advance(dtMs: number): void {
    if (this.reduceMotion) return;
    const dt = dtMs * this.speed;
    this.advanceLayer(this.body, this.atlas.animations[this.body.name] as AnimDef, dt);
    this.advanceLayer(this.faceLayer, this.atlas.faces[this.faceLayer.name] as FaceDef, dt);
  }

  private advanceLayer(
    state: LayerState,
    def: { loop: boolean; loopFrom?: number; frames: { duration: number }[] },
    dt: number,
  ): void {
    if (state.done) return;
    const frames = def.frames;
    if (frames.length <= 1) return;

    state.elapsed += dt;
    // `while` rather than `if`: a long frame delta may span several frames.
    for (;;) {
      const current = frames[state.frame];
      if (!current) return;
      if (state.elapsed < current.duration) return;
      state.elapsed -= current.duration;
      const next = state.frame + 1;
      if (next < frames.length) {
        state.frame = next;
        continue;
      }
      if (def.loop) {
        state.frame = Math.min(def.loopFrom ?? 0, frames.length - 1);
        continue;
      }
      // Non-looping: hold the last frame and report completion once.
      state.frame = frames.length - 1;
      state.elapsed = 0;
      state.done = true;
      const cb = state.onComplete;
      state.onComplete = undefined;
      if (cb) cb();
      return;
    }
  }

  /* -------------------------------------------------------------- drawing */

  private applyCanvasSize(): void {
    const { frameW, frameH } = this.atlas.meta;
    this.canvas.width = frameW * this.scale;
    this.canvas.height = frameH * this.scale;
    this.canvas.style.width = `${frameW * this.scale}px`;
    this.canvas.style.height = `${frameH * this.scale}px`;
    this.canvas.style.imageRendering = 'pixelated';
  }

  draw(): void {
    const { frameW, frameH } = this.atlas.meta;
    const s = this.scale;
    const ctx = this.ctx;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, frameW * s, frameH * s);

    const anim = this.atlas.animations[this.body.name];
    if (!anim) return;
    const bodyFrame = anim.frames[this.body.frame];
    if (!bodyFrame) return;

    this.blit(bodyFrame.rect, 0, 0);

    const faceDef = this.atlas.faces[this.faceLayer.name];
    const faceFrame = faceDef?.frames[this.faceLayer.frame];
    if (faceFrame) {
      this.blit(faceFrame.rect, bodyFrame.faceOffset.x, bodyFrame.faceOffset.y);
    }
  }

  private blit(rect: Rect, dx: number, dy: number): void {
    const s = this.scale;
    this.ctx.drawImage(
      this.sheet,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      dx * s,
      dy * s,
      rect.w * s,
      rect.h * s,
    );
  }

  /* ------------------------------------------------------------ hit testing */

  /**
   * Per-pixel alpha hit test against the frame currently on screen, in canvas
   * pixel coordinates. The desktop window uses this to decide whether the
   * cursor is over Bozo or over a transparent pixel that should click through.
   *
   * Returns false when no sheet pixel data was supplied.
   */
  hitTest(canvasX: number, canvasY: number): boolean {
    const pixels = this.sheetPixels;
    if (!pixels) return false;

    const s = this.scale;
    const fx = Math.floor(canvasX / s);
    const fy = Math.floor(canvasY / s);
    const { frameW, frameH } = this.atlas.meta;
    if (fx < 0 || fy < 0 || fx >= frameW || fy >= frameH) return false;

    const anim = this.atlas.animations[this.body.name];
    const bodyFrame = anim?.frames[this.body.frame];
    if (!bodyFrame) return false;

    // The face is drawn over the body's opaque screen, so the body alone
    // defines the silhouette.
    return this.alphaAt(bodyFrame.rect.x + fx, bodyFrame.rect.y + fy) > 0;
  }

  private alphaAt(sheetX: number, sheetY: number): number {
    const pixels = this.sheetPixels;
    if (!pixels) return 0;
    if (sheetX < 0 || sheetY < 0 || sheetX >= pixels.width || sheetY >= pixels.height) return 0;
    return pixels.data[(sheetY * pixels.width + sheetX) * 4 + 3] ?? 0;
  }

  /**
   * The silhouette of the current frame as a boolean mask, frameW x frameH,
   * row-major. The desktop side turns this into a cursor region.
   */
  currentMask(): Uint8Array | null {
    if (!this.sheetPixels) return null;
    const { frameW, frameH } = this.atlas.meta;
    const anim = this.atlas.animations[this.body.name];
    const bodyFrame = anim?.frames[this.body.frame];
    if (!bodyFrame) return null;

    const mask = new Uint8Array(frameW * frameH);
    for (let y = 0; y < frameH; y++) {
      for (let x = 0; x < frameW; x++) {
        mask[y * frameW + x] = this.alphaAt(bodyFrame.rect.x + x, bodyFrame.rect.y + y) > 0 ? 1 : 0;
      }
    }
    return mask;
  }
}
