/**
 * Opening links that came from somewhere else.
 *
 * Source chips carry URLs that arrived over the network, chosen by a model
 * from search results. Handing an arbitrary string to the OS shell is how a
 * `file:///`, `ms-settings:` or `javascript:` URL ends up being launched by
 * the user's computer, so only real web links get through.
 */

import { openUrl } from '@tauri-apps/plugin-opener';

/** Schemes a search result is allowed to be. */
const ALLOWED = new Set(['http:', 'https:']);

/**
 * Is this safe to hand to the operating system?
 *
 * Exported for tests: the rule is small enough to be worth pinning, because
 * loosening it accidentally would be easy and quiet.
 */
export function isSafeWebUrl(candidate: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    // Not an absolute URL at all. A relative one has no meaning here.
    return false;
  }
  return ALLOWED.has(parsed.protocol);
}

/**
 * Open a link from untrusted content in the user's browser.
 *
 * Returns false when the link was refused, so a caller can say so rather than
 * appear to do nothing.
 */
export async function openExternal(candidate: string): Promise<boolean> {
  if (!isSafeWebUrl(candidate)) {
    console.warn('Bozo refused to open a non-web link', candidate);
    return false;
  }
  try {
    await openUrl(candidate);
    return true;
  } catch {
    return false;
  }
}
