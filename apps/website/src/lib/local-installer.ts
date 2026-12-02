import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import desktop from '../../../desktop/src-tauri/tauri.conf.json';
import { BASE, REPO_URL } from '../config';
import type { Release } from './release';

/** A configured site always uses GitHub. An offline checkout can serve its own NSIS build. */
export function localInstaller() {
  if (REPO_URL) return null;
  const version = desktop.version;
  const name = `Bozo_${version}_x64-setup.exe`;
  const path = resolve('../desktop/src-tauri/target/release/bundle/nsis', name);
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  const release: Release = { version, url: `${BASE}downloads/${name}`, size: stat.size };
  return { name, path, release };
}
