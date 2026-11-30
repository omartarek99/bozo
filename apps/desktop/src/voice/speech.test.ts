import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PITCH,
  DEFAULT_RATE,
  cleanForSpeech,
  clampPitch,
  clampRate,
  pickVoice,
  type VoiceInfo,
} from './speech.ts';

const voice = (name: string, lang: string, isDefault = false): VoiceInfo => ({
  name,
  lang,
  default: isDefault,
});

describe('pickVoice', () => {
  const installed = [
    voice('Microsoft George', 'en-GB'),
    voice('Microsoft Zira', 'en-US', true),
    voice('Microsoft Hedda', 'de-DE'),
  ];

  it('uses the remembered voice when it is still installed', () => {
    expect(pickVoice(installed, 'Microsoft George')?.name).toBe('Microsoft George');
  });

  it('falls back when the remembered voice has been uninstalled', () => {
    // Windows language changes add and remove voices between runs.
    expect(pickVoice(installed, 'Microsoft Gone')?.name).toBe('Microsoft Zira');
  });

  it('prefers the English system default', () => {
    expect(pickVoice(installed, null)?.name).toBe('Microsoft Zira');
  });

  it('takes any English voice when no default is marked', () => {
    const none = [voice('Microsoft Hedda', 'de-DE'), voice('Microsoft George', 'en-GB')];
    expect(pickVoice(none, null)?.name).toBe('Microsoft George');
  });

  it('takes whatever exists rather than staying silent', () => {
    const only = [voice('Microsoft Hedda', 'de-DE')];
    expect(pickVoice(only, null)?.name).toBe('Microsoft Hedda');
  });

  it('returns null when nothing is installed', () => {
    expect(pickVoice([], 'anything')).toBeNull();
  });
});

describe('cleanForSpeech', () => {
  it('replaces a bare URL rather than reading it out', () => {
    // Search replies carry sources; a spoken URL is half a minute of punctuation.
    expect(cleanForSpeech('See https://example.com/a/b?c=1 for more')).toBe(
      'See link for more',
    );
  });

  it('keeps a markdown link label and drops the target', () => {
    expect(cleanForSpeech('See [the forecast](https://example.com/x) now')).toBe(
      'See the forecast now',
    );
  });

  it('summarises a code block instead of reciting syntax', () => {
    expect(cleanForSpeech('Try this:\n```js\nconst a = 1;\n```\nDone.')).toBe(
      'Try this: code block Done.',
    );
  });

  it('strips emphasis, bullets and headings', () => {
    expect(cleanForSpeech('## Title\n- **one**\n- two')).toBe('Title one two');
    expect(cleanForSpeech('a `literal` b')).toBe('a literal b');
  });

  it('collapses whitespace', () => {
    expect(cleanForSpeech('  lots   of\n\n space\t')).toBe('lots of space');
  });

  it('leaves ordinary prose alone', () => {
    const plain = "Beep! It's sunny in Doha today, about 28 degrees.";
    expect(cleanForSpeech(plain)).toBe(plain);
  });

  it('returns empty for text that was only markup', () => {
    expect(cleanForSpeech('   ')).toBe('');
  });
});

describe('clamping', () => {
  it('keeps pitch and rate inside what the API accepts', () => {
    expect(clampPitch(1.4)).toBe(1.4);
    expect(clampPitch(99)).toBe(2);
    expect(clampPitch(-1)).toBe(0);
    expect(clampRate(1.05)).toBe(1.05);
    expect(clampRate(0)).toBe(0.1);
    expect(clampRate(50)).toBe(10);
  });

  it('falls back to the defaults for values that are not numbers', () => {
    expect(clampPitch(Number.NaN)).toBe(DEFAULT_PITCH);
    expect(clampRate(Number.NaN)).toBe(DEFAULT_RATE);
  });
});
