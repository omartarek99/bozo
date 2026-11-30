/**
 * Bozo's voice (§5.5).
 *
 * Uses the Web Speech API with the voices already installed in Windows — free,
 * offline, and nothing extra to download. Pitch and rate are pushed up a little
 * so a stock system voice reads as a small robot rather than a narrator.
 *
 * The decision-making here is deliberately pure and exported, so voice choice,
 * text cleanup and clamping can be tested without a speech engine present.
 */

/** §5.5: "default pitch is about 1.4 and rate about 1.05". */
export const DEFAULT_PITCH = 1.4;
export const DEFAULT_RATE = 1.05;

/** The Web Speech API's own accepted ranges. */
export const PITCH_RANGE = { min: 0, max: 2 } as const;
export const RATE_RANGE = { min: 0.1, max: 10 } as const;

export interface VoiceInfo {
  name: string;
  lang: string;
  default: boolean;
}

export const clampPitch = (value: number): number =>
  Math.min(PITCH_RANGE.max, Math.max(PITCH_RANGE.min, Number.isFinite(value) ? value : DEFAULT_PITCH));

export const clampRate = (value: number): number =>
  Math.min(RATE_RANGE.max, Math.max(RATE_RANGE.min, Number.isFinite(value) ? value : DEFAULT_RATE));

/**
 * Choose which installed voice to speak with.
 *
 * The remembered voice wins if it is still installed — voices come and go when
 * the user changes Windows language settings. Otherwise prefer the system
 * default, then anything English, then whatever exists.
 */
export function pickVoice<T extends VoiceInfo>(
  voices: readonly T[],
  preferredName: string | null,
): T | null {
  if (voices.length === 0) return null;

  if (preferredName) {
    const remembered = voices.find((voice) => voice.name === preferredName);
    if (remembered) return remembered;
  }

  return (
    voices.find((voice) => voice.default && voice.lang.startsWith('en')) ??
    voices.find((voice) => voice.lang.startsWith('en')) ??
    voices.find((voice) => voice.default) ??
    voices[0] ??
    null
  );
}

/**
 * Turn a reply into something worth hearing.
 *
 * Replies can carry URLs from search sources and light markdown; read aloud
 * verbatim, a URL is thirty seconds of punctuation. The text shown on screen is
 * never changed — only what is spoken.
 */
export function cleanForSpeech(text: string): string {
  return (
    text
      // Fenced code: say that there is some, rather than read the syntax.
      .replace(/```[\s\S]*?```/g, ' code block ')
      .replace(/`([^`]+)`/g, '$1')
      // Markdown links keep their label and drop the target.
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
      // A bare URL becomes a word.
      .replace(/https?:\/\/\S+/g, ' link ')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/(^|\s)[*_]([^*_]+)[*_]/g, '$1$2')
      // Bullets and headings are layout, not speech.
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/* --------------------------------------------------------------- the beep */

/**
 * A short 8-bit beep before Bozo speaks (§5.5).
 *
 * Synthesised rather than shipped as a file: a square wave is three lines of
 * Web Audio, adds nothing to the installer, and matches the sprite's era.
 */
export async function playBeep(volume = 0.12, timeoutMs = 400): Promise<void> {
  type AudioContextCtor = new () => AudioContext;
  const Ctor: AudioContextCtor | undefined =
    typeof AudioContext !== 'undefined'
      ? AudioContext
      : (globalThis as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  if (!Ctor) return;

  const context = new Ctor();
  try {
    if (context.state === 'suspended') await context.resume();

    const now = context.currentTime;
    const gain = context.createGain();
    gain.connect(context.destination);
    // Hard edges, no fade: a soft envelope would sound wrong against pixels.
    gain.gain.setValueAtTime(volume, now);
    gain.gain.setValueAtTime(volume, now + 0.085);
    gain.gain.setValueAtTime(0, now + 0.09);

    const osc = context.createOscillator();
    osc.type = 'square';
    // Two steps up, the shape of a console power-on.
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.045);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.1);

    // Bounded wait. If the context is suspended by an autoplay policy, or the
    // device goes away mid-beep, `onended` may never fire — and since speech
    // waits on this, Bozo would go permanently silent rather than just
    // beep-less.
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      osc.onended = done;
    });
  } finally {
    // Audio contexts are a limited resource; a leaked one per reply would
    // eventually stop Bozo making any sound at all.
    await context.close().catch(() => {});
  }
}

/* -------------------------------------------------------------- speaking */

export interface SpeakOptions {
  voiceName: string | null;
  pitch: number;
  rate: number;
  /** Fired per word, for driving the talk animation. */
  onBoundary?: () => void;
  onStart?: () => void;
  onEnd?: () => void;
}

export interface SpeechEngine {
  readonly supported: boolean;
  voices(): Promise<VoiceInfo[]>;
  speak(text: string, options: SpeakOptions): Promise<void>;
  cancel(): void;
  readonly speaking: boolean;
}

/** The real engine, backed by window.speechSynthesis. */
export function createSpeechEngine(): SpeechEngine {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;

  return {
    supported: Boolean(synth),

    get speaking() {
      return Boolean(synth?.speaking);
    },

    async voices() {
      if (!synth) return [];
      const read = () =>
        synth.getVoices().map((voice) => ({
          name: voice.name,
          lang: voice.lang,
          default: voice.default,
        }));

      const immediate = read();
      if (immediate.length > 0) return immediate;

      // The list is populated asynchronously on first use in WebView2.
      return new Promise<VoiceInfo[]>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          synth.removeEventListener('voiceschanged', done);
          resolve(read());
        };
        const timer = setTimeout(done, 1500);
        synth.addEventListener('voiceschanged', done);
      });
    },

    async speak(text, options) {
      if (!synth) return;
      const spoken = cleanForSpeech(text);
      if (spoken.length === 0) return;

      // Anything still queued belongs to a previous reply. Only cancel when
      // there is something to cancel: in Chromium a cancel() immediately
      // followed by speak() can swallow the new utterance.
      if (synth.speaking || synth.pending) synth.cancel();
      // A failed beep must never stop Bozo talking.
      await playBeep().catch(() => {});

      const utterance = new SpeechSynthesisUtterance(spoken);
      utterance.pitch = clampPitch(options.pitch);
      utterance.rate = clampRate(options.rate);

      const chosen = pickVoice(synth.getVoices(), options.voiceName);
      if (chosen) {
        const match = synth.getVoices().find((voice) => voice.name === chosen.name);
        if (match) utterance.voice = match;
      }

      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          options.onEnd?.();
          resolve();
        };

        utterance.onstart = () => options.onStart?.();
        utterance.onboundary = () => options.onBoundary?.();
        utterance.onend = finish;
        // A cancel or a voice failure must still release the caller, or Bozo
        // would be stuck in the talking state for ever.
        utterance.onerror = finish;

        synth.speak(utterance);
      });
    },

    cancel() {
      synth?.cancel();
    },
  };
}
