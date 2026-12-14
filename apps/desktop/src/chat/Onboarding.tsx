/**
 * First run: choosing what Bozo thinks with (§5.7).
 *
 * Local chat and explicit web searches are free. Claude uses a paid key.
 */

import { useCallback, useEffect, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';

import { chatErrorMessage, installLocalModel, listEndpointModels, saveApiKey, testApiKey } from '../lib/chat.ts';
import { DEFAULT_ENDPOINT, useSettings } from '../stores/settings.ts';

const CONSOLE_URL = 'https://console.anthropic.com/settings/keys';
const OLLAMA_URL = 'https://ollama.com/download';

type Route = 'choose' | 'claude' | 'free';

interface Props {
  onDone: () => void;
}

export function Onboarding({ onDone }: Props) {
  const { update } = useSettings();
  const [route, setRoute] = useState<Route>('choose');

  if (route === 'claude') {
    return <ClaudeRoute onBack={() => setRoute('choose')} onDone={onDone} />;
  }
  if (route === 'free') {
    return <FreeRoute onBack={() => setRoute('choose')} onDone={onDone} />;
  }

  return (
    <div className="onboard">
      <h1 className="onboard__title">Hi! I'm Bozo.</h1>
      <button type="button" className="choice" onClick={() => void update({ provider: 'bundled' }).then(onDone)}>
        <span className="choice__name">Built-in chat</span>
        <span className="choice__detail">Free, ready offline. No setup needed.</span>
      </button>

      <button type="button" className="choice" onClick={() => setRoute('free')}>
        <span className="choice__name">Use Ollama</span>
        <span className="choice__detail">
          Chat offline with Ollama. Search the web for free when connected.
          No account or API key needed.
        </span>
      </button>

      <button type="button" className="choice" onClick={() => setRoute('claude')}>
        <span className="choice__name">Claude</span>
        <span className="choice__detail">
          Sharper answers and I can search the web. Needs an Anthropic API key, and
          each message is billed to your own account.
        </span>
      </button>

      <p className="onboard__note">You can switch later in Settings.</p>
    </div>
  );
}

/* ------------------------------------------------------------- Claude */

function ClaudeRoute({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const { update } = useSettings();
  const [key, setKey] = useState('');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = useCallback(async () => {
    const candidate = key.trim();
    if (candidate.length === 0) return;

    setChecking(true);
    setProblem(null);
    try {
      await testApiKey(candidate);
      await saveApiKey(candidate);
      await update({ provider: 'anthropic' });
      onDone();
    } catch (raw) {
      setProblem(chatErrorMessage(raw, 'I could not check that key just now.'));
    } finally {
      setChecking(false);
    }
  }, [key, onDone, update]);

  return (
    <div className="onboard">
      <h1 className="onboard__title">Claude</h1>
      <p className="onboard__lede">Paste an Anthropic API key and I'll be ready.</p>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="onboard__label" htmlFor="api-key">
          API key
        </label>
        <input
          id="api-key"
          className="onboard__input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="sk-ant-…"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          disabled={checking}
        />

        {problem && (
          <p className="onboard__problem" role="alert">
            {problem}
          </p>
        )}

        <div className="onboard__row">
          <button type="submit" className="btn" disabled={checking || key.trim().length === 0}>
            {checking ? 'Checking…' : 'Save key'}
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => void openUrl(CONSOLE_URL).catch(() => {})}
          >
            Get a key
          </button>
          <button type="button" className="btn btn--quiet" onClick={onBack}>
            Back
          </button>
        </div>
      </form>

      <p className="onboard__note">
        Usage is billed to your own Anthropic account. The key is stored in Windows
        Credential Manager and never leaves this computer except to talk to
        api.anthropic.com.
      </p>
    </div>
  );
}

/* --------------------------------------------------------------- free */

function FreeRoute({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const { settings, update } = useSettings();
  const [baseUrl, setBaseUrl] = useState(settings.endpointBaseUrl || DEFAULT_ENDPOINT);
  const [models, setModels] = useState<string[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const probe = useCallback(
    async (url: string) => {
      setChecking(true);
      setProblem(null);
      try {
        const found = await listEndpointModels(url);
        setModels(found);
        if (found.length === 0) {
          setProblem("That endpoint answered, but it has no models installed yet.");
        }
      } catch (raw) {
        setModels(null);
        setProblem(chatErrorMessage(raw, "I couldn't reach that endpoint."));
      } finally {
        setChecking(false);
      }
    },
    [],
  );

  // Look for a local runner straight away: if Ollama is already installed,
  // there is nothing for the user to do but pick a model.
  useEffect(() => {
    void probe(baseUrl);
  }, [probe]);

  const choose = useCallback(
    async (model: string) => {
      await update({
        provider: 'openai-compatible',
        endpointBaseUrl: baseUrl,
        endpointModel: model,
      });
      onDone();
    },
    [baseUrl, onDone, update],
  );

  const download = async () => {
    setDownloading(true);
    setProblem(null);
    try {
      await choose(await installLocalModel());
    } catch (raw) {
      setProblem(chatErrorMessage(raw, 'I could not download the model.'));
    } finally {
      setDownloading(false);
    }
  };

  if (downloading) {
    return (
      <div className="onboard">
        <h1 className="onboard__title">Free chat</h1>
        <p role="status">Ollama is downloading Qwen (about 1 GB). This may take a few minutes.</p>
      </div>
    );
  }

  return (
    <div className="onboard">
      <h1 className="onboard__title">Free</h1>

      {checking && <p className="onboard__lede">Looking for a model…</p>}

      {!checking && models && models.length > 0 && (
        <>
          <p className="onboard__lede">Found these on your computer. Which should I use?</p>
          <ul className="models">
            {models.map((model) => (
              <li key={model}>
                <button type="button" className="chip chip--wide" onClick={() => void choose(model)}>
                  {model}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {!checking && (!models || models.length === 0) && (
        <>
          {baseUrl === DEFAULT_ENDPOINT && (
            models ? (
              <button type="button" className="btn" onClick={() => void download()}>
                Download Qwen and chat · 1 GB
              </button>
            ) : (
              <p className="onboard__lede">
                Install and open Ollama, then choose Check again to download a free model.
              </p>
            )
          )}
          {problem && (
            <p className="onboard__problem" role="alert">
              {problem}
            </p>
          )}
          <div className="onboard__row">
            {!models && baseUrl === DEFAULT_ENDPOINT && (
              <button
                type="button"
                className="btn"
                onClick={() => void openUrl(OLLAMA_URL).catch(() => {})}
              >
                Get Ollama
              </button>
            )}
            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => void probe(baseUrl)}
              disabled={checking}
            >
              Check again
            </button>
          </div>
        </>
      )}

      <button
        type="button"
        className="onboard__toggle"
        onClick={() => setAdvanced((on) => !on)}
        aria-expanded={advanced}
      >
        {advanced ? 'Hide other endpoints' : 'Use a different endpoint'}
      </button>

      {advanced && (
        <>
          <label className="onboard__label" htmlFor="base-url">
            Endpoint
          </label>
          <input
            id="base-url"
            className="onboard__input"
            type="text"
            spellCheck={false}
            value={baseUrl}
            disabled={checking}
            onChange={(event) => {
              setBaseUrl(event.target.value);
              setModels(null);
            }}
          />
          <p className="onboard__note">
            Anything that speaks the OpenAI chat protocol works: LM Studio on
            http://localhost:1234/v1, or a free cloud tier like Groq or OpenRouter. A
            cloud one needs a key, which you can add in Settings.
          </p>
          <div className="onboard__row">
            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => void probe(baseUrl)}
              disabled={checking}
            >
              Check this endpoint
            </button>
          </div>
        </>
      )}

      <div className="onboard__row">
        <button type="button" className="btn btn--quiet" onClick={onBack}>
          Back
        </button>
      </div>

      <p className="onboard__note">
        Local chat stays on this computer. Web search sends just your current
        question to Purili and shows links to the results.
      </p>
    </div>
  );
}
