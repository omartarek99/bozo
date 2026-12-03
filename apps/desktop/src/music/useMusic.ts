/**
 * Music reactions in the pet window (§5.6).
 *
 * Rust listens to the speakers and sends loudness, beats and tempo; this turns
 * them into state-machine events and animation timing. Beats are never
 * throttled — they are the thing Bozo dances to.
 */

import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';

import { safeInvoke } from '../lib/bridge.ts';
import { cleanUntrusted } from '../lib/untrusted.ts';
import type { BozoEvent } from '../fsm/types.ts';

export interface MusicLevel {
  rms: number;
  beat: boolean;
  bpm: number | null;
  music: boolean;
}

export interface NowPlaying {
  title: string;
  artist: string;
  playing: boolean;
}

/**
 * Loudness that counts as "going for it". Typical music sits around 0.05–0.2
 * RMS, so this puts ordinary listening comfortably into dancing.
 */
const FULL_TILT_RMS = 0.15;

/** How long a track announcement stays on screen. */
const TRACK_BUBBLE_MS = 5000;

export const startMusic = (sensitivity: number): Promise<void> =>
  safeInvoke('start_music', { sensitivity });

export const stopMusic = (): Promise<void> => safeInvoke('stop_music');

export const audioOutputName = (): Promise<string | null> => safeInvoke('audio_output_name');

export interface UseMusic {
  /** Increments on every detected beat, for stepping the dance frame. */
  beat: number;
  /** Current tempo, so the player can match its speed. */
  bpm: number | null;
  /** A track announcement to show, or null. */
  trackBubble: string | null;
  listening: boolean;
}

export function useMusic(
  enabled: boolean,
  sensitivity: number,
  send: (event: BozoEvent) => void,
): UseMusic {
  const [beat, setBeat] = useState(0);
  const [bpm, setBpm] = useState<number | null>(null);
  const [trackBubble, setTrackBubble] = useState<string | null>(null);
  const [listening, setListening] = useState(false);

  const wasMusic = useRef(false);
  const bubbleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // §5.6: when music reactions are off, the capture thread stops rather than
  // idling — the device is released and nothing is analysed.
  useEffect(() => {
    let cancelled = false;
    if (enabled) {
      void startMusic(sensitivity)
        .then(() => !cancelled && setListening(true))
        .catch(() => setListening(false));
    } else {
      void stopMusic().catch(() => {});
      setListening(false);
      if (wasMusic.current) {
        wasMusic.current = false;
        send({ type: 'musicStop' });
      }
    }
    return () => {
      cancelled = true;
    };
  }, [enabled, sensitivity, send]);

  // Always stop the thread when the window goes away.
  useEffect(() => () => void stopMusic().catch(() => {}), []);

  useEffect(() => {
    const subs: Array<() => void> = [];
    let dead = false;
    const track = (p: Promise<() => void>) => {
      void p.then((fn) => (dead ? fn() : subs.push(fn))).catch(() => {});
    };

    track(
      listen<MusicLevel>('bozo://music/level', (event) => {
        const level = event.payload;
        const intensity = intensityOf(level.rms);

        if (level.music && !wasMusic.current) {
          wasMusic.current = true;
          send({ type: 'musicStart', intensity });
        } else if (!level.music && wasMusic.current) {
          wasMusic.current = false;
          send({ type: 'musicStop' });
          setBpm(null);
        } else if (level.music) {
          send({ type: 'musicLevel', intensity });
        }

        if (level.bpm !== null) setBpm(level.bpm);
        // Each beat steps the dance on a frame, so Bozo moves in time rather
        // than on a timer that happens to be running.
        if (level.beat) setBeat((n) => n + 1);
      }),
    );

    track(
      listen<NowPlaying>('bozo://music/track', (event) => {
        // Metadata anyone can write, shown in Bozo's own voice — so it is
        // cleaned before it gets there.
        const title = cleanUntrusted(event.payload.title, { limit: 70 });
        const artist = cleanUntrusted(event.payload.artist, { limit: 50 });
        if (!title) return;
        setTrackBubble(
          artist
            ? `♪ Ooh, ${title} by ${artist}! Beep-boop!`
            : `♪ Ooh, ${title}! Beep-boop!`,
        );
        if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
        bubbleTimer.current = setTimeout(() => setTrackBubble(null), TRACK_BUBBLE_MS);
      }),
    );

    return () => {
      dead = true;
      for (const unsub of subs) unsub();
      if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
    };
  }, [send]);

  return { beat, bpm, trackBubble, listening };
}

/** Exported for tests: how loudness maps onto Bozo's enthusiasm. */
export const intensityOf = (rms: number): number =>
  Math.min(1, Math.max(0, rms / FULL_TILT_RMS));
