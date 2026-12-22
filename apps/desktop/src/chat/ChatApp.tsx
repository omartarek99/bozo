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
import { parseRich, type Inline } from '../lib/rich.ts';
import { cleanUntrusted, displayHost } from '../lib/untrusted.ts';
import type { Source } from '../lib/history.ts';
import { useSettings } from '../stores/settings.ts';
import { Onboarding } from './Onboarding.tsx';
import { useChat } from './useChat.ts';

/** Starters for an empty chat, as ChatGPT, Claude and Copilot offer. All stay on this PC. */
const SUGGESTIONS = [
  'Tell me a joke',
  'Explain black holes simply',
  'Help me name my new plant',
  'Give me a 5-minute break idea',
];

/** A reply as formatted text: lists, code, bold, and citations that open their source. */
function RichText({ text, sources, caret = false }: { text: string; sources: Source[]; caret?: boolean }) {
  const blocks = useMemo(() => parseRich(text), [text]);
  const caretEl = <span className="caret" aria-hidden="true" />;
  const inline = (parts: Inline[]) =>
    parts.map((part, i) => {
      if (part.type === 'bold') return <strong key={i}>{part.text}</strong>;
      if (part.type === 'code') return <code key={i}>{part.text}</code>;
      if (part.type === 'cite') {
        const source = sources[part.n - 1];
        if (!source) return `[${part.n}]`;
        return (
          <button
            key={i}
            type="button"
            className="cite"
            title={`${cleanUntrusted(source.title, { limit: 90 })} — ${source.url}`}
            aria-label={`Source ${part.n}: ${displayHost(source.url) || 'open link'}`}
            onClick={() => void openExternal(source.url)}
          >
            [{part.n}]
          </button>
        );
      }
      return part.text;
    });

  return (
    <div className="msg__text">
      {blocks.map((block, i) => {
        const end = caret && i === blocks.length - 1 ? caretEl : null;
        if (block.type === 'code') {
          return <pre key={i}><code>{block.text}</code>{end}</pre>;
        }
        if (block.type === 'list') {
          const List = block.ordered ? 'ol' : 'ul';
          return (
            <List key={i}>
              {block.items.map((item, j) => (
                <li key={j}>{inline(item)}{j === block.items.length - 1 && end}</li>
              ))}
            </List>
          );
        }
        return <p key={i}>{inline(block.inline)}{end}</p>;
      })}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="msg__copy"
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}
    >
      {copied ? 'Copied!' : 'Copy'}
    </button>
  );
}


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

  const { messages, streaming, status, error, loaded, send, retry, stop, clear, dismissError } =
    useChat(settings.model ?? null, provider);

  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Follow the stream only while the reader is at the bottom; scrolling up to
  // reread something must not be yanked back down by every new word.
  const stickRef = useRef(true);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!confirmClear) return;
    const timer = setTimeout(() => setConfirmClear(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmClear]);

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
    if (log && stickRef.current) log.scrollTop = log.scrollHeight;
  }, [messages, streaming, error]);

  // Ready to type whenever the panel opens or comes back, like a quick-ask box.
  useEffect(() => {
    if (!ready) return;
    const focusInput = () => inputRef.current?.focus();
    focusInput();
    window.addEventListener('focus', focusInput);
    return () => window.removeEventListener('focus', focusInput);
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
    stickRef.current = true;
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
  const canRetry = !busy && messages.at(-1)?.role === 'user';

  return (
    <main className="panel">
      <header className="panel__bar">
        <h1 className="panel__title">Bozo</h1>
        <div className="panel__actions">
          <button
            type="button"
            className="btn btn--quiet btn--toggle"
            onClick={() => void update({ voiceEnabled: !settings.voiceEnabled })}
            aria-pressed={settings.voiceEnabled}
            title={settings.voiceEnabled ? 'Bozo reads replies aloud' : 'Bozo stays quiet'}
          >
            Voice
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
            className={`btn btn--quiet${confirmClear ? ' btn--danger' : ''}`}
            onClick={() => {
              if (!confirmClear) return setConfirmClear(true);
              clear();
              setConfirmClear(false);
            }}
            disabled={messages.length === 0}
            title="Delete this conversation"
          >
            {confirmClear ? 'Clear all?' : 'Clear'}
          </button>
          <button
            type="button"
            className="btn btn--quiet btn--icon"
            onClick={() => void closeChat().catch(() => {})}
            aria-label="Close chat"
            title="Close (Esc)"
          >
            ✕
          </button>
        </div>
      </header>

      <div
        className="panel__log"
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label="Conversation"
        onScroll={(event) => {
          const log = event.currentTarget;
          stickRef.current = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
        }}
      >
        {loaded && messages.length === 0 && !streaming && (
          <div className="empty">
            <p className="empty__hello">Hi, I'm Bozo!</p>
            <p className="empty__hint">
              {canSearch
                ? 'Ask me anything. For news, weather or prices, press Web search.'
                : 'Ask me anything. I can search the web if I need to.'}
            </p>
            <ul className="suggestions" aria-label="Try asking">
              {SUGGESTIONS.map((suggestion) => (
                <li key={suggestion}>
                  <button type="button" className="chip chip--suggest" onClick={() => send(suggestion)}>
                    {suggestion}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {messages.map((message, index) => (
          <article
            key={message.id ?? `${message.createdAt}-${index}`}
            className={`msg msg--${message.role}`}
          >
            <span className="msg__who">{message.role === 'user' ? 'You' : 'Bozo'}</span>
            {message.role === 'user' ? (
              <p className="msg__text">{message.text}</p>
            ) : (
              <>
                <RichText text={message.text} sources={message.sources ?? []} />
                {message.sources && <SourceChips sources={message.sources} />}
                <CopyButton text={message.text} />
              </>
            )}
          </article>
        ))}

        {streaming && (
          <article className="msg msg--assistant">
            <span className="msg__who">Bozo</span>
            {streaming.searching !== null && (
              <p className="msg__status">
                {streaming.searching ? `Searching: ${streaming.searching}` : 'Searching the web'}
                <span className="dots" aria-hidden="true"><i /><i /><i /></span>
              </p>
            )}
            {streaming.text.length > 0 ? (
              <RichText text={streaming.text} sources={streaming.sources} caret />
            ) : (
              streaming.searching === null && (
                <p className="msg__status">
                  Thinking<span className="dots" aria-hidden="true"><i /><i /><i /></span>
                </p>
              )
            )}
            <SourceChips sources={streaming.sources} />
          </article>
        )}

        {error && (
          <div className="alert" role="alert">
            <p>{error.message}</p>
            <div className="alert__actions">
              {error.retryable && canRetry && (
                <button type="button" className="btn" onClick={retry}>
                  Try again
                </button>
              )}
              <button type="button" className="btn btn--quiet" onClick={dismissError}>
                Dismiss
              </button>
            </div>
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
          placeholder="Message Bozo…"
          title="Enter to send, Shift+Enter for a new line"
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
