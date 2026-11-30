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

export const sendMessage = (
  messages: ApiMessage[],
  model: string | null,
): Promise<void> =>
  safeInvoke('send_message', {
    messages,
    model,
    // The system prompt needs today's date (§5.4), and only the frontend
    // knows the user's local date.
    today: new Date().toISOString().slice(0, 10),
  });

export const cancelMessage = (): Promise<void> => safeInvoke('cancel_message');

export const hasApiKey = (): Promise<boolean> => safeInvoke('has_api_key');
export const apiKeyHint = (): Promise<string | null> => safeInvoke('api_key_hint');
export const saveApiKey = (key: string): Promise<void> => safeInvoke('save_api_key', { key });
export const clearApiKey = (): Promise<void> => safeInvoke('clear_api_key');
export const availableModels = (): Promise<ModelOption[]> => safeInvoke('available_models');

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
