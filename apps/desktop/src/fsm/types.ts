/** Bozo's behaviour state machine — the vocabulary. */

/** BOZO_SPEC.md §5.2. */
export type StateName =
  | 'idle'
  | 'wandering'
  | 'sitting'
  | 'sleeping'
  | 'greeting'
  | 'listening'
  | 'thinking'
  | 'talking'
  | 'reacting'
  | 'dancing'
  | 'dragged'
  | 'hidden';

export type AnimName =
  | 'idle'
  | 'walk_right'
  | 'walk_left'
  | 'wave'
  | 'sit'
  | 'jump'
  | 'point'
  | 'think'
  | 'sleep'
  | 'pickup'
  | 'fix'
  | 'laptop'
  | 'dance'
  | 'listen'
  | 'drag'
  | 'fall_land'
  | 'talk';

export type FaceName =
  | 'neutral'
  | 'happy'
  | 'surprised'
  | 'sad'
  | 'sleepy'
  | 'squint'
  | 'angry'
  | 'annoyed'
  | 'thinking'
  | 'excited'
  | 'blink'
  | 'loading'
  | 'talk';

/** The `emotion` field of a structured reply (§5.4). */
export type Emotion =
  | 'happy'
  | 'surprised'
  | 'sad'
  | 'sleepy'
  | 'angry'
  | 'annoyed'
  | 'thinking'
  | 'neutral'
  | 'excited';

/** The `action` field of a structured reply (§5.4). */
export type ReplyAction = 'none' | 'wave' | 'jump' | 'dance' | 'point' | 'sit';

export type ActivityLevel = 'calm' | 'normal' | 'hyper';

export interface BozoState {
  name: StateName;
  animation: AnimName;
  face: FaceName;
  /** Timestamp the machine entered this state. */
  enteredAt: number;
  /**
   * When the machine should act on its own next. `Infinity` means it is
   * waiting for an external event rather than a clock.
   */
  nextDecisionAt: number;
  /** Direction Bozo faces and walks: 1 right, -1 left. */
  direction: 1 | -1;
  /** Pixels of walking left to do in the current `wandering` stint. */
  walkRemaining: number;
  /** State to resume once a transient state finishes. */
  resumeTo: StateName;
  /** Short line to show in the speech bubble, if any. */
  bubble: string | null;
  /** Set while sleeping so a nearby cursor can wake him. */
  asleep: boolean;
}

export type BozoEvent =
  | { type: 'tick'; now: number }
  /** Cursor moved; `over` means it is on Bozo's pixels. */
  | { type: 'pointer'; over: boolean; near: boolean; dx: number }
  | { type: 'click' }
  | { type: 'doubleClick' }
  | { type: 'dragStart' }
  | { type: 'dragEnd' }
  | { type: 'landed' }
  | { type: 'userTyping' }
  | { type: 'thinkStart' }
  | { type: 'replyStart'; emotion: Emotion; action: ReplyAction; text?: string }
  | { type: 'replyEnd' }
  | { type: 'speechEnd' }
  | { type: 'musicStart'; intensity: number }
  | { type: 'musicLevel'; intensity: number }
  | { type: 'musicStop' }
  | { type: 'systemIdle'; millis: number }
  | { type: 'hide' }
  | { type: 'show' }
  | { type: 'animationDone' }
  | { type: 'say'; text: string; emotion?: Emotion };

export interface BozoConfig {
  activity: ActivityLevel;
  /** Milliseconds of system idle before Bozo dozes off (§5.2: 5 minutes). */
  sleepAfterMs: number;
  /** Hold still: no wandering, no random idle actions. */
  reduceMotion: boolean;
  /** Music reactions enabled (§5.6). */
  musicEnabled: boolean;
}

export const DEFAULT_CONFIG: BozoConfig = {
  activity: 'normal',
  sleepAfterMs: 5 * 60 * 1000,
  reduceMotion: false,
  musicEnabled: true,
};

/** Injectable randomness so the machine is deterministic under test. */
export type Rng = () => number;
