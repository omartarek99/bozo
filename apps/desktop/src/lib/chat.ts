/**
 * Typed wrappers over the Rust chat commands and the streaming event feed.
 *
 * The API key lives only in Rust. Nothing here can read it; the most the
 * webview can learn is whether one exists and its last four characters.
 */

import { listen, type UnlistenFn } from '@tauri-apps/api/event';

import { safeInvoke } from './bridge.ts';

import type { ApiMessage, Source } from './history.ts';

export interface ChatError {
  kind:
    | 'no_key'
    | 'bad_key'
    | 'offline'
    | 'rate_limited'
    | 'server_error'
    | 'cancelled'
    | 'no_endpoint'
    | 'search_unavailable'
    | 'api_error';
  message: string;
  retryable: boolean;
}

export interface Feeling {
  emotion: string;
  action: string;
}

export interface ChatDone {
  blocks: unknown[];
  stopReason: string | null;
  toolUseId: string | null;
}

export interface ModelOption {
  id: string;
  label: string;
}

/* -------------------------------------------------------------- commands */

/** Which brain Bozo thinks with for this request. */
export interface ProviderSelection {
  kind: 'bundled' | 'anthropic' | 'openai-compatible';
  /** Base URL of the OpenAI-compatible endpoint; ignored for Anthropic. */
  baseUrl: string | null;
  /** Model at that endpoint; ignored for Anthropic. */
  model: string | null;
}

/** Which key slot a command refers to. */
export type KeySlot = 'anthropic' | 'open-ai-compatible';

/**
 * The message to show for a rejected command.
 *
 * A rejection can be a `ChatError` from Bozo, written in his voice, or a raw
 * JavaScript error from the IPC layer. Both have a `.message`, so the only way
 * to tell them apart is the `kind` tag — without this check the user gets
 * shown something like "Cannot read properties of undefined".
 */
export function chatErrorMessage(raw: unknown, fallback: string): string {
  if (
    raw !== null &&
    typeof raw === 'object' &&
    'kind' in raw &&
    typeof (raw as ChatError).message === 'string'
  ) {
    return (raw as ChatError).message;
  }
  return fallback;
}

// The system prompt needs today's date (§5.4), and only the frontend knows
// the user's local date.
const today = (): string => new Date().toISOString().slice(0, 10);

export const sendMessage = (
  messages: ApiMessage[],
  model: string | null,
  provider: ProviderSelection,
  webSearch = false,
): Promise<void> =>
  safeInvoke('send_message', {
    messages,
    model,
    provider: { ...provider, webSearch },
    today: today(),
  });

/** Load a local model before the first message. Does nothing for hosted endpoints. */
export const warmLocalModel = (baseUrl: string | null, model: string): Promise<void> =>
  safeInvoke('warm_local_model', { baseUrl, model, today: today() });

export const cancelMessage = (): Promise<void> => safeInvoke('cancel_message');

export const hasApiKey = (slot?: KeySlot): Promise<boolean> =>
  safeInvoke('has_api_key', { slot: slot ?? null });
export const apiKeyHint = (slot?: KeySlot): Promise<string | null> =>
  safeInvoke('api_key_hint', { slot: slot ?? null });
export const saveApiKey = (key: string, slot?: KeySlot): Promise<void> =>
  safeInvoke('save_api_key', { key, slot: slot ?? null });
export const clearApiKey = (slot?: KeySlot): Promise<void> =>
  safeInvoke('clear_api_key', { slot: slot ?? null });
export const availableModels = (): Promise<ModelOption[]> => safeInvoke('available_models');

/** Ask local Ollama to pull the fixed, free starter model. */
export const installLocalModel = (): Promise<string> => safeInvoke('install_local_model');

/** Ask an endpoint what models it offers. Rejects with a ChatError. */
export const listEndpointModels = (baseUrl: string | null): Promise<string[]> =>
  safeInvoke('list_endpoint_models', { baseUrl });

/** Validates a key with a one-token call. Rejects with a ChatError. */
export const testApiKey = (key: string | null): Promise<boolean> =>
  safeInvoke('test_api_key', { key });

export const openChat = (): Promise<void> => safeInvoke('open_chat');
export const closeChat = (): Promise<void> => safeInvoke('close_chat');
export const isChatOpen = (): Promise<boolean> => safeInvoke('is_chat_open');

/* ---------------------------------------------------------------- events */

export interface ChatHandlers {
  onStart?: () => void;
  onDelta?: (text: string) => void;
  onSearch?: (query: string | null) => void;
  onSearchError?: (code: string) => void;
  onSources?: (sources: Source[]) => void;
  onFeeling?: (feeling: Feeling) => void;
  onDone?: (done: ChatDone) => void;
  onError?: (error: ChatError) => void;
}

/**
 * Subscribe to the stream. Rust broadcasts to every window, so both the chat
 * panel and the pet window listen to the same feed — the pet needs no separate
 * plumbing to know when to think, talk or look sad.
 */
export async function onChatEvents(handlers: ChatHandlers): Promise<UnlistenFn> {
  const subs: UnlistenFn[] = [];
  const add = async <T>(name: string, handler: ((payload: T) => void) | undefined) => {
    if (!handler) return;
    subs.push(await listen<T>(name, (event) => handler(event.payload)));
  };

  await add<null>('bozo://chat/start', handlers.onStart ? () => handlers.onStart?.() : undefined);
  await add<string>('bozo://chat/delta', handlers.onDelta);
  await add<string | null>('bozo://chat/search', handlers.onSearch);
  await add<string>('bozo://chat/search-error', handlers.onSearchError);
  await add<Source[]>('bozo://chat/sources', handlers.onSources);
  await add<Feeling>('bozo://chat/feeling', handlers.onFeeling);
  await add<ChatDone>('bozo://chat/done', handlers.onDone);
  await add<ChatError>('bozo://chat/error', handlers.onError);

  return () => {
    for (const unsub of subs) unsub();
  };
}

/* ----------------------------------------------------------------- voice */

/**
 * Speech lives in the pet window (it is always open, and the word boundaries
 * that drive the talk animation arrive where the sprite is), so the chat panel
 * reaches it over the event bus.
 */
export const VOICE_STATE_EVENT = 'bozo://voice/state';
export const VOICE_STOP_EVENT = 'bozo://voice/stop';

export const requestVoiceStop = async (): Promise<void> => {
  const { emit } = await import('@tauri-apps/api/event');
  await emit(VOICE_STOP_EVENT);
};

export const publishVoiceState = async (speaking: boolean): Promise<void> => {
  const { emit } = await import('@tauri-apps/api/event');
  await emit(VOICE_STATE_EVENT, speaking);
};

export const onVoiceState = async (
  handler: (speaking: boolean) => void,
): Promise<UnlistenFn> => listen<boolean>(VOICE_STATE_EVENT, (e) => handler(e.payload));

export const onVoiceStop = async (handler: () => void): Promise<UnlistenFn> =>
  listen(VOICE_STOP_EVENT, () => handler());

export const openSettings = (): Promise<void> => safeInvoke('open_settings');
export const closeSettings = (): Promise<void> => safeInvoke('close_settings');

/* ------------------------------------------------------------ quick menu */

export const openMenu = (): Promise<void> => safeInvoke('open_menu');
export const closeMenu = (): Promise<void> => safeInvoke('close_menu');

/**
 * Ask from the quick menu: open the chat panel and hand it the question.
 *
 * The answer belongs in the panel rather than a speech bubble — it can show
 * sources and be scrolled back through.
 *
 * The question is parked in Rust rather than broadcast, because on the very
 * first open the panel is still mounting and would miss an event. It collects
 * the question when it is ready instead.
 */
export async function askInChat(text: string): Promise<void> {
  await safeInvoke('set_pending_ask', { text });
  await openChat();
}

/** Collect a question left by the quick menu. Clears it. */
export const takePendingAsk = (): Promise<string | null> => safeInvoke('take_pending_ask');
