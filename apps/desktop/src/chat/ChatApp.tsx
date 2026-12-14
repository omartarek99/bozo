/**
 * The chat panel.
 *
 * Framed as Bozo's own screen: the same dark inset, teal bezel and scanlines
 * as the face on his sprite. His words come back in the yellow his eyes are
 * made of, the user's in teal.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  closeChat,
  hasApiKey,
  onVoiceState,
  openSettings,
  requestVoiceStop,
  takePendingAsk,
  warmLocalModel,
  type ProviderSelection,
} from '../lib/chat.ts';
import { openExternal } from '../lib/links.ts';
import { cleanUntrusted, displayHost } from '../lib/untrusted.ts';
import type { Source } from '../lib/history.ts';
import { useSettings } from '../stores/settings.ts';
import { Onboarding } from './Onboarding.tsx';
import { useChat } from './useChat.ts';


function SourceChips({ sources }: { sources: Source[] }) {
  if (sources.length === 0) return null;
  return (
    <ul className="chips">
      {sources.map((source, index) => (
        <li key={source.url}>
          <button
            type="button"
            className="chip"
            title={`${cleanUntrusted(source.title, { limit: 90 })} — ${source.url}`}
            onClick={() => void openExternal(source.url)}
          >
            [{index + 1}] {displayHost(source.url) || 'source'}
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function ChatApp() {
  const { settings, loaded: settingsLoaded, init, update } = useSettings();
  const [ready, setReady] = useState<boolean | null>(null);
  const [draft, setDraft] = useState('');
  const [speaking, setSpeaking] = useState(false);

  const provider: ProviderSelection = useMemo(
    () => ({
      kind: settings.provider,
      baseUrl: settings.endpointBaseUrl,
      model: settings.endpointModel,
    }),
    [settings.provider, settings.endpointBaseUrl, settings.endpointModel],
  );

  const { messages, streaming, status, error, loaded, send, stop, clear, dismissError } =
    useChat(settings.model ?? null, provider);

  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    void init();
  }, [init]);

  // What "ready" means depends on the route: Claude needs a key, a local
  // model needs only a model name.
  useEffect(() => {
    if (!settingsLoaded) return;
    if (settings.provider === 'bundled') {
      setReady(true);
      return;
    }
    if (settings.provider === 'openai-compatible') {
      setReady(Boolean(settings.endpointModel));
      return;
    }
    void hasApiKey()
      .then(setReady)
      .catch(() => setReady(false));
  }, [settingsLoaded, settings.provider, settings.endpointModel]);

  // A local model that Ollama has unloaded takes 15 seconds or more to load again.
  // Start loading it when the panel opens or comes back, while the user types.
  useEffect(() => {
    const model = settings.endpointModel;
    if (!ready || settings.provider !== 'openai-compatible' || !model) return;
    const baseUrl = settings.endpointBaseUrl;
    let last = 0;
    const warm = () => {
      if (Date.now() - last < 60_000) return;
      last = Date.now();
      void warmLocalModel(baseUrl, model).catch(() => {});
    };
    warm();
    window.addEventListener('focus', warm);
    return () => window.removeEventListener('focus', warm);
  }, [ready, settings.provider, settings.endpointBaseUrl, settings.endpointModel]);

  // Esc closes the panel (§5.3).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        void closeChat().catch(() => {});
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keep the newest message in view as it streams.
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, streaming]);

  useEffect(() => {
    if (ready) inputRef.current?.focus();
  }, [ready]);

  // The chat remains mounted while hidden. Check for a question on reopening.
  useEffect(() => {
    if (!ready || !loaded || status !== 'idle') return;
    const takeQuestion = () => {
      void takePendingAsk()
        .then((text) => {
          if (text && text.trim().length > 0) send(text);
        })
        .catch(() => {});
    };
    takeQuestion();
    window.addEventListener('focus', takeQuestion);
    return () => window.removeEventListener('focus', takeQuestion);
  }, [ready, loaded, status, send]);

  useEffect(() => {
    let focused = document.hasFocus();
    const onFocus = () => { focused = true; };
    const onBlur = () => {
      if (focused) {
        focused = false;
        void closeChat().catch(() => {});
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Speech happens in the pet window; this is how the panel learns about it.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let dead = false;
    void onVoiceState(setSpeaking)
      .then((fn) => (dead ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      dead = true;
      unlisten?.();
    };
  }, []);

  const submit = useCallback((webSearch = false) => {
    if (!loaded || status !== 'idle' || draft.trim().length === 0) return;
    send(draft, webSearch);
    setDraft('');
    inputRef.current?.focus();
  }, [draft, loaded, send, status]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Enter sends; Shift+Enter makes a new line.
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        submit();
      }
    },
    [submit],
  );

  if (ready === null || !settingsLoaded) {
    return <main className="panel panel--loading">Waking up…</main>;
  }

  if (!ready) {
    return (
      <main className="panel">
        <Onboarding onDone={() => setReady(true)} />
      </main>
    );
  }

  const busy = status !== 'idle';
  const canSearch = provider.kind !== 'anthropic';
  const canSend = loaded && !busy && draft.trim().length > 0;

  return (
    <main className="panel">
      <header className="panel__bar">
        <h1 className="panel__title">Bozo</h1>
        <div className="panel__actions">
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => void update({ voiceEnabled: !settings.voiceEnabled })}
            aria-pressed={settings.voiceEnabled}
          >
            {settings.voiceEnabled ? 'Voice on' : 'Voice off'}
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => void openSettings().catch(() => {})}
          >
            Settings
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={clear}
            disabled={messages.length === 0}
          >
            Clear history
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => void closeChat().catch(() => {})}
            aria-label="Close chat"
          >
            Close
          </button>
        </div>
      </header>

      <div className="panel__log" ref={logRef} role="log" aria-live="polite" aria-label="Conversation">
        {loaded && messages.length === 0 && !streaming && (
          <p className="empty">
            {canSearch
              ? 'Send a message to chat, or choose Web search for an answer with sources.'
              : 'Ask me anything. I can search the web if I need to.'}
          </p>
        )}

        {messages.map((message, index) => (
          <article
            key={message.id ?? `${message.createdAt}-${index}`}
            className={`msg msg--${message.role}`}
          >
            <p className="msg__text">{message.text}</p>
            {message.sources && <SourceChips sources={message.sources} />}
          </article>
        ))}

        {streaming && (
          <article className="msg msg--assistant">
            {streaming.searching !== null && (
              <p className="msg__status">
                {streaming.searching ? `Searching: ${streaming.searching}` : 'Searching the web…'}
              </p>
            )}
            {streaming.text.length > 0 ? (
              <p className="msg__text">
                {streaming.text}
                <span className="caret" aria-hidden="true" />
              </p>
            ) : (
              streaming.searching === null && <p className="msg__status">Thinking…</p>
            )}
            <SourceChips sources={streaming.sources} />
          </article>
        )}

        {error && (
          <div className="alert" role="alert">
            <p>{error.message}</p>
            <button type="button" className="btn btn--quiet" onClick={dismissError}>
              Dismiss
            </button>
          </div>
        )}
      </div>

      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label className="sr-only" htmlFor="chat-input">
          Message Bozo
        </label>
        {canSearch && (
          <span className="composer__privacy">Web search shares this question with Purili.</span>
        )}
        <textarea
          id="chat-input"
          ref={inputRef}
          className="composer__input"
          value={draft}
          rows={2}
          placeholder="Say something…"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {canSearch && !busy && (
          <button
            type="button"
            className="btn btn--quiet composer__search"
            onClick={() => submit(true)}
            title="Send only this question to Purili for web results"
            disabled={!canSend}
          >
            Web search
          </button>
        )}
        {busy ? (
          <button type="button" className="btn btn--stop" onClick={stop}>
            Stop
          </button>
        ) : speaking ? (
          <button
            type="button"
            className="btn btn--stop"
            onClick={() => void requestVoiceStop().catch(() => {})}
          >
            Stop
          </button>
        ) : (
          <button type="submit" className="btn" disabled={!canSend}>
            Send
          </button>
        )}
      </form>
    </main>
  );
}
