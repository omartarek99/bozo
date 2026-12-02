/** Pages supplies its own repository. Local previews can serve the local installer. */
const slug = import.meta.env.PUBLIC_BOZO_REPOSITORY?.trim();
export const REPO_URL = slug ? `https://github.com/${slug}` : null;
export const RELEASES_URL = REPO_URL && `${REPO_URL}/releases`;
export const RELEASES_API = slug ? `https://api.github.com/repos/${slug}/releases/latest` : null;
export const BASE = import.meta.env.BASE_URL.replace(/\/?$/, '/');

export const SITE = {
  name: 'Bozo',
  modelNumber: 'K-95',
  tagline: 'A tiny robot buddy for your desktop.',
  description:
    'Meet Bozo, a tiny pixel-art robot for Windows. He chats, reads replies aloud and dances to your music. Try his moves and download the free desktop app.',
} as const;
