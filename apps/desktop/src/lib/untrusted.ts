/**
 * Cleaning text that somebody else wrote before Bozo shows it.
 *
 * Two kinds of string reach the screen without the user or Bozo having
 * written them: titles and artists from the Windows media session, which come
 * from file metadata anyone can set, and titles from web search results, which
 * come from arbitrary web pages.
 *
 * React escapes markup, so this is not about HTML injection. It is about text
 * that *reads* as something it is not:
 *
 *  - **Bidi overrides** (U+202E and friends) reverse the rendering of what
 *    follows, so a title can display as something entirely different from the
 *    characters it contains. This is the classic filename-spoofing trick.
 *  - **Zero-width characters** hide content inside otherwise innocent text.
 *  - **Newlines and control characters** break out of a one-line bubble.
 *  - **Very long strings** push Bozo's own words off the screen, which is how
 *    a speech bubble becomes a place to put a convincing fake message.
 */

/** Bidi overrides and isolates: they change how the text after them renders. */
const BIDI = /[‪-‮⁦-⁩‎‏]/g;

/** Zero-width and invisible characters, used to hide text inside text. */
const INVISIBLE = /[​-‍⁠﻿]/g;

/** C0 and C1 control characters, including newlines and tabs. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g;

/** How much of someone else's text Bozo will show at once. */
export const DISPLAY_LIMIT = 120;

export interface CleanOptions {
  /** Longest result, before the ellipsis. Defaults to DISPLAY_LIMIT. */
  limit?: number;
}

/**
 * Make a string from outside safe to show in Bozo's own voice.
 *
 * Returns an empty string when nothing legible survives, so callers can decide
 * not to show anything rather than render a blank bubble.
 */
export function cleanUntrusted(input: string, options: CleanOptions = {}): string {
  const limit = options.limit ?? DISPLAY_LIMIT;

  const stripped = input
    .replace(BIDI, '')
    .replace(INVISIBLE, '')
    .replace(CONTROL, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (stripped.length <= limit) return stripped;
  // Cut on a word boundary where there is one close enough to the limit.
  const cut = stripped.slice(0, limit);
  const lastSpace = cut.lastIndexOf(' ');
  const body = lastSpace > limit - 24 ? cut.slice(0, lastSpace) : cut;
  return `${body.trimEnd()}…`;
}

/**
 * The host of a URL, for a source chip.
 *
 * Shows the punycode form for an internationalised domain rather than the
 * unicode one: `xn--pple-43d.com` is ugly but honest, where `аpple.com` with a
 * Cyrillic а is a different site that looks identical.
 */
export function displayHost(url: string): string {
  try {
    const { hostname } = new URL(url);
    return cleanUntrusted(hostname.replace(/^www\./, ''), { limit: 60 });
  } catch {
    return '';
  }
}
