/**
 * The chat panel.
 *
 * Framed as Bozo's own screen: the same dark inset, teal bezel and scanlines
 * as the face on his sprite. His words come back in the yellow his eyes are
 * made of, the user's in teal.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';

import {
  closeChat,
  hasApiKey,
  onVoiceState,
  openSettings,
  requestVoiceStop,
  type ProviderSelection,
} from '../lib/chat.ts';
import type { Source } from '../lib/history.ts';
import { useSettings } from '../stores/settings.ts';
import { Onboarding } from './Onboarding.tsx';
import { useChat } from './useChat.ts';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function SourceChips({ sources }: { sources: Source[] }) {
  if (sources.length === 0) return null;
  return (
    <ul className="chips">
      {sources.map((source) => (
        <li key={source.url}>
          <button
            type="button"
            className="chip"
            title={`${source.title} — ${source.url}`}
            onClick={() => void openUrl(source.url).catch(() => {})}
          >
            {hostOf(source.url)}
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
    if (settings.provider === 'openai-compatible') {
      setReady(Boolean(settings.endpointModel));
      return;
    }
    void hasApiKey()
      .then(setReady)
      .catch(() => setReady(false));
  }, [settingsLoaded, settings.provider, settings.endpointModel]);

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

  const submit = useCallback(() => {
    if (draft.trim().length === 0) return;
    send(draft);
    setDraft('');
  }, [draft, send]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Enter sends; Shift+Enter makes a new line.
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        submit();
      }
    },
    [submit],
  );

  if (ready === null || !settingsLoaded) {
    return <div className="panel panel--loading">Waking up…</div>;
  }

  if (!ready) {
    return (
      <div className="panel">
        <Onboarding onDone={() => setReady(true)} />
      </div>
    );
  }

  const busy = status !== 'idle';

  return (
    <div className="panel">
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
          <p className="empty">Ask me anything. I can search the web if I need to.</p>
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
          <button type="submit" className="btn" disabled={draft.trim().length === 0}>
            Send
          </button>
        )}
      </form>
    </div>
  );
}
