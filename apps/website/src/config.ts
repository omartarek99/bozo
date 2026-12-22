/** Pages supplies its own repository. Local previews can serve the local installer. */
const slug = import.meta.env.PUBLIC_BOZO_REPOSITORY?.trim();
export const REPO_URL = slug ? `https://github.com/${slug}` : null;
export const RELEASES_URL = REPO_URL && `${REPO_URL}/releases`;
export const RELEASES_API = slug ? `https://api.github.com/repos/${slug}/releases/latest` : null;
export const BASE = import.meta.env.BASE_URL.replace(/\/?$/, '/');

export const SITE = {
  name: 'Bozo',
  modelNumber: 'K-95',
  tagline: 'a pixel robot pet for your Windows desktop',
  description:
    'Bozo walks your taskbar, chats offline with a built-in model, reads replies aloud and dances to your music. Free for Windows 10 and 11.',
} as const;
