import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  ALL_STATES,
  CLICK_LINES,
  MAX_STATE_MS,
  animationForAction,
  faceForEmotion,
  initialState,
  pickIdleAction,
  reduce,
} from './machine.ts';
import type { BozoConfig, BozoEvent, BozoState, Emotion, StateName } from './types.ts';
import { DEFAULT_CONFIG } from './types.ts';

/**
 * Deterministic RNG so every test is reproducible.
 *
 * xorshift32, not an LCG: a plain LCG's first output barely moves between
 * consecutive seeds, which makes "try seeds until the picker chooses X"
 * silently explore only a sliver of the range.
 */
function seeded(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0x1_0000_0000;
  };
}

const opts = (config: Partial<BozoConfig> = {}, seed = 1) => ({
  config: { ...DEFAULT_CONFIG, ...config },
  rng: seeded(seed),
});

/**
 * Let the idle picker run until it chooses the action that produces `target`.
 *
 * One RNG instance drives the whole walk, so the picker actually explores its
 * weight table instead of being re-seeded into the same choice every time.
 */
function viaIdleAction(target: StateName): BozoState {
  const o = opts({}, 1337);
  let s = reduce(initialState(0), { type: 'show' }, o);
  let now = 0;

  for (let i = 0; i < 4000; i++) {
    now = Math.max(now, s.nextDecisionAt) + 1;
    s = reduce(s, { type: 'tick', now }, o);
    if (s.name === target) return s;
    if (s.name !== 'idle') {
      // Let whatever it picked finish, then try again.
      now = Math.max(now, s.nextDecisionAt) + 1;
      s = reduce(s, { type: 'tick', now }, o);
    }
  }
  throw new Error(`could not reach '${target}' through the idle picker`);
}

/** Drive the machine into a given state so each one can be tested directly. */
function stateNamed(name: StateName, now = 1000): BozoState {
  let s = initialState(0);
  const o = opts();
  switch (name) {
    case 'greeting':
      return initialState(now);
    case 'idle':
      return reduce(s, { type: 'show' }, o);
    case 'hidden':
      return reduce(s, { type: 'hide' }, o);
    case 'dragged':
      return reduce(s, { type: 'dragStart' }, o);
    case 'thinking':
      return reduce(s, { type: 'thinkStart' }, o);
    case 'talking':
      return reduce(s, { type: 'replyStart', emotion: 'happy', action: 'none' }, o);
    case 'listening':
      return reduce(s, { type: 'userTyping' }, o);
    case 'dancing':
      return reduce(s, { type: 'musicStart', intensity: 0.9 }, o);
    case 'reacting':
      return reduce(s, { type: 'click' }, o);
    case 'sleeping':
      s = reduce(s, { type: 'show' }, o);
      return reduce(s, { type: 'systemIdle', millis: 10 * 60 * 1000 }, o);
    case 'sitting':
    case 'wandering':
      return viaIdleAction(name);
    default:
      return s;
  }
}

describe('state coverage', () => {
  it('can reach every state in the spec', () => {
    for (const name of ALL_STATES) {
      expect(stateNamed(name).name, `could not reach '${name}'`).toBe(name);
    }
  });
});

describe('no dead ends (§5.2, §8)', () => {
  it('every state returns to idle when left alone, or is waiting on a real event', () => {
    for (const name of ALL_STATES) {
      const start = stateNamed(name);
      let s = start;
      let now = start.enteredAt;

      // Twenty minutes of nothing but clock.
      for (let i = 0; i < 2000 && s.name !== 'idle'; i++) {
        now += 600;
        s = reduce(s, { type: 'tick', now }, opts({}, 7));
      }

      if (s.name === 'idle') continue;

      // The only states allowed to wait indefinitely are the ones a user
      // action releases, and each must actually be released by it.
      if (s.name === 'hidden') {
        expect(reduce(s, { type: 'show' }, opts()).name).toBe('idle');
        continue;
      }
      if (s.name === 'sleeping') {
        const woken = reduce(s, { type: 'pointer', over: false, near: true, dx: 0 }, opts());
        expect(woken.name).toBe('reacting');
        continue;
      }
      if (s.name === 'dragged') {
        const dropped = reduce(s, { type: 'dragEnd' }, opts());
        expect(dropped.nextDecisionAt).toBeLessThan(Infinity);
        continue;
      }
      throw new Error(`state '${name}' settled in '${s.name}', which never resolves`);
    }
  });

  it('a dragged Bozo always lands, even if the landed event is lost', () => {
    let s = stateNamed('dragged');
    s = reduce(s, { type: 'dragEnd' }, opts());
    // No `landed` arrives; the deadline must still rescue him.
    s = reduce(s, { type: 'tick', now: s.nextDecisionAt + 1 }, opts());
    expect(s.name).toBe('idle');
  });

  it('a hung request does not strand Bozo in thinking', () => {
    let s = stateNamed('thinking');
    s = reduce(s, { type: 'tick', now: s.nextDecisionAt + 1 }, opts());
    expect(s.name).toBe('idle');
  });

  it('no state waits longer than MAX_STATE_MS without a reason', () => {
    for (const name of ALL_STATES) {
      const s = stateNamed(name);
      if (s.nextDecisionAt === Infinity) {
        expect(['dragged', 'sleeping', 'hidden']).toContain(s.name);
        continue;
      }
      expect(s.nextDecisionAt - s.enteredAt).toBeLessThanOrEqual(
        name === 'thinking' || name === 'talking' ? 120_000 : MAX_STATE_MS,
      );
    }
  });
});

describe('interrupt ranking (§5.2)', () => {
  it('hide wins from every state', () => {
    for (const name of ALL_STATES) {
      expect(reduce(stateNamed(name), { type: 'hide' }, opts()).name).toBe('hidden');
    }
  });

  it('nothing but show escapes hidden', () => {
    const hidden = stateNamed('hidden');
    const events: BozoEvent[] = [
      { type: 'click' },
      { type: 'doubleClick' },
      { type: 'musicStart', intensity: 1 },
      { type: 'thinkStart' },
      { type: 'tick', now: 999_999 },
      { type: 'systemIdle', millis: 10 * 60 * 1000 },
    ];
    for (const event of events) {
      expect(reduce(hidden, event, opts()).name).toBe('hidden');
    }
    expect(reduce(hidden, { type: 'show' }, opts()).name).toBe('idle');
  });

  it('dragging interrupts dancing and chatting', () => {
    for (const name of ['dancing', 'talking', 'thinking', 'sleeping'] as StateName[]) {
      expect(reduce(stateNamed(name), { type: 'dragStart' }, opts()).name).toBe('dragged');
    }
  });

  it('resumes dancing when music continues after an interruption', () => {
    const idle = stateNamed('idle');
    expect(reduce(idle, { type: 'musicLevel', intensity: 0.9 }, opts()).name).toBe('dancing');
    expect(reduce(idle, { type: 'musicLevel', intensity: 0.9 }, opts({ musicEnabled: false })).name).toBe('idle');
    expect(reduce(stateNamed('thinking'), { type: 'musicLevel', intensity: 0.9 }, opts()).name).toBe('thinking');
  });
  it('dances to quiet music rather than switching to the listening pose', () => {
    const start = reduce(stateNamed('idle'), { type: 'musicStart', intensity: 0.1 }, opts());
    expect(start.animation).toBe('dance');
    expect(reduce(start, { type: 'musicLevel', intensity: 0.1 }, opts()).animation).toBe('dance');
  });
  it('music never interrupts a reply', () => {
    for (const name of ['thinking', 'talking'] as StateName[]) {
      const s = stateNamed(name);
      expect(reduce(s, { type: 'musicStart', intensity: 1 }, opts()).name).toBe(name);
    }
  });

  it('typing does not interrupt a reply in progress', () => {
    const talking = stateNamed('talking');
    expect(reduce(talking, { type: 'userTyping' }, opts()).name).toBe('talking');
  });

  it('music reactions can be switched off entirely (§5.6)', () => {
    const idle = stateNamed('idle');
    const s = reduce(idle, { type: 'musicStart', intensity: 1 }, opts({ musicEnabled: false }));
    expect(s.name).toBe('idle');
  });
});

describe('sleep (§5.2)', () => {
  it('dozes off after the configured idle time', () => {
    const idle = stateNamed('idle');
    const s = reduce(idle, { type: 'systemIdle', millis: 5 * 60 * 1000 }, opts());
    expect(s.name).toBe('sleeping');
    expect(s.animation).toBe('sleep');
    expect(s.face).toBe('sleepy');
  });

  it('stays awake just under the threshold', () => {
    const idle = stateNamed('idle');
    const s = reduce(idle, { type: 'systemIdle', millis: 5 * 60 * 1000 - 1 }, opts());
    expect(s.name).toBe('idle');
  });

  it('never falls asleep mid-conversation or mid-dance', () => {
    for (const name of ['thinking', 'talking', 'dancing', 'dragged'] as StateName[]) {
      const s = reduce(stateNamed(name), { type: 'systemIdle', millis: 60 * 60 * 1000 }, opts());
      expect(s.name).toBe(name);
    }
  });

  it('wakes surprised when the cursor comes near', () => {
    const asleep = stateNamed('sleeping');
    const s = reduce(asleep, { type: 'pointer', over: false, near: true, dx: 0 }, opts());
    expect(s.face).toBe('surprised');
    expect(s.asleep).toBe(false);
  });

  it('keeps sleeping when the cursor is far away', () => {
    const asleep = stateNamed('sleeping');
    const s = reduce(asleep, { type: 'pointer', over: false, near: false, dx: 0 }, opts());
    expect(s.name).toBe('sleeping');
  });
});

describe('replies (§5.4)', () => {
  it('maps every emotion to a face', () => {
    const emotions: Emotion[] = [
      'happy', 'surprised', 'sad', 'sleepy', 'angry',
      'annoyed', 'thinking', 'neutral', 'excited',
    ];
    for (const emotion of emotions) {
      expect(faceForEmotion(emotion)).toBeTruthy();
    }
  });

  it('maps every action to an animation, or to none', () => {
    expect(animationForAction('none')).toBeNull();
    for (const action of ['wave', 'jump', 'dance', 'point', 'sit'] as const) {
      expect(animationForAction(action)).toBeTruthy();
    }
  });

  it('a sad message makes Bozo look sad (acceptance test 4)', () => {
    const s = reduce(
      stateNamed('thinking'),
      { type: 'replyStart', emotion: 'sad', action: 'none', text: 'Oh no.' },
      opts(),
    );
    expect(s.face).toBe('sad');
    expect(s.bubble).toBe('Oh no.');
  });

  it('presenting search results points (acceptance test 3)', () => {
    const s = reduce(
      stateNamed('thinking'),
      { type: 'replyStart', emotion: 'happy', action: 'point' },
      opts(),
    );
    expect(s.animation).toBe('point');
  });
});

describe('idle behaviour (§5.2)', () => {
  it('schedules the next action 8-20 s out at normal activity', () => {
    const s = stateNamed('idle');
    const gap = s.nextDecisionAt - s.enteredAt;
    expect(gap).toBeGreaterThanOrEqual(8_000);
    expect(gap).toBeLessThanOrEqual(20_000);
  });

  it('hyper acts more often than calm', () => {
    const hyper = reduce(initialState(0), { type: 'show' }, opts({ activity: 'hyper' }));
    const calm = reduce(initialState(0), { type: 'show' }, opts({ activity: 'calm' }));
    expect(hyper.nextDecisionAt).toBeLessThan(calm.nextDecisionAt);
  });

  it('eventually picks each of its idle actions', () => {
    const seen = new Set<string>();
    const rng = seeded(99);
    for (let i = 0; i < 5000; i++) seen.add(pickIdleAction(rng));
    expect(seen).toEqual(
      new Set(['look', 'blink', 'sit', 'walk', 'fix', 'laptop', 'pickup']),
    );
  });

  it('reduce motion keeps Bozo still', () => {
    for (let seed = 0; seed < 50; seed++) {
      const idle = reduce(initialState(0), { type: 'show' }, opts({ reduceMotion: true }, seed));
      const next = reduce(
        idle,
        { type: 'tick', now: idle.nextDecisionAt + 1 },
        opts({ reduceMotion: true }, seed),
      );
      expect(['reacting', 'idle']).toContain(next.name);
      expect(next.animation).toBe('idle');
    }
  });

  it('wandering ends on its own once the distance is walked', () => {
    let s = stateNamed('wandering');
    const o = opts();
    let now = s.enteredAt;
    for (let i = 0; i < 1000 && s.name === 'wandering'; i++) {
      now += 16;
      s = reduce(s, { type: 'tick', now }, o);
    }
    expect(s.name).toBe('idle');
  });

  it('keeps a late click readable for four seconds after the jump finishes', () => {
    const clicked = reduce(stateNamed('idle'), { type: 'click' }, { ...opts(), now: 91_000 });
    const landed = reduce(clicked, { type: 'animationDone' }, { now: 91_520 });
    expect(landed.animation).toBe('idle');
    expect(landed.bubble).toBeTruthy();
    const music = reduce(landed, { type: 'musicStart', intensity: 1 }, { now: 92_000 });
    expect(reduce(music, { type: 'tick', now: 94_999 }).bubble).toBe(clicked.bubble);
    expect(reduce(music, { type: 'tick', now: 95_000 }).bubble).toBeNull();
  });

  it('restarts the reading time on the next click', () => {
    const first = reduce(stateNamed('idle'), { type: 'click' }, { now: 2_000 });
    const next = reduce(first, { type: 'click' }, { now: 5_500 });
    expect(reduce(next, { type: 'tick', now: 9_499 }).bubble).toBeTruthy();
  });

  it('a click makes Bozo jump and say something short', () => {
    const s = reduce(stateNamed('idle'), { type: 'click' }, opts());
    expect(s.animation).toBe('jump');
    expect(CLICK_LINES).toContain(s.bubble as (typeof CLICK_LINES)[number]);
  });
});

describe('the atlas backs every state the machine can produce', () => {
  const atlasPath = fileURLToPath(
    new URL('../../../../packages/sprites/dist/bozo-anims.json', import.meta.url),
  );
  const atlas = JSON.parse(readFileSync(atlasPath, 'utf8')) as {
    animations: Record<string, unknown>;
    faces: Record<string, unknown>;
  };

  it('every animation the machine can select exists in the atlas', () => {
    const produced = new Set<string>();
    const rng = seeded(4242);
    const events: BozoEvent[] = [
      { type: 'show' },
      { type: 'click' },
      { type: 'doubleClick' },
      { type: 'dragStart' },
      { type: 'dragEnd' },
      { type: 'landed' },
      { type: 'userTyping' },
      { type: 'thinkStart' },
      { type: 'replyEnd' },
      { type: 'musicStart', intensity: 0.9 },
      { type: 'musicStart', intensity: 0.1 },
      { type: 'musicStop' },
      { type: 'systemIdle', millis: 10 * 60 * 1000 },
      { type: 'pointer', over: true, near: true, dx: 1 },
      { type: 'animationDone' },
    ];

    let s = initialState(0);
    let now = 0;
    for (let i = 0; i < 20_000; i++) {
      now += 500;
      const event =
        i % 3 === 0
          ? ({ type: 'tick', now } as BozoEvent)
          : (events[Math.floor(rng() * events.length)] as BozoEvent);
      s = reduce(s, event.type === 'tick' ? { type: 'tick', now } : event, {
        config: DEFAULT_CONFIG,
        rng,
      });
      produced.add(s.animation);
      produced.add(`face:${s.face}`);
    }

    // Every reply action and emotion too, not just what the walk happened to hit.
    for (const action of ['wave', 'jump', 'dance', 'point', 'sit'] as const) {
      produced.add(animationForAction(action) as string);
    }
    for (const emotion of [
      'happy', 'surprised', 'sad', 'sleepy', 'angry',
      'annoyed', 'thinking', 'neutral', 'excited',
    ] as Emotion[]) {
      produced.add(`face:${faceForEmotion(emotion)}`);
    }

    for (const name of produced) {
      if (name.startsWith('face:')) {
        const face = name.slice(5);
        expect(atlas.faces[face], `atlas has no face '${face}'`).toBeTruthy();
      } else {
        expect(atlas.animations[name], `atlas has no animation '${name}'`).toBeTruthy();
      }
    }

    // The random walk should have been broad enough to be worth trusting.
    expect(produced.size).toBeGreaterThan(12);
  });
});
