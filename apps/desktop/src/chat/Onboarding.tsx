/**
 * First run: getting an Anthropic API key in (§5.7).
 *
 * The key is validated with a one-token call before it is stored, so a typo is
 * caught here rather than at the first real question. It goes straight to
 * Windows Credential Manager from Rust and never comes back to this window.
 */

import { useCallback, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';

import { saveApiKey, testApiKey, type ChatError } from '../lib/chat.ts';

const CONSOLE_URL = 'https://console.anthropic.com/settings/keys';

interface Props {
  onDone: () => void;
}

export function Onboarding({ onDone }: Props) {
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
      onDone();
    } catch (raw) {
      const error = raw as ChatError;
      setProblem(
        typeof error?.message === 'string'
          ? error.message
          : 'I could not check that key just now.',
      );
    } finally {
      setChecking(false);
    }
  }, [key, onDone]);

  return (
    <div className="onboard">
      <h1 className="onboard__title">Hi! I'm Bozo.</h1>
      <p className="onboard__lede">
        To think, I use Claude. Paste an Anthropic API key and I'll be ready.
      </p>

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
