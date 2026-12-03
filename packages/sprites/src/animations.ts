/**
 * Bozo's body animations — the table in BOZO_SPEC.md §4, as data.
 *
 * Each frame is a set of part options (see parts.ts), not a hand-drawn grid,
 * so the character stays on-model across all of them.
 */

import type { BodyOpts } from './parts.ts';

export interface BodyAnim {
  frames: readonly BodyOpts[];
  /** Milliseconds per frame; one entry per frame. */
  durations: readonly number[];
  loop: boolean;
  /**
   * Index the loop returns to, for "N frames in, then loop" animations such as
   * `sit`. Ignored when `loop` is false.
   */
  loopFrom?: number;
  /** When set, this animation is produced by mirroring the named one. */
  mirrorOf?: string;
  /** Documentation that travels with the data into bozo-anims.json. */
  note?: string;
}

/* --------------------------------------------------------------- the table */

const idle: BodyAnim = {
  note: 'Gentle 1px bob; antenna tip pulses.',
  frames: [
    { dy: 0, glow: 1 },
    { dy: -1, glow: 1 },
    { dy: -1, glow: 2 },
    { dy: 0, glow: 1 },
  ],
  durations: [420, 380, 320, 380],
  loop: true,
};

const walk_right: BodyAnim = {
  note: 'Treads roll; arms swing out of phase; 1px body bob.',
  frames: [
    { treadPhase: 0, dy: 0, armR: 'swingF', armL: 'swingB' },
    { treadPhase: 1, dy: -1, armR: 'swingF', armL: 'swingB' },
    { treadPhase: 2, dy: 0, armR: 'down', armL: 'down' },
    { treadPhase: 3, dy: 0, armR: 'swingB', armL: 'swingF' },
    { treadPhase: 4, dy: -1, armR: 'swingB', armL: 'swingF' },
    { treadPhase: 5, dy: 0, armR: 'down', armL: 'down' },
  ],
  durations: [110, 110, 110, 110, 110, 110],
  loop: true,
};

const walk_left: BodyAnim = {
  note: 'Mirror of walk_right.',
  mirrorOf: 'walk_right',
  frames: walk_right.frames,
  durations: walk_right.durations,
  loop: true,
};

const wave: BodyAnim = {
  note: 'Greeting and goodbye.',
  frames: [
    { armR: 'up', dy: 0 },
    { armR: 'waveA', dy: -1, glow: 2 },
    { armR: 'waveB', dy: 0 },
    { armR: 'waveA', dy: -1, glow: 2 },
  ],
  durations: [140, 160, 160, 160],
  loop: true,
};

const sit: BodyAnim = {
  note: 'Three frames down into a relaxed sit, then loops on the last.',
  frames: [
    { dy: 1, armR: 'tucked', armL: 'tucked' },
    { dy: 3, armR: 'tucked', armL: 'tucked' },
    { dy: 4, lower: 'sit', armR: 'tucked', armL: 'tucked' },
    { dy: 5, lower: 'sit', armR: 'tucked', armL: 'tucked', glow: 1 },
  ],
  durations: [110, 110, 160, 900],
  loop: true,
  loopFrom: 2,
};

const jump: BodyAnim = {
  note: 'Crouch, launch, airborne, descend, land. Shadow stays on the ground.',
  frames: [
    { squash: -1, dy: 1 },
    { squash: 1, dy: -4, lower: 'air', shadow: true, armR: 'up', armL: 'up' },
    { dy: -8, lower: 'air', shadow: true, armR: 'up', armL: 'up', glow: 2 },
    { dy: -4, lower: 'air', shadow: true, armR: 'up', armL: 'up' },
    { squash: -1, dy: 1 },
  ],
  durations: [90, 110, 160, 110, 120],
  loop: false,
};

const point: BodyAnim = {
  note: 'Used when presenting search results.',
  frames: [
    { armR: 'down' },
    { armR: 'point', dy: -1 },
    { armR: 'point', dy: 0, glow: 2 },
  ],
  durations: [90, 140, 700],
  loop: true,
  loopFrom: 1,
};

const think: BodyAnim = {
  note: 'Hand on chin; played while waiting for Claude.',
  frames: [
    { armR: 'chin', thought: true, dy: 0 },
    { armR: 'chin', thought: true, dy: -1, antennaSway: 1 },
    { armR: 'chin', thought: true, dy: 0, glow: 2 },
    { armR: 'chin', thought: true, dy: -1, antennaSway: -1 },
  ],
  durations: [300, 300, 300, 300],
  loop: true,
};

const sleep: BodyAnim = {
  note: 'Sitting, dimmed, with floating z particles.',
  frames: [
    { lower: 'sit', dy: 5, armR: 'tucked', armL: 'tucked', chest: 'dim', glow: 0, zzz: 1 },
    { lower: 'sit', dy: 6, armR: 'tucked', armL: 'tucked', chest: 'dim', glow: 0, zzz: 2 },
    { lower: 'sit', dy: 6, armR: 'tucked', armL: 'tucked', chest: 'off', glow: 0, zzz: 2 },
    { lower: 'sit', dy: 5, armR: 'tucked', armL: 'tucked', chest: 'dim', glow: 0, zzz: 1 },
  ],
  durations: [700, 700, 700, 700],
  loop: true,
};

const pickup: BodyAnim = {
  note: 'Lifts the tiny crate. Rare idle easter egg.',
  frames: [
    { dy: 0, armR: 'down', prop: 'crate' },
    { dy: 2, squash: -1, armR: 'hold', prop: 'crate' },
    { dy: 3, squash: -1, armR: 'hold', prop: 'crate' },
    { dy: 1, armR: 'hold', prop: 'crate' },
    { dy: 0, armR: 'hold', prop: 'crate', glow: 2 },
    { dy: -1, armR: 'hold', prop: 'crate' },
  ],
  durations: [160, 140, 220, 160, 300, 400],
  loop: false,
};

const fix: BodyAnim = {
  note: 'Tightens himself up with the wrench. Random idle moment (§4 props).',
  frames: [
    { armR: 'tucked', prop: 'wrench', dy: 0 },
    { armR: 'tucked', prop: 'wrench', dy: -1, antennaSway: 1, glow: 2 },
    { armR: 'tucked', prop: 'wrench', dy: 0 },
    { armR: 'tucked', prop: 'wrench', dy: -1, antennaSway: -1 },
  ],
  durations: [260, 200, 260, 200],
  loop: true,
};

const laptop: BodyAnim = {
  note: 'Types on the mini laptop. Played while a search runs (§4 props).',
  frames: [
    { armR: 'hold', armL: 'tucked', prop: 'laptop', dy: 0 },
    { armR: 'tucked', armL: 'tucked', prop: 'laptop', dy: -1, glow: 2 },
    { armR: 'hold', armL: 'tucked', prop: 'laptop', dy: 0 },
    { armR: 'tucked', armL: 'tucked', prop: 'laptop', dy: -1 },
  ],
  durations: [180, 180, 180, 180],
  loop: true,
};

const dance: BodyAnim = {
  note: 'Head bob plus arm swing. Frame timing is driven by detected beats; these durations are the 120 BPM default.',
  frames: [
    { dy: -2, headDx: -2, armR: 'up', armL: 'swingB', antennaSway: -1, ears: 'lit', glow: 2, treadPhase: 0 },
    { dy: -1, headDx: -1, armR: 'up', armL: 'down', antennaSway: -1, ears: 'lit', glow: 1, treadPhase: 1 },
    { dy: 0, headDx: 0, armR: 'swingF', armL: 'swingB', ears: 'lit', glow: 1, treadPhase: 2 },
    { dy: -1, headDx: 1, armR: 'down', armL: 'up', antennaSway: 1, ears: 'lit', glow: 1, treadPhase: 3 },
    { dy: -2, headDx: 2, armR: 'swingB', armL: 'up', antennaSway: 1, ears: 'lit', glow: 2, treadPhase: 0 },
    { dy: -1, headDx: 1, armR: 'down', armL: 'up', antennaSway: 1, ears: 'lit', glow: 1, treadPhase: 1 },
    { dy: 0, headDx: 0, armR: 'swingB', armL: 'swingF', ears: 'lit', glow: 1, treadPhase: 2 },
    { dy: -1, headDx: -1, armR: 'up', armL: 'down', antennaSway: -1, ears: 'lit', glow: 1, treadPhase: 3 },
  ],
  durations: [125, 125, 125, 125, 125, 125, 125, 125],
  loop: true,
};

const listen: BodyAnim = {
  note: 'Ear pieces glow and the antenna blinks to the music.',
  frames: [
    { ears: 'lit', glow: 2, dy: 0 },
    { ears: 'lit', glow: 1, dy: -1 },
    { ears: 'idle', glow: 1, dy: 0 },
    { ears: 'lit', glow: 1, dy: -1 },
  ],
  durations: [220, 220, 220, 220],
  loop: true,
};

const drag: BodyAnim = {
  note: 'Dangling while the user drags Bozo.',
  frames: [
    { lower: 'dangle', armR: 'dangle', armL: 'dangle', dy: 0, antennaSway: 1 },
    { lower: 'dangle', armR: 'dangle', armL: 'dangle', dy: -1, antennaSway: -1 },
  ],
  durations: [180, 180],
  loop: true,
};

const fall_land: BodyAnim = {
  note: 'Dropped from a drag: squash, then recover.',
  frames: [
    { squash: -1, dy: 2 },
    { squash: -1, dy: 1 },
    { dy: 0 },
  ],
  durations: [90, 110, 140],
  loop: false,
};

const talk: BodyAnim = {
  note: 'Body barely moves; the face layer does the talking.',
  frames: [
    { dy: 0 },
    { dy: -1, glow: 2 },
  ],
  durations: [160, 160],
  loop: true,
};

export const ANIMATIONS = {
  idle,
  walk_right,
  walk_left,
  wave,
  sit,
  jump,
  point,
  think,
  sleep,
  pickup,
  fix,
  laptop,
  dance,
  listen,
  drag,
  fall_land,
  talk,
} as const satisfies Record<string, BodyAnim>;

export type AnimName = keyof typeof ANIMATIONS;

export const ANIM_NAMES = Object.keys(ANIMATIONS) as AnimName[];
