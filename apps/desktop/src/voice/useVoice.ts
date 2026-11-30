/**
 * Speaking, as the pet window does it.
 *
 * The pet window owns the voice rather than the chat panel, for two reasons:
 * it is always alive, so Bozo still speaks when the panel is closed (§5.3), and
 * the word boundaries that drive his talk animation arrive where the sprite is.
 * Exactly one window must own this, or a reply would be read twice.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { createSpeechEngine, type SpeechEngine, type VoiceInfo } from './speech.ts';

export interface VoiceSettings {
  enabled: boolean;
  voiceName: string | null;
  pitch: number;
  rate: number;
}

export interface UseVoice {
  /** Installed Windows voices, for the settings picker. */
  voices: VoiceInfo[];
  speaking: boolean;
  /** Increments once per spoken word, for animation sync. */
  boundary: number;
  supported: boolean;
  speak: (text: string) => void;
  stop: () => void;
}

export interface VoiceCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
}

export function useVoice(settings: VoiceSettings, callbacks: VoiceCallbacks = {}): UseVoice {
  const engineRef = useRef<SpeechEngine | null>(null);
  if (engineRef.current === null) engineRef.current = createSpeechEngine();
  const engine = engineRef.current;

  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [boundary, setBoundary] = useState(0);

  // Callbacks are read through a ref so a re-render cannot leave a stale
  // closure speaking into the void.
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    let cancelled = false;
    void engine.voices().then((found) => {
      if (!cancelled) setVoices(found);
    });
    return () => {
      cancelled = true;
    };
  }, [engine]);

  // Never leave speech running after the window goes away.
  useEffect(() => () => engine.cancel(), [engine]);

  // Turning the toggle off mid-sentence stops Bozo immediately.
  useEffect(() => {
    if (!settings.enabled && engine.speaking) {
      engine.cancel();
      setSpeaking(false);
    }
  }, [engine, settings.enabled]);

  const stop = useCallback(() => {
    engine.cancel();
    setSpeaking(false);
    callbacksRef.current.onEnd?.();
  }, [engine]);

  const speak = useCallback(
    (text: string) => {
      const current = settingsRef.current;
      if (!current.enabled || !engine.supported) {
        // Voice is off: the caller still needs its completion signal, or Bozo
        // would stay in the talking state waiting for speech that never comes.
        callbacksRef.current.onEnd?.();
        return;
      }

      setSpeaking(true);
      void engine
        .speak(text, {
          voiceName: current.voiceName,
          pitch: current.pitch,
          rate: current.rate,
          onStart: () => callbacksRef.current.onStart?.(),
          onBoundary: () => setBoundary((n) => n + 1),
          onEnd: () => {
            setSpeaking(false);
            callbacksRef.current.onEnd?.();
          },
        })
        .catch(() => {
          setSpeaking(false);
          callbacksRef.current.onEnd?.();
        });
    },
    [engine],
  );

  return {
    voices,
    speaking,
    boundary,
    supported: engine.supported,
    speak,
    stop,
  };
}
