import { RELEASES_API, RELEASES_URL } from '../config.ts';

export interface Release {
  version: string;
  url: string;
  size: number;
  publishedAt?: string;
}

interface Asset {
  name: string;
  browser_download_url: string;
  size: number;
}

export function toRelease(data: {
  tag_name?: string; published_at?: string; draft?: boolean; prerelease?: boolean; assets?: Asset[];
}): Release | null {
  if (!data.tag_name || data.draft || data.prerelease || !Array.isArray(data.assets)) return null;
  const installer = data.assets.find((asset) =>
    /^bozo[_-].*[_-](?:x64|amd64|x86_64)(?:[-_]setup)?\.exe$/i.test(asset.name) &&
    asset.size > 0 && asset.browser_download_url?.toLowerCase().startsWith(`${RELEASES_URL}/download/`.toLowerCase()),
  );
  if (!installer) return null;
  return {
    version: data.tag_name.replace(/^v/i, ''),
    url: installer.browser_download_url,
    size: installer.size,
    publishedAt: data.published_at,
  };
}

/** A first release may be pending, and an unauthenticated visitor may be rate-limited. */
export async function fetchLatestRelease(): Promise<Release | null> {
  if (!RELEASES_API) return null;
  try {
    const response = await fetch(RELEASES_API, {
      headers: { accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(4500),
    });
    return response.ok ? toRelease(await response.json()) : null;
  } catch {
    return null;
  }
}

export function releaseSummary(release: Release): string {
  const mb = release.size / 1024 / 1024;
  const date = release.publishedAt ? new Date(release.publishedAt) : null;
  const published = date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : '';
  return [`v${release.version}`, `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`, published].filter(Boolean).join(' · ');
}
