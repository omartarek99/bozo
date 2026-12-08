/**
 * Bozo on screen: the sprite canvas, dragging, and the hit area that
 * makes the transparent window click through outside his sprite.
 */

import { useCallback, useEffect, useRef } from 'react';
import { BozoPlayer, loadBozo } from '@bozo/sprites';

import { dropPet, inTauri, movePetBy, setDragLock, setPetBounds } from '../lib/bridge.ts';
import type { BozoEvent, BozoState } from '../fsm/types.ts';

/** Pointer travel before a press counts as a drag rather than a click. */
const DRAG_THRESHOLD_PX = 3;

interface Props {
  state: BozoState;
  send: (event: BozoEvent) => void;
  scale: number;
  reduceMotion: boolean;
  onOpenChat: () => void;
  /** Right-click opens the quick menu. */
  onOpenMenu?: () => void;
  /**
   * Increments once per spoken word. Each change steps the talk animation on
   * a frame, so Bozo's mouth tracks the speech instead of looping on a timer
   * that has nothing to do with it (§5.5).
   */
  boundaryTick?: number;
  /**
   * Detected tempo while dancing. The dance frames are authored at 120 BPM,
   * so this scales playback to match the track (§5.6).
   */
  bpm?: number | null;
}

interface DragSession {
  lastX: number;
  lastY: number;
  moved: boolean;
}

export function PetStage({
  state,
  send,
  scale,
  reduceMotion,
  onOpenChat,
  onOpenMenu,
  boundaryTick = 0,
  bpm = null,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<BozoPlayer | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const movePending = useRef(false);

  /* ---------------------------------------------------------- the player */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let player: BozoPlayer | null = null;

    void loadBozo({
      canvas,
      basePath: 'sprites',
      scale,
      animation: 'idle',
      face: 'neutral',
      reduceMotion,
      withHitTest: false,
    })
      .then((p) => {
        if (disposed) {
          p.stop();
          return;
        }
        player = p;
        playerRef.current = p;
      })
      .catch((error: unknown) => {
        console.error('Bozo could not load his sprites', error);
      });

    return () => {
      disposed = true;
      player?.stop();
      playerRef.current = null;
    };
    // Scale and reduce-motion are applied through setters below, not by
    // reloading the atlas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    playerRef.current?.setScale(scale);
  }, [scale]);

  useEffect(() => {
    playerRef.current?.setReduceMotion(reduceMotion);
  }, [reduceMotion]);

  /* ------------------------------------------ machine state -> animation */

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    player.setAnimation(state.animation, {
      restart: true,
      onComplete: () => send({ type: 'animationDone' }),
    });
  }, [state.animation, send]);

  useEffect(() => {
    playerRef.current?.setFace(state.face, { restart: true });
  }, [state.face]);

  // Word boundaries, and detected beats, drive the frame directly.
  useEffect(() => {
    if (boundaryTick === 0) return;
    playerRef.current?.stepFrame();
  }, [boundaryTick]);

  // The dance is authored at 120 BPM; match whatever is actually playing.
  useEffect(() => {
    playerRef.current?.setSpeed(bpm ? bpm / 120 : 1);
  }, [bpm]);

  /* ------------------------------------------------ clickable sprite area */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !inTauri()) return;
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let revision = 0;
    const publish = () => {
      clearTimeout(retry);
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height || !window.innerWidth || !window.innerHeight) return;
      const current = ++revision;
      // Fractions of the webview keep OS scaling and browser zoom independent.
      void setPetBounds({
        left: rect.left / window.innerWidth,
        top: rect.top / window.innerHeight,
        right: rect.right / window.innerWidth,
        bottom: rect.bottom / window.innerHeight,
      }).catch(() => {
        if (!disposed && current === revision) retry = setTimeout(publish, 250);
      });
    };
    const observer = new ResizeObserver(publish);
    observer.observe(canvas);
    window.addEventListener('resize', publish);
    publish();
    return () => {
      disposed = true;
      clearTimeout(retry);
      observer.disconnect();
      window.removeEventListener('resize', publish);
    };
  }, []);

  /* ----------------------------------------------------------- pointer */

  const onPointerDown = useCallback((event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { lastX: event.screenX, lastY: event.screenY, moved: false };
    void setDragLock(true);
  }, []);

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      if (!drag) return;

      const dx = event.screenX - drag.lastX;
      const dy = event.screenY - drag.lastY;

      if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      if (!drag.moved) {
        drag.moved = true;
        send({ type: 'dragStart' });
      }

      drag.lastX = event.screenX;
      drag.lastY = event.screenY;

      // screenX/Y are CSS pixels; the window lives in physical ones.
      const dpr = window.devicePixelRatio || 1;
      if (movePending.current) return;
      movePending.current = true;
      void movePetBy(Math.round(dx * dpr), Math.round(dy * dpr)).finally(() => {
        movePending.current = false;
      });
    },
    [send],
  );

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      void setDragLock(false);

      if (drag?.moved) {
        // Released in mid-air: fall back down, then play fall_land.
        send({ type: 'dragEnd' });
        void dropPet();
      }
    },
    [send],
  );

  const onClick = useCallback(() => {
    if (dragRef.current?.moved) return;
    send({ type: 'click' });
  }, [send]);

  const onContextMenu = useCallback((event: React.MouseEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    onOpenMenu?.();
  }, [onOpenMenu]);

  const onDoubleClick = useCallback(() => {
    send({ type: 'doubleClick' });
    onOpenChat();
  }, [send, onOpenChat]);

  return (
    <canvas
      ref={canvasRef}
      className="bozo-canvas"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      aria-label={`Bozo, ${state.name}`}
      role="img"
    />
  );
}
