/**
 * Conversation state for the chat panel.
 *
 * Owns the message list, the in-flight stream and persistence. The API key and
 * the HTTP call live in Rust; this hook only ever sees text and content blocks.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  cancelMessage,
  onChatEvents,
  sendMessage,
  type ChatError,
  type Feeling,
  type ProviderSelection,
} from '../lib/chat.ts';
import {
  append,
  clear as clearHistory,
  contextWindow,
  loadRecent,
  toApiMessages,
  type Source,
  type StoredMessage,
} from '../lib/history.ts';

export type ChatStatus = 'idle' | 'thinking' | 'streaming';

export interface Streaming {
  text: string;
  sources: Source[];
  /** The search query Bozo is running right now, if any. */
  searching: string | null;
}

export interface UseChat {
  messages: StoredMessage[];
  streaming: Streaming | null;
  status: ChatStatus;
  error: ChatError | null;
  loaded: boolean;
  send: (text: string, webSearch?: boolean) => void;
  retry: () => void;
  stop: () => void;
  clear: () => void;
  dismissError: () => void;
}

/** The rendered text of an assistant turn, taken from its content blocks. */
function textFromBlocks(blocks: unknown[]): string {
  return blocks
    .filter(
      (block): block is { type: string; text: string } =>
        typeof block === 'object' &&
        block !== null &&
        (block as { type?: unknown }).type === 'text' &&
        typeof (block as { text?: unknown }).text === 'string',
    )
    .map((block) => block.text)
    .join('')
    .trim();
}

const EMPTY_STREAM: Streaming = { text: '', sources: [], searching: null };

export function useChat(model: string | null, provider: ProviderSelection): UseChat {
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [streaming, setStreaming] = useState<Streaming | null>(null);
  const [status, setStatus] = useState<ChatStatus>('idle');
  const [error, setError] = useState<ChatError | null>(null);
  const [loaded, setLoaded] = useState(false);

  // The feeling arrives near the end of the stream, after the reply text, so
  // it is held here until `done` assembles the stored message.
  const feelingRef = useRef<Feeling | null>(null);
  const sourcesRef = useRef<Source[]>([]);
  const textRef = useRef('');
  const messagesRef = useRef<StoredMessage[]>([]);
  messagesRef.current = messages;

  useEffect(() => {
    void (async () => {
      try {
        const stored = await loadRecent();
        setMessages(stored);
      } catch {
        // No database (outside Tauri): start empty rather than fail.
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  const resetStream = useCallback(() => {
    feelingRef.current = null;
    sourcesRef.current = [];
    textRef.current = '';
    setStreaming(null);
    setStatus('idle');
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let dead = false;

    void onChatEvents({
      onStart: () => {
        feelingRef.current = null;
        sourcesRef.current = [];
        textRef.current = '';
        setError(null);
        setStatus('thinking');
        setStreaming({ ...EMPTY_STREAM });
      },
      onDelta: (text) => {
        textRef.current += text;
        setStatus('streaming');
        setStreaming({
          text: textRef.current,
          sources: sourcesRef.current,
          searching: null,
        });
      },
      onSearch: (query) => {
        setStreaming((current) => ({
          ...(current ?? EMPTY_STREAM),
          searching: query ?? '',
        }));
      },
      onSources: (sources) => {
        // The same result can come back from more than one search.
        const seen = new Set(sourcesRef.current.map((s) => s.url));
        for (const source of sources) {
          if (!seen.has(source.url)) {
            seen.add(source.url);
            sourcesRef.current.push(source);
          }
        }
        setStreaming((current) => ({
          ...(current ?? EMPTY_STREAM),
          sources: [...sourcesRef.current],
          searching: null,
        }));
      },
      onFeeling: (feeling) => {
        feelingRef.current = feeling;
      },
      onDone: (done) => {
        const text = textFromBlocks(done.blocks) || textRef.current.trim();
        const message: StoredMessage = {
          role: 'assistant',
          text,
          blocks: done.blocks,
          sources: sourcesRef.current.length > 0 ? [...sourcesRef.current] : null,
          emotion: feelingRef.current?.emotion ?? null,
          action: feelingRef.current?.action ?? null,
          toolUseId: done.toolUseId,
          createdAt: Date.now(),
        };
        setMessages((current) => [...current, message]);
        void append(message).catch(() => {});
        resetStream();
      },
      onError: (chatError) => {
        // A cancellation is the user's own doing, not something to apologise for.
        if (chatError.kind !== 'cancelled') setError(chatError);
        resetStream();
      },
    })
      .then((fn) => (dead ? fn() : (unlisten = fn)))
      .catch(() => {});

    return () => {
      dead = true;
      unlisten?.();
    };
  }, [resetStream]);

  // Whether the turn in flight asked for web search, so a retry asks the same.
  const webSearchRef = useRef(false);

  const dispatch = useCallback(
    (history: StoredMessage[], webSearch: boolean) => {
      webSearchRef.current = webSearch;
      setError(null);
      setStatus('thinking');
      setStreaming({ ...EMPTY_STREAM });
      void sendMessage(toApiMessages(contextWindow(history)), model, provider, webSearch).catch(() => {
        setError({
          kind: 'api_error',
          message: "Something went wrong on my end. Beep.",
          retryable: true,
        });
        resetStream();
      });
    },
    [model, provider, resetStream],
  );

  const send = useCallback(
    (text: string, webSearch = false) => {
      const trimmed = text.trim();
      if (trimmed.length === 0 || status !== 'idle') return;

      const userMessage: StoredMessage = {
        role: 'user',
        text: trimmed,
        blocks: null,
        sources: null,
        emotion: null,
        action: null,
        toolUseId: null,
        createdAt: Date.now(),
      };

      const next = [...messagesRef.current, userMessage];
      setMessages(next);
      void append(userMessage).catch(() => {});
      dispatch(next, webSearch);
    },
    [status, dispatch],
  );

  /** Ask again after a failed turn, without repeating the user's message. */
  const retry = useCallback(() => {
    const history = messagesRef.current;
    if (status !== 'idle' || history.at(-1)?.role !== 'user') return;
    dispatch(history, webSearchRef.current);
  }, [status, dispatch]);

  const stop = useCallback(() => {
    // The local search and stream share one cancellation flag. Wait for the
    // native acknowledgement before a new send can reset it.
    void cancelMessage().catch(resetStream);
    if (provider.kind === 'anthropic') resetStream();
  }, [provider.kind, resetStream]);

  const clear = useCallback(() => {
    setMessages([]);
    void clearHistory().catch(() => {});
  }, []);

  const dismissError = useCallback(() => setError(null), []);

  return { messages, streaming, status, error, loaded, send, retry, stop, clear, dismissError };
}
