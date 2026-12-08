/**
 * Bozo's behaviour state machine.
 *
 * A pure reducer: `(state, event, context) -> state`. Nothing here touches the
 * DOM, Tauri or a clock, which is what makes §8's "no dead ends" something a
 * test can actually prove rather than something we hope is true.
 *
 * Two rules hold everywhere (§5.2, "all transitions are interruptible and must
 * never leave Bozo stuck"):
 *
 *  1. Every state either has a `nextDecisionAt` in the future or is waiting on
 *     an event that is guaranteed to arrive. `tick` is the safety net: any
 *     state that has outstayed its deadline falls back to `idle`.
 *  2. Interrupts are ranked. Being hidden beats being dragged, which beats
 *     chatting, which beats dancing, which beats idle pottering. A higher-rank
 *     event is always honoured, whatever Bozo is doing.
 */

import type {
  AnimName,
  BozoConfig,
  BozoEvent,
  BozoState,
  Emotion,
  FaceName,
  ReplyAction,
  Rng,
  StateName,
} from './types.ts';
import { DEFAULT_CONFIG } from './types.ts';

/** Longest any state may sit without the machine reconsidering. */
export const MAX_STATE_MS = 60_000;

const IDLE_GAP: Record<BozoConfig['activity'], [number, number]> = {
  // §5.2: "every 8-20 s (random)". Calm stretches it, hyper compresses it.
  calm: [16_000, 32_000],
  normal: [8_000, 20_000],
  hyper: [4_000, 10_000],
};

/** Short lines for a click (§5.2). */
export const CLICK_LINES = [
  'Beep!',
  'Boop?',
  'Hi!',
  'Oop!',
  'Whirr…',
  'That tickles!',
  'Ready!',
] as const;

export function initialState(now = 0): BozoState {
  return {
    name: 'greeting',
    animation: 'wave',
    face: 'happy',
    enteredAt: now,
    nextDecisionAt: now + 1800,
    direction: 1,
    walkRemaining: 0,
    resumeTo: 'idle',
    bubble: null,
    asleep: false,
  };
}

/* --------------------------------------------------------------- helpers */

function enter(
  previous: BozoState,
  now: number,
  patch: Partial<BozoState> & { name: StateName; animation: AnimName; face: FaceName },
): BozoState {
  return {
    ...previous,
    bubble: null,
    asleep: false,
    ...patch,
    enteredAt: now,
    // Nothing is allowed to wait forever without a re-think.
    nextDecisionAt: patch.nextDecisionAt ?? now + MAX_STATE_MS,
  };
}

function toIdle(state: BozoState, now: number, rng: Rng, config: BozoConfig): BozoState {
  const [lo, hi] = IDLE_GAP[config.activity];
  return enter(state, now, {
    name: 'idle',
    animation: 'idle',
    face: 'neutral',
    nextDecisionAt: now + lo + rng() * (hi - lo),
    walkRemaining: 0,
  });
}

/** A transient state that plays an animation, then returns to `resumeTo`. */
function react(
  state: BozoState,
  now: number,
  animation: AnimName,
  face: FaceName,
  durationMs: number,
  bubble: string | null = null,
): BozoState {
  return enter(state, now, {
    name: 'reacting',
    animation,
    face,
    bubble,
    nextDecisionAt: now + durationMs,
    resumeTo: 'idle',
  });
}

const EMOTION_FACE: Record<Emotion, FaceName> = {
  happy: 'happy',
  surprised: 'surprised',
  sad: 'sad',
  sleepy: 'sleepy',
  angry: 'angry',
  annoyed: 'annoyed',
  thinking: 'thinking',
  neutral: 'neutral',
  excited: 'excited',
};

const ACTION_ANIM: Record<ReplyAction, AnimName | null> = {
  none: null,
  wave: 'wave',
  jump: 'jump',
  dance: 'dance',
  point: 'point',
  sit: 'sit',
};

export function faceForEmotion(emotion: Emotion): FaceName {
  return EMOTION_FACE[emotion] ?? 'neutral';
}

export function animationForAction(action: ReplyAction): AnimName | null {
  return ACTION_ANIM[action] ?? null;
}

function pick<T>(items: readonly T[], rng: Rng): T {
  return items[Math.floor(rng() * items.length) % items.length] as T;
}

/* ------------------------------------------------------------ idle actions */

type IdleAction = 'look' | 'blink' | 'sit' | 'walk' | 'fix' | 'laptop' | 'pickup';

const IDLE_WEIGHTS: ReadonlyArray<readonly [IdleAction, number]> = [
  ['look', 22],
  ['blink', 20],
  ['walk', 20],
  ['sit', 14],
  ['fix', 10],
  ['laptop', 8],
  // §4 calls the crate a rare easter egg, so it stays genuinely rare.
  ['pickup', 3],
];

export function pickIdleAction(rng: Rng): IdleAction {
  const total = IDLE_WEIGHTS.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng() * total;
  for (const [action, weight] of IDLE_WEIGHTS) {
    roll -= weight;
    if (roll < 0) return action;
  }
  return 'look';
}

function startIdleAction(state: BozoState, now: number, rng: Rng, config: BozoConfig): BozoState {
  // Reduce motion means Bozo stays put and only blinks (§5.8).
  const action = config.reduceMotion ? 'blink' : pickIdleAction(rng);

  switch (action) {
    case 'walk': {
      const direction: 1 | -1 = rng() < 0.5 ? 1 : -1;
      const distance = 40 + Math.floor(rng() * 140);
      return enter(state, now, {
        name: 'wandering',
        animation: direction === 1 ? 'walk_right' : 'walk_left',
        face: 'neutral',
        direction,
        walkRemaining: distance,
        nextDecisionAt: now + 8_000,
      });
    }
    case 'sit':
      return enter(state, now, {
        name: 'sitting',
        animation: 'sit',
        face: 'neutral',
        nextDecisionAt: now + 6_000 + rng() * 9_000,
      });
    case 'blink':
      return react(state, now, 'idle', 'blink', 260);
    case 'look':
      return react(state, now, 'idle', 'squint', 900);
    case 'fix':
      return react(state, now, 'fix', 'squint', 2600);
    case 'laptop':
      return react(state, now, 'laptop', 'neutral', 3200);
    case 'pickup':
      return react(state, now, 'pickup', 'happy', 1400);
    default:
      return toIdle(state, now, rng, config);
  }
}

/* ------------------------------------------------------------- the reducer */

export interface ReduceOptions {
  /** Time of a non-tick event, on the same monotonic clock as ticks. */
  now?: number;
  config?: BozoConfig;
  rng?: Rng;
}

export function reduce(
  state: BozoState,
  event: BozoEvent,
  options: ReduceOptions = {},
): BozoState {
  const config = options.config ?? DEFAULT_CONFIG;
  const rng = options.rng ?? Math.random;
  const now = event.type === 'tick' ? event.now : (options.now ?? state.enteredAt);

  /* Rank 1 — visibility. Beats everything. */
  if (event.type === 'hide') {
    return enter(state, now, { name: 'hidden', animation: 'idle', face: 'neutral' });
  }
  if (event.type === 'show') {
    return toIdle(state, now, rng, config);
  }
  // Nothing else can happen while hidden except being shown again.
  if (state.name === 'hidden') return state;

  /* Rank 2 — direct manipulation. */
  if (event.type === 'dragStart') {
    return enter(state, now, {
      name: 'dragged',
      animation: 'drag',
      face: 'surprised',
      // Held by the user; released by dragEnd, not by a clock.
      nextDecisionAt: Infinity,
    });
  }
  if (event.type === 'dragEnd') {
    // Stays `dragged` while falling; the Rust drop animation sends `landed`.
    // The deadline is a safety net in case that event never arrives.
    return enter(state, now, {
      name: 'dragged',
      animation: 'drag',
      face: 'surprised',
      nextDecisionAt: now + 4_000,
    });
  }
  if (event.type === 'landed') {
    return react(state, now, 'fall_land', 'squint', 420);
  }

  /* Rank 3 — the conversation. */
  if (event.type === 'thinkStart') {
    return enter(state, now, {
      name: 'thinking',
      animation: 'think',
      face: 'loading',
      // Waiting on the model, which can legitimately take a while.
      nextDecisionAt: now + 120_000,
    });
  }
  if (event.type === 'replyStart') {
    const actionAnim = animationForAction(event.action);
    return enter(state, now, {
      name: 'talking',
      animation: actionAnim ?? 'talk',
      face: faceForEmotion(event.emotion),
      bubble: event.text ?? null,
      nextDecisionAt: now + 120_000,
    });
  }
  if (event.type === 'speechEnd' && state.name !== 'talking') return state;
  if (event.type === 'replyEnd' || event.type === 'speechEnd') {
    return toIdle(state, now, rng, config);
  }
  if (event.type === 'say') {
    return enter(state, now, {
      name: 'talking',
      animation: 'talk',
      face: event.emotion ? faceForEmotion(event.emotion) : 'happy',
      bubble: event.text,
      nextDecisionAt: now + 6_000,
    });
  }
  if (event.type === 'userTyping') {
    // Do not interrupt a reply in progress just because the user starts typing.
    if (state.name === 'thinking' || state.name === 'talking') return state;
    return enter(state, now, {
      name: 'listening',
      animation: 'idle',
      face: 'thinking',
      nextDecisionAt: now + 15_000,
    });
  }

  /* Rank 4 — music. Never overrides an active conversation. */
  if (event.type === 'musicStart') {
    if (state.name === 'reacting' && state.bubble) return state;
    if (!config.musicEnabled) return state;
    if (state.name === 'thinking' || state.name === 'talking') return state;
    return enter(state, now, {
      name: 'dancing',
      animation: 'dance',
      face: 'excited',
      nextDecisionAt: now + MAX_STATE_MS,
    });
  }
  if (event.type === 'musicLevel') {
    if (state.name === 'idle' && config.musicEnabled) {
      return reduce(state, { type: 'musicStart', intensity: event.intensity }, options);
    }
    if (state.name !== 'dancing') return state;
    const animation: AnimName = 'dance';
    if (animation === state.animation) {
      // Keep dancing: refresh the deadline so the safety net does not fire.
      return { ...state, nextDecisionAt: now + MAX_STATE_MS };
    }
    return { ...state, animation, nextDecisionAt: now + MAX_STATE_MS };
  }
  if (event.type === 'musicStop') {
    if (state.name !== 'dancing') return state;
    // §5.6: back to idle with a contented happy face.
    return react(state, now, 'idle', 'happy', 1600);
  }

  /* Rank 5 — pointer and clicks. */
  if (event.type === 'click') {
    if (state.name === 'dragged') return state;
    return react(state, now, 'jump', 'happy', 4_000, pick(CLICK_LINES, rng));
  }
  if (event.type === 'doubleClick') {
    // Opening the chat window is the caller's job; the machine just gets ready.
    return enter(state, now, {
      name: 'listening',
      animation: 'idle',
      face: 'happy',
      nextDecisionAt: now + 15_000,
    });
  }
  if (event.type === 'pointer') {
    if (state.name === 'sleeping' && event.near) {
      // §5.2: wake with a surprised face when the cursor comes close.
      return react(state, now, 'idle', 'surprised', 1200);
    }
    if (state.name === 'idle' && event.over) {
      return {
        ...state,
        face: 'happy',
        direction: event.dx >= 0 ? 1 : -1,
      };
    }
    if (state.name === 'idle' && !event.over && state.face === 'happy') {
      return { ...state, face: 'neutral' };
    }
    return state;
  }

  /* Rank 6 — the sleep timer. */
  if (event.type === 'systemIdle') {
    const busy =
      state.name === 'thinking' ||
      state.name === 'talking' ||
      state.name === 'dancing' ||
      state.name === 'dragged';
    if (busy || state.name === 'sleeping') return state;
    if (event.millis >= config.sleepAfterMs) {
      return enter(state, now, {
        name: 'sleeping',
        animation: 'sleep',
        face: 'sleepy',
        asleep: true,
        nextDecisionAt: Infinity,
      });
    }
    return state;
  }

  /* Rank 7 — an animation finished. */
  if (event.type === 'animationDone') {
    // A short jump can finish well before the line has been read.
    if (state.name === 'reacting' && state.bubble && now < state.nextDecisionAt) {
      return { ...state, animation: 'idle' };
    }
    if (state.name === 'reacting' || state.name === 'greeting') {
      return toIdle(state, now, rng, config);
    }
    return state;
  }

  /* Rank 8 — the clock. This is the safety net against dead ends. */
  if (event.type === 'tick') {
    if (now < state.nextDecisionAt) {
      // Walking is metered in pixels, not only in time.
      if (state.name === 'wandering') {
        const remaining = state.walkRemaining - 1;
        if (remaining <= 0) return toIdle(state, now, rng, config);
        return { ...state, walkRemaining: remaining };
      }
      return state;
    }

    switch (state.name) {
      case 'idle':
        return startIdleAction(state, now, rng, config);
      case 'sleeping':
        // Only a pointer or an explicit event wakes him; keep dozing.
        return { ...state, nextDecisionAt: now + MAX_STATE_MS };
      default:
        // Every other state, including ones that overstayed their welcome,
        // comes home to idle. No state can get stuck.
        return toIdle(state, now, rng, config);
    }
  }

  return state;
}

/** Every state the machine can be in. Used by the dead-end test. */
export const ALL_STATES: readonly StateName[] = [
  'idle',
  'wandering',
  'sitting',
  'sleeping',
  'greeting',
  'listening',
  'thinking',
  'talking',
  'reacting',
  'dancing',
  'dragged',
  'hidden',
];
