/**
 * Drives the behaviour machine from real time and real events.
 *
 * The machine itself is pure (machine.ts); this hook is the only place that
 * knows about clocks, Tauri events and React. State lives in a ref and the
 * component re-renders only when something visible actually changes, so a
 * 60 Hz tick does not cost 60 renders a second.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { idleMillis, onCursor, onLanded, onVisibility } from '../lib/bridge.ts';
import { initialState, reduce } from './machine.ts';
import type { BozoConfig, BozoEvent, BozoState } from './types.ts';
import { DEFAULT_CONFIG } from './types.ts';

/** How often system idle time is polled. Cheap, and 5-minute resolution is plenty. */
const IDLE_POLL_MS = 5_000;

/** Distance in pixels that counts as the cursor being "near" a sleeping Bozo. */
const WAKE_RADIUS = 120;

function visiblyDifferent(a: BozoState, b: BozoState): boolean {
  return (
    a.name !== b.name ||
    a.animation !== b.animation ||
    a.face !== b.face ||
    a.bubble !== b.bubble ||
    a.direction !== b.direction
  );
}

export interface UseBozo {
  state: BozoState;
  send: (event: BozoEvent) => void;
}

export function useBozo(config: BozoConfig = DEFAULT_CONFIG): UseBozo {
  const configRef = useRef(config);
  configRef.current = config;

  const stateRef = useRef<BozoState>(initialState(performance.now()));
  const [visible, setVisible] = useState<BozoState>(stateRef.current);

  const send = useCallback((event: BozoEvent) => {
    const next = reduce(stateRef.current, event, { config: configRef.current, now: performance.now() });
    if (next === stateRef.current) return;
    const changed = visiblyDifferent(stateRef.current, next);
    stateRef.current = next;
    if (changed) setVisible(next);
  }, []);

  // The clock. One rAF loop feeds ticks; the machine decides what they mean.
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      send({ type: 'tick', now: performance.now() });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [send]);

  // System idle time, for the sleep timeout.
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const millis = await idleMillis();
        if (!cancelled) send({ type: 'systemIdle', millis });
      } catch {
        // Not running under Tauri, or the command failed; sleeping just
        // never triggers, which is a safe degradation.
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), IDLE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [send]);

  // Cursor, landing and visibility events from Rust.
  useEffect(() => {
    const unlisten: Array<() => void> = [];
    let dead = false;
    const track = (p: Promise<() => void>) => {
      void p.then((fn) => (dead ? fn() : unlisten.push(fn))).catch(() => {});
    };

    track(
      onCursor((event) => {
        const near =
          event.inside ||
          (Math.abs(event.x) < WAKE_RADIUS && Math.abs(event.y) < WAKE_RADIUS);
        send({ type: 'pointer', over: event.over, near, dx: event.x });
      }),
    );
    track(onLanded(() => send({ type: 'landed' })));
    track(onVisibility((shown) => send({ type: shown ? 'show' : 'hide' })));

    return () => {
      dead = true;
      for (const fn of unlisten) fn();
    };
  }, [send]);

  return { state: visible, send };
}
