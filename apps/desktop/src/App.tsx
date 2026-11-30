/**
 * Wires Bozo together: settings, the behaviour machine, the sprite stage,
 * window placement and the tray.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { PetStage } from './components/PetStage.tsx';
import { SpeechBubble } from './components/SpeechBubble.tsx';
import { useBozo } from './fsm/useBozo.ts';
import type { BozoConfig } from './fsm/types.ts';
import {
  inTauri,
  onTrayMenu,
  petPosition,
  placeOnTaskbar,
  restorePosition,
  setPetVisible,
  workArea,
} from './lib/bridge.ts';
import { useSettings } from './stores/settings.ts';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function App() {
  const { settings, loaded, init, update } = useSettings();
  const [bubbleSide, setBubbleSide] = useState<'left' | 'right'>('left');
  const placed = useRef(false);

  const config: BozoConfig = useMemo(
    () => ({
      activity: settings.activity,
      sleepAfterMs: settings.sleepAfterMs,
      reduceMotion: settings.reduceMotion,
      musicEnabled: settings.musicEnabled,
    }),
    [settings.activity, settings.sleepAfterMs, settings.reduceMotion, settings.musicEnabled],
  );

  const { state, send } = useBozo(config);

  useEffect(() => {
    void init();
  }, [init]);

  /* --------------------------------------------- place the window, then show */

  useEffect(() => {
    if (!loaded || placed.current || !inTauri()) return;
    placed.current = true;

    void (async () => {
      // A remembered position only counts if the monitor it was on still
      // exists; otherwise Bozo would start off-screen.
      const restored = settings.position
        ? await restorePosition(settings.position.x, settings.position.y).catch(() => false)
        : false;
      if (!restored) {
        await placeOnTaskbar().catch(() => {});
      }

      // Shown only once he is in the right place, so there is no flash in the
      // top-left corner on startup.
      await setPetVisible(true).catch(() => {});

      // §5.2: greet on start and the first time each day.
      if (settings.lastGreetedOn !== today()) {
        void update({ lastGreetedOn: today() });
      }
    })();
  }, [loaded, settings.position, settings.lastGreetedOn, update]);

  /* ------------------------------------------------- remember where he ended up */

  useEffect(() => {
    if (state.name === 'dragged' || !inTauri()) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void petPosition()
        .then(([x, y]) => {
          if (cancelled) return;
          if (settings.position?.x === x && settings.position?.y === y) return;
          void update({ position: { x, y } });
        })
        .catch(() => {});
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state.name, settings.position, update]);

  /* ------------------------------------- flip the bubble near a screen edge */

  useEffect(() => {
    if (!inTauri()) return;
    void (async () => {
      try {
        const [x] = await petPosition();
        const area = await workArea();
        setBubbleSide(x > area.x + area.width / 2 ? 'right' : 'left');
      } catch {
        // Keep the default side.
      }
    })();
  }, [state.name]);

  /* ----------------------------------------------------------------- tray */

  const openChat = useCallback(() => {
    // The chat panel arrives in M3; until then this is the single place that
    // decides what "open the chat" means.
    console.info('Bozo: chat requested');
  }, []);

  useEffect(() => {
    if (!inTauri()) return;
    let unlisten: (() => void) | null = null;
    let dead = false;

    void onTrayMenu((id) => {
      switch (id) {
        case 'chat':
          send({ type: 'doubleClick' });
          openChat();
          break;
        case 'mute':
          void update({ voiceEnabled: !settings.voiceEnabled });
          break;
        case 'music':
          void update({ musicEnabled: !settings.musicEnabled });
          break;
        case 'settings':
          console.info('Bozo: settings requested');
          break;
        case 'about':
          send({ type: 'say', text: 'Bozo, model K-95. Beep!', emotion: 'happy' });
          break;
        default:
          break;
      }
    })
      .then((fn) => (dead ? fn() : (unlisten = fn)))
      .catch(() => {});

    return () => {
      dead = true;
      unlisten?.();
    };
  }, [send, openChat, update, settings.voiceEnabled, settings.musicEnabled]);

  return (
    <div className="stage">
      <SpeechBubble text={state.bubble} side={bubbleSide} />
      <PetStage
        state={state}
        send={send}
        scale={settings.scale}
        reduceMotion={settings.reduceMotion}
        onOpenChat={openChat}
      />
    </div>
  );
}
