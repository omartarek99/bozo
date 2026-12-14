/**
 * User settings, persisted to settings.json via tauri-plugin-store.
 *
 * Secrets never live here — the Anthropic API key goes to Windows Credential
 * Manager from the Rust side (§2, §5.8) and is never written to this file.
 */

import { create } from 'zustand';
import { emit, listen } from '@tauri-apps/api/event';
import { load, type Store } from '@tauri-apps/plugin-store';

import type { ActivityLevel } from '../fsm/types.ts';
import { DEFAULT_PITCH, DEFAULT_RATE, clampPitch, clampRate } from '../voice/speech.ts';

/** Ollama's OpenAI-compatible endpoint: the zero-setup free default. */
export const DEFAULT_ENDPOINT = 'http://localhost:11434/v1';

export const STORE_FILE = 'settings.json';

/** Bumped when the shape changes, so migrations have something to switch on. */
export const SETTINGS_VERSION = 1;

export interface Settings {
  version: number;
  /** Integer sprite scale (§4: 2x / 3x / 4x). */
  scale: 2 | 3 | 4;
  activity: ActivityLevel;
  sleepAfterMs: number;
  reduceMotion: boolean;
  musicEnabled: boolean;
  /** 0 = dance to almost anything, 1 = only obvious beats (§5.7). */
  musicSensitivity: number;
  voiceEnabled: boolean;
  /** Installed Windows voice to speak with. Null means pick a sensible one. */
  voiceName: string | null;
  voicePitch: number;
  voiceRate: number;
  alwaysOnTop: boolean;
  hotkey: string;
  /** Anthropic model id. Null means Bozo's default (§2). */
  model: string | null;
  /** Which brain Bozo thinks with. */
  provider: 'bundled' | 'anthropic' | 'openai-compatible';
  /** Base URL of the OpenAI-compatible endpoint, for the free path. */
  endpointBaseUrl: string;
  /** Model name at that endpoint. */
  endpointModel: string | null;
  /** Last window position, in physical pixels. */
  position: { x: number; y: number } | null;
  /** ISO date of the last greeting, so Bozo waves once a day (§5.2). */
  lastGreetedOn: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
  version: SETTINGS_VERSION,
  scale: 3,
  activity: 'normal',
  sleepAfterMs: 5 * 60 * 1000,
  reduceMotion: false,
  musicEnabled: true,
  musicSensitivity: 0.5,
  // §5.5: voice is off by default.
  voiceEnabled: false,
  voiceName: null,
  voicePitch: DEFAULT_PITCH,
  voiceRate: DEFAULT_RATE,
  alwaysOnTop: true,
  hotkey: 'Ctrl+Shift+B',
  model: null,
  provider: 'bundled',
  endpointBaseUrl: DEFAULT_ENDPOINT,
  endpointModel: null,
  position: null,
  lastGreetedOn: null,
};

/**
 * Bring a stored blob up to the current shape.
 *
 * Unknown or missing fields fall back to defaults rather than throwing, so a
 * settings file from an older build can never stop Bozo from starting.
 */
export function migrate(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const input = raw as Partial<Settings>;

  const scale = input.scale;
  const activity = input.activity;

  return {
    version: SETTINGS_VERSION,
    scale: scale === 2 || scale === 3 || scale === 4 ? scale : DEFAULT_SETTINGS.scale,
    activity:
      activity === 'calm' || activity === 'normal' || activity === 'hyper'
        ? activity
        : DEFAULT_SETTINGS.activity,
    sleepAfterMs:
      typeof input.sleepAfterMs === 'number' && input.sleepAfterMs > 0
        ? input.sleepAfterMs
        : DEFAULT_SETTINGS.sleepAfterMs,
    reduceMotion: input.reduceMotion ?? DEFAULT_SETTINGS.reduceMotion,
    musicEnabled: input.musicEnabled ?? DEFAULT_SETTINGS.musicEnabled,
    musicSensitivity:
      typeof input.musicSensitivity === 'number' && Number.isFinite(input.musicSensitivity)
        ? Math.min(1, Math.max(0, input.musicSensitivity))
        : DEFAULT_SETTINGS.musicSensitivity,
    voiceEnabled: input.voiceEnabled ?? DEFAULT_SETTINGS.voiceEnabled,
    voiceName:
      typeof input.voiceName === 'string' && input.voiceName.length > 0
        ? input.voiceName
        : null,
    voicePitch: clampPitch(input.voicePitch ?? DEFAULT_PITCH),
    voiceRate: clampRate(input.voiceRate ?? DEFAULT_RATE),
    alwaysOnTop: input.alwaysOnTop ?? DEFAULT_SETTINGS.alwaysOnTop,
    hotkey:
      typeof input.hotkey === 'string' && input.hotkey.length > 0
        ? input.hotkey
        : DEFAULT_SETTINGS.hotkey,
    model: typeof input.model === 'string' && input.model.length > 0 ? input.model : null,
    provider: input.provider === 'openai-compatible' || input.provider === 'anthropic'
      ? input.provider : 'bundled',
    endpointBaseUrl:
      typeof input.endpointBaseUrl === 'string' && input.endpointBaseUrl.length > 0
        ? input.endpointBaseUrl
        : DEFAULT_ENDPOINT,
    endpointModel:
      typeof input.endpointModel === 'string' && input.endpointModel.length > 0
        ? input.endpointModel
        : null,
    position:
      input.position &&
      typeof input.position.x === 'number' &&
      typeof input.position.y === 'number'
        ? { x: input.position.x, y: input.position.y }
        : null,
    lastGreetedOn:
      typeof input.lastGreetedOn === 'string' ? input.lastGreetedOn : null,
  };
}

let subscribed = false;

interface SettingsStore {
  settings: Settings;
  loaded: boolean;
  init: () => Promise<void>;
  update: (patch: Partial<Settings>) => Promise<void>;
}

let backing: Store | null = null;

/**
 * Settings are shared, but each window has its own store instance backed by
 * the same file. Without a broadcast, toggling the speaker in the chat panel
 * would never reach the pet window that actually does the speaking.
 */
const SETTINGS_EVENT = 'bozo://settings';

async function currentWindowLabel(): Promise<string> {
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return getCurrentWindow().label;
  } catch {
    return 'standalone';
  }
}

async function openStore(): Promise<Store | null> {
  if (backing) return backing;
  try {
    backing = await load(STORE_FILE, { autoSave: true });
    return backing;
  } catch {
    // Running outside Tauri (tests, plain browser): stay in memory.
    return null;
  }
}

export const useSettings = create<SettingsStore>((set, get) => ({
  settings: { ...DEFAULT_SETTINGS },
  loaded: false,

  async init() {
    const store = await openStore();
    let next = { ...DEFAULT_SETTINGS };
    if (store) {
      try {
        next = migrate(await store.get('settings'));
      } catch {
        next = { ...DEFAULT_SETTINGS };
      }
    }
    set({ settings: next, loaded: true });

    if (!subscribed) {
      subscribed = true;
      const label = await currentWindowLabel();
      try {
        await listen<{ from: string; settings: unknown }>(SETTINGS_EVENT, (event) => {
          // Our own broadcast comes back to us; applying it would be harmless
          // but pointless, and it would fight an in-flight edit.
          if (event.payload.from === label) return;
          set({ settings: migrate(event.payload.settings) });
        });
      } catch {
        // Not under Tauri: a single window, nothing to sync with.
      }
    }
  },

  async update(patch) {
    const next = { ...get().settings, ...patch };
    set({ settings: next });

    const store = await openStore();
    if (store) {
      try {
        await store.set('settings', next);
      } catch {
        // Persisting failed; the in-memory value still applies this session.
      }
    }

    try {
      await emit(SETTINGS_EVENT, { from: await currentWindowLabel(), settings: next });
    } catch {
      // No event bus outside Tauri.
    }
  },
}));
