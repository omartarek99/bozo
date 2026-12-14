/**
 * The Settings window (§5.7).
 *
 * Voice is complete here, since M4 needs the picker. Music arrives with M5;
 * until the audio thread exists there is nothing honest to show for it.
 *
 * Every control writes straight through to the shared store, which broadcasts
 * to the other windows — so changing the voice takes effect in the pet window
 * without a restart.
 */

import { useCallback, useEffect, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';

import {
  apiKeyHint,
  availableModels,
  clearApiKey,
  listEndpointModels,
  chatErrorMessage,
  type ModelOption,
} from '../lib/chat.ts';
import type { ActivityLevel } from '../fsm/types.ts';
import { DEFAULT_ENDPOINT, useSettings } from '../stores/settings.ts';
import { DEFAULT_PITCH, DEFAULT_RATE } from '../voice/speech.ts';
import { useVoice } from '../voice/useVoice.ts';
import { audioOutputName } from '../music/useMusic.ts';
import { useUpdater } from '../updates/useUpdater.ts';

const ACTIVITY: Array<{ value: ActivityLevel; label: string }> = [
  { value: 'calm', label: 'Calm' },
  { value: 'normal', label: 'Normal' },
  { value: 'hyper', label: 'Hyper' },
];

const SLEEP_CHOICES = [
  { value: 2 * 60_000, label: '2 minutes' },
  { value: 5 * 60_000, label: '5 minutes' },
  { value: 15 * 60_000, label: '15 minutes' },
  { value: 60 * 60_000, label: '1 hour' },
];

export default function SettingsApp() {
  const { settings, loaded, init, update } = useSettings();
  const [keyTail, setKeyTail] = useState<string | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [endpointModels, setEndpointModels] = useState<string[] | null>(null);
  const [endpointProblem, setEndpointProblem] = useState<string | null>(null);
  const [outputDevice, setOutputDevice] = useState<string | null>(null);
  const [autostart, setAutostart] = useState(false);
  const updater = useUpdater();

  // This window speaks only to preview a voice; the pet window does the real
  // talking. Its toggle is forced on so Preview works while voice is off.
  const voice = useVoice({
    enabled: true,
    voiceName: settings.voiceName,
    pitch: settings.voicePitch,
    rate: settings.voiceRate,
  });

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    void apiKeyHint().then(setKeyTail).catch(() => setKeyTail(null));
    void availableModels().then(setModels).catch(() => setModels([]));
    void audioOutputName().then(setOutputDevice).catch(() => setOutputDevice(null));
    void import('@tauri-apps/plugin-autostart')
      .then(({ isEnabled }) => isEnabled())
      .then(setAutostart)
      .catch(() => setAutostart(false));
  }, []);

  const probeEndpoint = useCallback(async () => {
    setEndpointProblem(null);
    try {
      setEndpointModels(await listEndpointModels(settings.endpointBaseUrl));
    } catch (raw) {
      setEndpointModels(null);
      setEndpointProblem(chatErrorMessage(raw, "I couldn't reach that endpoint."));
    }
  }, [settings.endpointBaseUrl]);

  useEffect(() => {
    if (loaded && settings.provider === 'openai-compatible') void probeEndpoint();
  }, [loaded, settings.provider, probeEndpoint]);

  const toggleAutostart = async (on: boolean) => {
    try {
      const { enable, disable } = await import('@tauri-apps/plugin-autostart');
      await (on ? enable() : disable());
      setAutostart(on);
    } catch {
      // Blocked by policy or not running under Tauri; leave the box as it was.
      setAutostart(!on);
    }
  };

  if (!loaded) return <main className="settings settings--loading">Loading…</main>;

  const free = settings.provider === 'openai-compatible';

  return (
    <main className="settings">
      <h1 className="settings__title">Bozo</h1>

      {/* ------------------------------------------------------- brain */}
      <section className="group">
        <h2 className="group__name">Thinking</h2>

        <div className="field">
          <span className="field__label">Brain</span>
          <div className="segmented" role="radiogroup" aria-label="Brain">
            <button
              type="button"
              role="radio"
              aria-checked={settings.provider === 'bundled'}
              onClick={() => void update({ provider: 'bundled' })}
            >
              Built-in
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={settings.provider === 'anthropic'}
              onClick={() => void update({ provider: 'anthropic' })}
            >
              Claude
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={free}
              onClick={() => void update({ provider: 'openai-compatible' })}
            >
              Ollama
            </button>
          </div>
        </div>

        {settings.provider === 'bundled' && (
          <p className="note">Qwen runs on this PC. Web search shares only your question with Purili.</p>
        )}
        {settings.provider === 'anthropic' && (
          <>
            <div className="field">
              <label className="field__label" htmlFor="model">
                Model
              </label>
              <select
                id="model"
                value={settings.model ?? models[0]?.id ?? ''}
                onChange={(event) => void update({ model: event.target.value })}
              >
                {models.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <span className="field__label">API key</span>
              <div className="field__row">
                <code className="masked">{keyTail ? `••••••••${keyTail}` : 'none stored'}</code>
                <button
                  type="button"
                  className="btn btn--quiet"
                  disabled={!keyTail}
                  onClick={() => {
                    void clearApiKey()
                      .then(() => setKeyTail(null))
                      .catch(() => {});
                  }}
                >
                  Remove
                </button>
              </div>
            </div>
            <p className="note">
              Stored in Windows Credential Manager. Messages go only to
              api.anthropic.com, billed to your own account.
            </p>
          </>
        )}

        {free && (
          <>
            <div className="field">
              <label className="field__label" htmlFor="endpoint">
                Endpoint
              </label>
              <input
                id="endpoint"
                type="text"
                spellCheck={false}
                value={settings.endpointBaseUrl}
                onChange={(event) => void update({ endpointBaseUrl: event.target.value })}
                onBlur={() => void probeEndpoint()}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="endpoint-model">
                Model
              </label>
              <select
                id="endpoint-model"
                value={settings.endpointModel ?? ''}
                onChange={(event) => void update({ endpointModel: event.target.value })}
              >
                <option value="">Choose a model…</option>
                {(endpointModels ?? []).map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field__row">
              <button type="button" className="btn btn--quiet" onClick={() => void probeEndpoint()}>
                Refresh models
              </button>
              {settings.endpointBaseUrl !== DEFAULT_ENDPOINT && (
                <button
                  type="button"
                  className="btn btn--quiet"
                  onClick={() => void update({ endpointBaseUrl: DEFAULT_ENDPOINT })}
                >
                  Use Ollama default
                </button>
              )}
            </div>

            {endpointProblem && (
              <p className="problem" role="alert">
                {endpointProblem}
              </p>
            )}
            <p className="note">
              Local chat is free. Web search sends just the current question to
              Purili. A hosted model receives your conversation under its own terms.
            </p>
          </>
        )}
      </section>

      {/* ------------------------------------------------------- voice */}
      <section className="group">
        <h2 className="group__name">Voice</h2>

        <div className="field field--inline">
          <label className="field__label" htmlFor="voice-on">
            Speak replies aloud
          </label>
          <input
            id="voice-on"
            type="checkbox"
            checked={settings.voiceEnabled}
            onChange={(event) => void update({ voiceEnabled: event.target.checked })}
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="voice-name">
            Voice
          </label>
          <select
            id="voice-name"
            value={settings.voiceName ?? ''}
            onChange={(event) => void update({ voiceName: event.target.value || null })}
            disabled={voice.voices.length === 0}
          >
            <option value="">Pick automatically</option>
            {voice.voices.map((installed) => (
              <option key={installed.name} value={installed.name}>
                {installed.name} ({installed.lang})
              </option>
            ))}
          </select>
        </div>

        {voice.voices.length === 0 && (
          <p className="note">
            Windows reports no speech voices installed. Add one under Settings → Time
            &amp; language → Speech.
          </p>
        )}

        <div className="field">
          <label className="field__label" htmlFor="pitch">
            Pitch <span className="value">{settings.voicePitch.toFixed(2)}</span>
          </label>
          <input
            id="pitch"
            type="range"
            min={0}
            max={2}
            step={0.05}
            value={settings.voicePitch}
            onChange={(event) => void update({ voicePitch: Number(event.target.value) })}
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="rate">
            Rate <span className="value">{settings.voiceRate.toFixed(2)}</span>
          </label>
          <input
            id="rate"
            type="range"
            min={0.5}
            max={2}
            step={0.05}
            value={settings.voiceRate}
            onChange={(event) => void update({ voiceRate: Number(event.target.value) })}
          />
        </div>

        <div className="field__row">
          <button
            type="button"
            className="btn"
            onClick={() => voice.speak('Beep! This is how I sound.')}
            disabled={!voice.supported}
          >
            Preview
          </button>
          <button type="button" className="btn btn--quiet" onClick={voice.stop}>
            Stop
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() =>
              void update({ voicePitch: DEFAULT_PITCH, voiceRate: DEFAULT_RATE, voiceName: null })
            }
          >
            Reset
          </button>
        </div>
        {!voice.supported && <p className="note">This window has no speech engine.</p>}
      </section>

      {/* ------------------------------------------------------- music */}
      <section className="group">
        <h2 className="group__name">Music</h2>

        <div className="field field--inline">
          <label className="field__label" htmlFor="music-on">
            Dance to what's playing
          </label>
          <input
            id="music-on"
            type="checkbox"
            checked={settings.musicEnabled}
            onChange={(event) => void update({ musicEnabled: event.target.checked })}
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="sensitivity">
            Sensitivity{' '}
            <span className="value">
              {settings.musicSensitivity < 0.34
                ? 'eager'
                : settings.musicSensitivity > 0.66
                  ? 'fussy'
                  : 'normal'}
            </span>
          </label>
          <input
            id="sensitivity"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.musicSensitivity}
            onChange={(event) => void update({ musicSensitivity: Number(event.target.value) })}
            disabled={!settings.musicEnabled}
          />
        </div>

        {outputDevice && (
          <p className="note">
            Listening to <strong>{outputDevice}</strong>.
          </p>
        )}
        <p className="note">
          Bozo listens to what your speakers are playing, never your microphone. The
          sound is measured for loudness and beat and then discarded — never recorded,
          never saved, never sent anywhere. Switching this off stops the listening
          entirely.
        </p>
      </section>

      {/* -------------------------------------------------- appearance */}
      <section className="group">
        <h2 className="group__name">Appearance</h2>

        <div className="field">
          <span className="field__label">Size</span>
          <div className="segmented" role="radiogroup" aria-label="Size">
            {([2, 3, 4] as const).map((scale) => (
              <button
                key={scale}
                type="button"
                role="radio"
                aria-checked={settings.scale === scale}
                onClick={() => void update({ scale })}
              >
                {scale}×
              </button>
            ))}
          </div>
        </div>

        <div className="field field--inline">
          <label className="field__label" htmlFor="reduce-motion">
            Reduce motion
          </label>
          <input
            id="reduce-motion"
            type="checkbox"
            checked={settings.reduceMotion}
            onChange={(event) => void update({ reduceMotion: event.target.checked })}
          />
        </div>
      </section>

      {/* --------------------------------------------------- behaviour */}
      <section className="group">
        <h2 className="group__name">Behaviour</h2>

        <div className="field">
          <span className="field__label">Activity</span>
          <div className="segmented" role="radiogroup" aria-label="Activity">
            {ACTIVITY.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={settings.activity === option.value}
                onClick={() => void update({ activity: option.value })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="sleep">
            Sleep after
          </label>
          <select
            id="sleep"
            value={settings.sleepAfterMs}
            onChange={(event) => void update({ sleepAfterMs: Number(event.target.value) })}
          >
            {SLEEP_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* ------------------------------------------------- startup */}
      <section className="group">
        <h2 className="group__name">Startup &amp; updates</h2>

        <div className="field field--inline">
          <label className="field__label" htmlFor="autostart">
            Start with Windows
          </label>
          <input
            id="autostart"
            type="checkbox"
            checked={autostart}
            onChange={(event) => void toggleAutostart(event.target.checked)}
          />
        </div>

        <div className="field__row">
          <button
            type="button"
            className="btn btn--quiet"
            onClick={updater.check}
            disabled={updater.stage === 'checking' || updater.stage === 'downloading'}
          >
            {updater.stage === 'checking' ? 'Checking…' : 'Check for updates'}
          </button>

          {updater.stage === 'available' && updater.update && (
            <button type="button" className="btn" onClick={updater.install}>
              Install {updater.update.version}
            </button>
          )}
        </div>

        {updater.stage === 'none' && <p className="note">Bozo is up to date.</p>}
        {updater.stage === 'downloading' && (
          <p className="note">
            Downloading
            {updater.progress !== null ? ` ${Math.round(updater.progress * 100)}%` : '…'}
          </p>
        )}
        {updater.stage === 'ready' && <p className="note">Installed. Restarting…</p>}
        {updater.stage === 'failed' && updater.problem && (
          <p className="problem" role="alert">
            {updater.problem}
          </p>
        )}
        {updater.update?.notes && updater.stage === 'available' && (
          <p className="note">{updater.update.notes}</p>
        )}
        <p className="note">
          Updates are signed. Bozo refuses any that doesn't carry the right
          signature, and never installs one without asking first.
        </p>
      </section>

      <footer className="settings__foot">
        <span className="model-number">K-95</span>
        <button
          type="button"
          className="btn btn--quiet"
          onClick={() =>
            void openUrl('https://github.com/BOZO_OWNER/bozo/blob/main/docs/PRIVACY.md').catch(
              () => {},
            )
          }
        >
          Privacy
        </button>
      </footer>
    </main>
  );
}
