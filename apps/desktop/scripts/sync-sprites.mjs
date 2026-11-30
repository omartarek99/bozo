// Copies the built sprite atlas into public/ so the webview can fetch it.
// packages/sprites stays the single source of truth; this is just delivery.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const from = join(here, '..', '..', '..', 'packages', 'sprites', 'dist');
const to = join(here, '..', 'public', 'sprites');

if (!existsSync(from)) {
  console.error(`Sprite atlas missing at ${from}\nRun: node packages/sprites/tools/pack.ts`);
  process.exit(1);
}

mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true });
console.log(`sprites -> ${to}`);
