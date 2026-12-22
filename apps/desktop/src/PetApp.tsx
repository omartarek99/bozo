/**
 * Wires Bozo together: settings, the behaviour machine, the sprite stage,
 * window placement and the tray.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { PetStage } from './components/PetStage.tsx';
import { SpeechBubble } from './components/SpeechBubble.tsx';
import { useBozo } from './fsm/useBozo.ts';
import type { BozoConfig, Emotion, ReplyAction } from './fsm/types.ts';
import {
  inTauri,
  onTrayMenu,
  petPosition,
  placeOnTaskbar,
  restorePosition,
  setPetVisible,
  workArea,
} from './lib/bridge.ts';
import { onPetAction } from './lib/petActions.ts';
import {
  onChatEvents,
  openMenu,
  onVoiceStop,
  openChat,
  openSettings,
  publishVoiceState,
} from './lib/chat.ts';
import { useSettings } from './stores/settings.ts';
import { useVoice } from './voice/useVoice.ts';
import { useMusic } from './music/useMusic.ts';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** A short reply fits in the bubble; a long one belongs in the panel (§5.3). */
const BUBBLE_MAX = 140;

/** The spoken text of an assistant turn, from its content blocks. */
function textOf(blocks: unknown[]): string {
  return blocks
    .filter(
      (block): block is { type: string; text: string } =>
        typeof block === 'object' &&
        block !== null &&
        (block as { type?: unknown }).type === 'text' &&
        typeof (block as { text?: unknown }).text === 'string',
    )
    .map((block) => block.text)
    .join('');
}

export default function PetApp() {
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

  /* ------------------------------------------------------------- voice */

  const voice = useVoice(
    useMemo(
      () => ({
        enabled: settings.voiceEnabled,
        voiceName: settings.voiceName,
        pitch: settings.voicePitch,
        rate: settings.voiceRate,
      }),
      [settings.voiceEnabled, settings.voiceName, settings.voicePitch, settings.voiceRate],
    ),
    useMemo(
      () => ({
        // Bozo stays in `talking` for as long as he is actually speaking, so
        // the state machine and the sound end together.
        onEnd: () => send({ type: 'speechEnd' }),
      }),
      [send],
    ),
  );

  /* ------------------------------------------------------------- music */

  const music = useMusic(settings.musicEnabled, settings.musicSensitivity, send);

  // Held in a ref so the chat event subscription does not need re-binding
  // every time a voice setting changes.
  const hasVoice = useRef(false);
  hasVoice.current = settings.voiceEnabled && voice.supported;
  const speakRef = useRef(voice.speak);
  speakRef.current = voice.speak;

  // The tray's Mute item and the panel's speaker toggle both land here.
  useEffect(() => {
    if (!settings.voiceEnabled) voice.stop();
    // `voice` is stable apart from its callbacks; only the toggle matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.voiceEnabled]);

  // Tell the chat panel when Bozo is talking, so it can offer a Stop button,
  // and accept a Stop press from it.
  useEffect(() => {
    void publishVoiceState(voice.speaking).catch(() => {});
  }, [voice.speaking]);

  useEffect(() => {
    if (!inTauri()) return;
    let unlisten: (() => void) | null = null;
    let dead = false;
    void onVoiceStop(() => voice.stop())
      .then((fn) => (dead ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      dead = true;
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const requestChat = useCallback(() => {
    void openChat().catch(() => {});
  }, []);

  // A click on Bozo opens the quick menu. He still jumps — the machine's
  // `click` reaction is what makes him feel poked — but the click now leads
  // somewhere instead of just being cute.
  const requestMenu = useCallback(() => {
    void openMenu().catch(() => {});
  }, []);

  // Things the menu asks him to do.
  useEffect(() => {
    if (!inTauri()) return;
    let unlisten: (() => void) | null = null;
    let dead = false;
    void onPetAction((action) => {
      switch (action) {
        case 'dance':
          send({ type: 'musicStart', intensity: 1 });
          break;
        case 'sleep':
          send({ type: 'systemIdle', millis: Number.MAX_SAFE_INTEGER });
          break;
        case 'wave':
          send({ type: 'replyStart', emotion: 'happy', action: 'wave' });
          break;
        case 'jump':
          send({ type: 'click' });
          break;
      }
    })
      .then((fn) => (dead ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      dead = true;
      unlisten?.();
    };
  }, [send]);

  // §5.3: the chat also opens on a global hotkey, configurable in settings.
  useEffect(() => {
    if (!inTauri() || !loaded) return;
    const combo = settings.hotkey;
    let registered = false;

    void (async () => {
      try {
        const { register, unregister, isRegistered } = await import(
          '@tauri-apps/plugin-global-shortcut'
        );
        if (await isRegistered(combo)) await unregister(combo);
        await register(combo, (event) => {
          // The plugin fires on both press and release.
          if (event.state === 'Pressed') requestChat();
        });
        registered = true;
      } catch {
        // Another app already owns the combo; the tray and double-click still work.
      }
    })();

    return () => {
      if (!registered) return;
      void import('@tauri-apps/plugin-global-shortcut')
        .then(({ unregister }) => unregister(combo))
        .catch(() => {});
    };
  }, [loaded, settings.hotkey, requestChat]);

  /* ---------------------------------------- react to the conversation */

  // Rust broadcasts the chat stream to every window, so the pet reacts to the
  // same events the panel renders — no extra plumbing between the two windows.
  useEffect(() => {
    if (!inTauri()) return;
    let unlisten: (() => void) | null = null;
    let dead = false;
    let streamed = '';

    void onChatEvents({
      onStart: () => {
        streamed = '';
        send({ type: 'thinkStart' });
      },
      onDelta: (text) => {
        streamed += text;
        if (streamed.length <= BUBBLE_MAX) {
          send({
            type: 'replyStart',
            emotion: 'neutral',
            action: 'none',
            text: streamed,
          });
        }
      },
      onFeeling: (feeling) => {
        // The emotion lands once Bozo has written his reply, so this is the
        // point where his face and body catch up with what he said.
        send({
          type: 'replyStart',
          emotion: feeling.emotion as Emotion,
          action: feeling.action as ReplyAction,
          ...(streamed.length > 0 && streamed.length <= BUBBLE_MAX
            ? { text: streamed }
            : {}),
        });
      },
      onDone: (done) => {
        // Speak the finished reply rather than the streamed fragments: this
        // text is authoritative, and half a sentence read aloud mid-stream
        // would collide with the rest of it.
        const text = textOf(done.blocks) || streamed;
        if (text.trim() && hasVoice.current) {
          speakRef.current(text);
        } else if (text.trim() && text.length <= BUBBLE_MAX) {
          send({ type: 'say', text });
        } else {
          send({ type: 'replyEnd' });
        }
      },
      onError: (error) => {
        if (error.kind === 'cancelled') {
          send({ type: 'replyEnd' });
          return;
        }
        send({
          type: 'say',
          text: error.message,
          emotion: error.kind === 'offline' ? 'sad' : 'annoyed',
        });
      },
    })
      .then((fn) => (dead ? fn() : (unlisten = fn)))
      .catch(() => {});

    return () => {
      dead = true;
      unlisten?.();
    };
  }, [send]);

  useEffect(() => {
    if (!inTauri()) return;
    let unlisten: (() => void) | null = null;
    let dead = false;

    void onTrayMenu((id) => {
      switch (id) {
        case 'chat':
          send({ type: 'doubleClick' });
          requestChat();
          break;
        case 'mute':
          void update({ voiceEnabled: !settings.voiceEnabled });
          break;
        case 'music':
          void update({ musicEnabled: !settings.musicEnabled });
          break;
        case 'settings':
          void openSettings().catch(() => {});
          break;
        case 'about':
          send({ type: 'say', text: 'Bozo, model K-95. Nice to meet you!', emotion: 'happy' });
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
  }, [send, requestChat, update, settings.voiceEnabled, settings.musicEnabled]);

  return (
    <div className="stage">
      <SpeechBubble text={state.bubble ?? music.trackBubble} side={bubbleSide} />
      <PetStage
        state={state}
        send={send}
        scale={settings.scale}
        reduceMotion={settings.reduceMotion}
        onOpenChat={requestChat}
        onOpenMenu={requestMenu}
        boundaryTick={voice.boundary + music.beat}
        bpm={state.name === 'dancing' ? music.bpm : null}
      />
    </div>
  );
}
