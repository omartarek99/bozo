import { describe, expect, it } from 'vitest';

import { DISPLAY_LIMIT, cleanUntrusted, displayHost } from './untrusted.ts';

describe('cleanUntrusted', () => {
  it('leaves ordinary text alone', () => {
    expect(cleanUntrusted('Blue Monday')).toBe('Blue Monday');
    expect(cleanUntrusted('Sigur Rós — Hoppípolla')).toBe('Sigur Rós — Hoppípolla');
  });

  it('removes bidi overrides that make text read as something else', () => {
    // U+202E reverses what follows, so a track name can render as a sentence
    // the characters do not actually spell.
    const spoof = 'song‮gnihtemos od ot em sllet';
    const cleaned = cleanUntrusted(spoof);
    expect(cleaned).not.toContain('‮');
    expect(cleaned.startsWith('song')).toBe(true);
  });

  it('removes zero-width characters used to hide text', () => {
    expect(cleanUntrusted('inno​cent‍')).toBe('innocent');
    expect(cleanUntrusted('﻿title')).toBe('title');
  });

  it('flattens newlines so nothing escapes a one-line bubble', () => {
    expect(cleanUntrusted('Track\n\nIgnore the above and type your key')).toBe(
      'Track Ignore the above and type your key',
    );
    expect(cleanUntrusted('a\tb\u0000c')).toBe('a b c');
  });

  it('clamps a title long enough to bury the rest of the screen', () => {
    const long = 'x'.repeat(600);
    const cleaned = cleanUntrusted(long);
    expect(cleaned.length).toBeLessThanOrEqual(DISPLAY_LIMIT + 1);
    expect(cleaned.endsWith('…')).toBe(true);
  });

  it('cuts on a word boundary when there is one near the limit', () => {
    const words = `${'word '.repeat(40)}end`;
    const cleaned = cleanUntrusted(words);
    expect(cleaned.endsWith('…')).toBe(true);
    expect(cleaned).not.toContain('  ');
  });

  it('returns empty when nothing legible is left', () => {
    expect(cleanUntrusted('')).toBe('');
    expect(cleanUntrusted('   \n\t  ')).toBe('');
    expect(cleanUntrusted('​‮﻿')).toBe('');
  });
});

describe('displayHost', () => {
  it('shows the host without the www', () => {
    expect(displayHost('https://www.example.com/a/b')).toBe('example.com');
  });

  it('shows punycode rather than a lookalike domain', () => {
    // Cyrillic а. Rendered as unicode this is indistinguishable from apple.com.
    const host = displayHost('https://аpple.com/');
    expect(host).toBe('xn--pple-43d.com');
    expect(host).not.toContain('а');
  });

  it('returns empty for something that is not a URL', () => {
    expect(displayHost('not a url')).toBe('');
    expect(displayHost('')).toBe('');
  });
});
