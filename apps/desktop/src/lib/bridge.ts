/**
 * Typed wrappers over Bozo's Rust commands and events.
 *
 * Everything the webview is not allowed to do itself — move the window, read
 * the work area, toggle click-through, and later anything touching the API key
 * — goes through here.
 */

import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

/** True when running inside Tauri rather than a plain browser tab. */
export const inTauri = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/**
 * `invoke` throws *synchronously* when the Tauri internals are absent, which
 * takes down the calling render rather than rejecting a promise. Every call
 * goes through here so a browser tab, a test, or a window that has not
 * finished bootstrapping degrades instead of crashing.
 */
export function safeInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return invoke<T>(command, args);
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

export interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CursorEvent {
  /** Cursor position relative to the window, in CSS pixels. */
  x: number;
  y: number;
  /** On Bozo's opaque pixels. */
  over: boolean;
  /** Anywhere inside the window rectangle. */
  inside: boolean;
}

/** Upload the silhouette of the frame now on screen, for click-through. */
export function setHitMask(
  bits: Uint8Array,
  width: number,
  height: number,
  scale: number,
  originX: number,
  originY: number,
): Promise<void> {
  return safeInvoke('set_hit_mask', {
    // Tauri serialises a Uint8Array to a JSON number array; Rust wants Vec<u8>.
    bits: Array.from(bits),
    width,
    height,
    scale,
    originX,
    originY,
  });
}

export const setDragLock = (locked: boolean): Promise<void> =>
  safeInvoke('set_drag_lock', { locked });

export const movePetBy = (dx: number, dy: number): Promise<void> =>
  safeInvoke('move_pet_by', { dx, dy });

export const petPosition = (): Promise<[number, number]> => safeInvoke('pet_position');

export const placeOnTaskbar = (margin?: number): Promise<void> =>
  safeInvoke('place_on_taskbar', { margin: margin ?? null });

export const restorePosition = (x: number, y: number): Promise<boolean> =>
  safeInvoke('restore_position', { x, y });

export const workArea = (): Promise<WorkArea> => safeInvoke('work_area');

export const idleMillis = (): Promise<number> => safeInvoke('idle_millis');

export const dropPet = (): Promise<void> => safeInvoke('drop_pet');

export const setPetVisible = (visible: boolean): Promise<void> =>
  safeInvoke('set_pet_visible', { visible });

/* --------------------------------------------------------------- events */

export const onCursor = (handler: (event: CursorEvent) => void): Promise<UnlistenFn> =>
  listen<CursorEvent>('bozo://cursor', (e) => handler(e.payload));

export const onLanded = (handler: () => void): Promise<UnlistenFn> =>
  listen('bozo://landed', () => handler());

export const onTrayMenu = (handler: (id: string) => void): Promise<UnlistenFn> =>
  listen<string>('bozo://menu', (e) => handler(e.payload));

export const onVisibility = (handler: (visible: boolean) => void): Promise<UnlistenFn> =>
  listen<boolean>('bozo://visibility', (e) => handler(e.payload));

