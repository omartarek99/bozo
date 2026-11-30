/**
 * Bozo, drawn from parts.
 *
 * Redrawn as clean pixel art from reference/character-sheet.jpg: antenna with a
 * glowing tip, white shell head with a teal bezel and a dark screen face,
 * headphone ear pieces, white chest panel with a yellow light, and tank treads.
 *
 * Every animation frame is a composition of these parts rather than a
 * hand-drawn grid, so the character cannot drift between poses.
 *
 * Canvas is 48x48 with the anchor at the bottom centre of the treads (24, 47).
 * Bozo is symmetric about x = 23.5, so the mirror of x is 47 - x.
 */

import { Grid, TRANSPARENT } from './grid.ts';

export const FRAME_W = 48;
export const FRAME_H = 48;

/** Anchor point: bottom centre, where the treads meet the ground. */
export const ANCHOR = { x: 24, y: 47 } as const;

/** Where the face layer is drawn, and how big it is. */
export const SCREEN = { x: 16, y: 15, w: 16, h: 10 } as const;

export type ArmPose =
  | 'down'
  | 'swingF'
  | 'swingB'
  | 'up'
  | 'waveA'
  | 'waveB'
  | 'point'
  | 'chin'
  | 'hold'
  | 'tucked'
  | 'dangle'
  | 'hidden';

export type Lower = 'treads' | 'sit' | 'air' | 'dangle';

export interface BodyOpts {
  /** Whole-body vertical offset, e.g. the idle bob. Negative is up. */
  dy?: number;
  /** Offset applied to head + antenna only, for head bobs during dance. */
  headDy?: number;
  /** Horizontal head shift, for looking toward the cursor. */
  headDx?: number;
  /** Antenna stalk lean in pixels. */
  antennaSway?: number;
  /** 0 = dim, 1 = normal, 2 = flaring (beats, thinking). */
  glow?: 0 | 1 | 2;
  /** Chest light brightness. */
  chest?: 'off' | 'dim' | 'on';
  /** Ear pieces glow with music level. */
  ears?: 'idle' | 'lit';
  armL?: ArmPose;
  armR?: ArmPose;
  lower?: Lower;
  /** Tread roll phase, any integer; wraps every 4. */
  treadPhase?: number;
  /** -1 squashes on landing, +1 stretches on launch. */
  squash?: -1 | 0 | 1;
  /** Ground shadow, used while airborne. */
  shadow?: boolean;
  prop?: 'crate' | 'wrench' | 'laptop' | null;
  /** Floating sleep particles, 0 = none. */
  zzz?: 0 | 1 | 2;
  /** Thought puffs above the head, used by `think`. */
  thought?: boolean;
}

/* ------------------------------------------------------------------ parts */

function drawAntenna(g: Grid, o: Required<Pick<BodyOpts, 'antennaSway' | 'glow'>>, dy: number): void {
  const sway = o.antennaSway;
  const baseX = 23;

  // Stalk, leaning by `sway` over its length.
  for (let i = 0; i < 4; i++) {
    const y = 11 + dy - i;
    const lean = Math.round((sway * i) / 3);
    g.fillRect(baseX + lean, y, 2, 1, 'K');
  }

  // Glowing tip: a solid 4x4 orb with edge-midpoint halo pixels, so it reads
  // as a round bulb rather than a diamond at this size.
  const tipX = baseX - 1 + sway;
  const tipY = 4 + dy;
  const core = o.glow === 0 ? 't' : 'G';
  const halo = o.glow === 0 ? 'u' : 'T';
  g.fillRect(tipX, tipY, 4, 4, core);
  g.plot(tipX - 1, tipY + 1, halo);
  g.plot(tipX - 1, tipY + 2, halo);
  g.plot(tipX + 4, tipY + 1, halo);
  g.plot(tipX + 4, tipY + 2, halo);
  g.plot(tipX + 1, tipY - 1, halo);
  g.plot(tipX + 2, tipY - 1, halo);
  g.plot(tipX + 1, tipY + 4, halo);
  g.plot(tipX + 2, tipY + 4, halo);
  if (o.glow >= 1) {
    g.plot(tipX + 1, tipY + 1, 'H');
    g.plot(tipX + 2, tipY + 1, 'H');
    g.plot(tipX + 1, tipY + 2, 'H');
  }
  if (o.glow === 2) {
    // Flare: push the halo one pixel further out on the diagonals.
    g.plot(tipX - 1, tipY, 'G');
    g.plot(tipX + 4, tipY, 'G');
    g.plot(tipX - 1, tipY + 3, 'G');
    g.plot(tipX + 4, tipY + 3, 'G');
    g.plot(tipX - 2, tipY + 1, 'T');
    g.plot(tipX + 5, tipY + 1, 'T');
  }
}

function drawHead(g: Grid, dx: number, dy: number): void {
  // White shell.
  g.panel(12 + dx, 12 + dy, 24, 16, 3, 'W', 'K');
  // Shading down the right side and along the bottom.
  g.vline(34 + dx, 15 + dy, 10, 'w');
  g.hline(15 + dx, 26 + dy, 18, 'w');
  // Specular highlight, top left.
  g.hline(16 + dx, 13 + dy, 5, 'H');
  g.plot(15 + dx, 14 + dy, 'H');

  // Teal bezel around the screen.
  g.panel(15 + dx, 14 + dy, 18, 12, 2, 'T', 'u');
  g.hline(16 + dx, 24 + dy, 16, 't');

  // Dark screen inset. The face layer is drawn on top of this at SCREEN.
  g.roundRect(SCREEN.x + dx, SCREEN.y + dy, SCREEN.w, SCREEN.h, 1, 'S');
}

function drawEars(g: Grid, lit: boolean, dx: number, dy: number): void {
  const shell = lit ? 'T' : 't';
  const core = lit ? 'H' : 'D';
  for (const side of [-1, 1] as const) {
    // Ear pieces overlap the head shell by a pixel so they read as attached.
    const x = side === 1 ? 34 + dx : 10 + dx;
    g.panel(x, 17 + dy, 4, 8, 1, shell, 'K');
    g.fillRect(x + 1, 19 + dy, 2, 4, core);
  }
}

function drawTorso(g: Grid, o: BodyOpts, dy: number): void {
  // Neck.
  g.fillRect(22, 28 + dy, 4, 2, 'D');
  g.plot(22, 28 + dy, 'K');
  g.plot(25, 28 + dy, 'K');

  // White chest panel.
  g.panel(16, 29 + dy, 16, 9, 2, 'W', 'K');
  g.hline(17, 36 + dy, 14, 'w');

  // Teal shoulder caps.
  g.panel(15, 29 + dy, 4, 5, 1, 't', 'K');
  g.panel(29, 29 + dy, 4, 5, 1, 't', 'K');
  g.vline(31, 30 + dy, 3, 'u');
  g.vline(16, 30 + dy, 3, 'T');

  // Chest light.
  const chest = o.chest ?? 'on';
  if (chest !== 'off') {
    g.panel(21, 32 + dy, 6, 4, 1, chest === 'on' ? 'Y' : 'y', 'K');
    if (chest === 'on') g.hline(22, 33 + dy, 3, 'H');
  } else {
    g.panel(21, 32 + dy, 6, 4, 1, 'd', 'K');
  }
}

/** Draws one arm as if it were the right arm; the caller mirrors for the left. */
function armGrid(pose: ArmPose, dy: number): Grid {
  const g = new Grid(FRAME_W, FRAME_H);
  if (pose === 'hidden') return g;

  const limb = (x: number, y: number, w: number, h: number) => {
    g.panel(x, y, w, h, 1, 't', 'K');
    g.vline(x + w - 2, y + 1, h - 2, 'u');
  };
  const hand = (x: number, y: number) => {
    g.panel(x, y, 4, 4, 1, 'D', 'K');
    g.plot(x + 1, y + 1, 'g');
  };

  switch (pose) {
    case 'down':
      limb(32, 30 + dy, 4, 6);
      hand(32, 34 + dy);
      break;
    case 'swingF':
      limb(32, 31 + dy, 4, 5);
      hand(34, 35 + dy);
      break;
    case 'swingB':
      limb(31, 29 + dy, 4, 5);
      hand(29, 33 + dy);
      break;
    // Raised poses step up and outward in two segments, so the hand clears the
    // head shell (which ends at x = 35) and reads as a raised arm, not a bar
    // stuck to the side of the head.
    case 'up':
      limb(33, 28 + dy, 4, 5);
      limb(36, 23 + dy, 4, 6);
      hand(37, 19 + dy);
      break;
    case 'waveA':
      limb(33, 28 + dy, 4, 5);
      limb(37, 23 + dy, 4, 6);
      hand(39, 18 + dy);
      break;
    case 'waveB':
      limb(33, 28 + dy, 4, 5);
      limb(36, 23 + dy, 4, 6);
      hand(36, 19 + dy);
      break;
    case 'point':
      limb(32, 31 + dy, 6, 4);
      hand(37, 31 + dy);
      g.hline(41, 32 + dy, 2, 'Y');
      break;
    case 'chin':
      limb(31, 31 + dy, 4, 5);
      limb(29, 28 + dy, 4, 5);
      // Hand rests under the screen, on the chin, not over the face.
      hand(26, 25 + dy);
      break;
    case 'hold':
      limb(32, 32 + dy, 4, 5);
      hand(31, 36 + dy);
      break;
    case 'tucked':
      limb(32, 31 + dy, 4, 4);
      hand(32, 34 + dy);
      break;
    case 'dangle':
      limb(33, 29 + dy, 3, 6);
      hand(33, 34 + dy);
      break;
  }
  return g;
}

function drawArm(g: Grid, pose: ArmPose, side: -1 | 1, dy: number): void {
  const a = armGrid(pose, dy);
  g.blit(side === 1 ? a : a.mirrored(), 0, 0);
}

function drawTreads(g: Grid, phase: number, dy: number): void {
  const y = 38 + dy;
  // Track belt.
  g.panel(13, y, 22, 8, 2, 'd', 'K');
  // Teal top plate, as on the sheet.
  g.hline(15, y + 1, 18, 't');
  g.hline(15, y + 2, 18, 'u');

  // Three road wheels inside the belt.
  for (const wx of [16, 22, 28]) {
    g.roundRect(wx, y + 3, 4, 3, 1, 'D');
    g.plot(wx + 1, y + 4, 'g');
    g.plot(wx + 2, y + 4, 'g');
  }

  // Rolling cleats along the bottom run of the track.
  const p = ((phase % 4) + 4) % 4;
  for (let i = 0; i < 5; i++) {
    const nx = 15 + ((i * 4 + p) % 19);
    g.vline(nx, y + 6, 2, 'K');
  }
}

function drawSitLower(g: Grid, dy: number): void {
  const y = 40 + dy;
  // Treads splay out wider and flatter when Bozo sits down.
  g.panel(10, y, 28, 6, 2, 'd', 'K');
  g.hline(12, y + 1, 24, 't');
  for (const wx of [13, 19, 25, 31] as const) {
    g.roundRect(wx, y + 2, 4, 3, 1, 'D');
    g.plot(wx + 1, y + 3, 'g');
  }
}

function drawAirLower(g: Grid, dy: number): void {
  const y = 38 + dy;
  // Treads tuck up while airborne.
  g.panel(15, y, 18, 7, 2, 'd', 'K');
  g.hline(17, y + 1, 14, 't');
  for (const wx of [18, 24] as const) {
    g.roundRect(wx, y + 3, 4, 3, 1, 'D');
    g.plot(wx + 1, y + 4, 'g');
  }
}

function drawDangleLower(g: Grid, dy: number): void {
  const y = 39 + dy;
  g.panel(17, y, 14, 7, 2, 'd', 'K');
  g.hline(19, y + 1, 10, 't');
  g.roundRect(19, y + 3, 4, 3, 1, 'D');
  g.roundRect(25, y + 3, 4, 3, 1, 'D');
}

function drawShadow(g: Grid): void {
  g.roundRect(16, 45, 16, 2, 1, 'd');
}

function drawProp(g: Grid, prop: NonNullable<BodyOpts['prop']>, dy: number): void {
  switch (prop) {
    case 'crate':
      g.panel(30, 36 + dy, 9, 8, 1, 'o', 'K');
      g.hline(31, 39 + dy, 7, 'y');
      g.vline(34, 37 + dy, 6, 'y');
      break;
    case 'wrench':
      g.fillRect(36, 30 + dy, 2, 7, 'g');
      g.fillRect(35, 28 + dy, 4, 3, 'w');
      g.plot(36, 29 + dy, 'K');
      break;
    case 'laptop':
      // Stands on the ground in front of Bozo, clear of the treads, with the
      // hands drawn over the keyboard (see the draw order in drawBody).
      g.panel(29, 41, 12, 5, 1, 'w', 'K');
      g.hline(31, 43, 8, 'g');
      g.panel(30, 35, 10, 7, 1, 'S', 'K');
      g.fillRect(32, 37, 6, 3, 'T');
      break;
  }
}

function drawZzz(g: Grid, level: 1 | 2): void {
  const z = (x: number, y: number, c: string) => {
    g.hline(x, y, 3, c);
    g.plot(x + 2, y + 1, c);
    g.plot(x + 1, y + 2, c);
    g.hline(x, y + 3, 3, c);
  };
  z(37, 8, 'T');
  if (level === 2) z(41, 3, 'G');
}

function drawThought(g: Grid): void {
  g.roundRect(37, 9, 3, 3, 1, 'W');
  g.roundRect(41, 5, 5, 4, 1, 'W');
  g.plot(42, 6, 'H');
}

/* ------------------------------------------------------------- composition */

/** Compose one body frame. The face layer is drawn separately, at SCREEN. */
export function drawBody(opts: BodyOpts = {}): Grid {
  const o: Required<Omit<BodyOpts, 'prop'>> & Pick<BodyOpts, 'prop'> = {
    dy: opts.dy ?? 0,
    headDy: opts.headDy ?? 0,
    headDx: opts.headDx ?? 0,
    antennaSway: opts.antennaSway ?? 0,
    glow: opts.glow ?? 1,
    chest: opts.chest ?? 'on',
    ears: opts.ears ?? 'idle',
    armL: opts.armL ?? 'down',
    armR: opts.armR ?? 'down',
    lower: opts.lower ?? 'treads',
    treadPhase: opts.treadPhase ?? 0,
    squash: opts.squash ?? 0,
    shadow: opts.shadow ?? false,
    zzz: opts.zzz ?? 0,
    thought: opts.thought ?? false,
    prop: opts.prop ?? null,
  };

  const g = new Grid(FRAME_W, FRAME_H);
  const dy = o.dy;
  // Squash flattens the upper body toward the ground; stretch lifts it.
  const upperDy = dy + (o.squash === -1 ? 2 : o.squash === 1 ? -1 : 0);
  const headDy = upperDy + o.headDy;

  if (o.shadow) drawShadow(g);

  // Treads stay planted on the ground: a bob, a squash or a sit moves the
  // upper body, not the tracks. Only an airborne or dangling lower travels
  // with the body.
  const lowerDy = o.lower === 'air' || o.lower === 'dangle' ? dy : 0;

  switch (o.lower) {
    case 'treads':
      drawTreads(g, o.treadPhase, lowerDy);
      break;
    case 'sit':
      drawSitLower(g, lowerDy);
      break;
    case 'air':
      drawAirLower(g, lowerDy);
      break;
    case 'dangle':
      drawDangleLower(g, lowerDy);
      break;
  }

  // Arms at the sides sit behind the torso, so the shoulder caps overlap them
  // naturally. Raised and extended arms must be drawn in front of the head,
  // or the head shell paints over the hand.
  const inFront = (p: ArmPose) =>
    p === 'up' || p === 'waveA' || p === 'waveB' || p === 'point' || p === 'chin' || p === 'hold';

  if (!inFront(o.armL)) drawArm(g, o.armL, -1, upperDy);
  if (!inFront(o.armR)) drawArm(g, o.armR, 1, upperDy);
  drawTorso(g, o, upperDy);
  drawEars(g, o.ears === 'lit', o.headDx, headDy);
  drawHead(g, o.headDx, headDy);
  drawAntenna(g, { antennaSway: o.antennaSway, glow: o.glow }, headDy);
  // Props go down before the raised arms, so a hand reads as resting on the
  // crate or over the laptop keyboard rather than behind it.
  if (o.prop) drawProp(g, o.prop, upperDy);

  if (inFront(o.armL)) drawArm(g, o.armL, -1, upperDy);
  if (inFront(o.armR)) drawArm(g, o.armR, 1, upperDy);
  if (o.zzz) drawZzz(g, o.zzz);
  if (o.thought) drawThought(g);

  return g;
}

/** Where the face should be drawn for a given frame's head offset. */
export function faceAnchor(opts: BodyOpts = {}): { x: number; y: number } {
  const dy = opts.dy ?? 0;
  const squash = opts.squash ?? 0;
  const upperDy = dy + (squash === -1 ? 2 : squash === 1 ? -1 : 0);
  return {
    x: SCREEN.x + (opts.headDx ?? 0),
    y: SCREEN.y + upperDy + (opts.headDy ?? 0),
  };
}

export { TRANSPARENT };
