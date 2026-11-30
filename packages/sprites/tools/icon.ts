/**
 * Renders Bozo's head as a square PNG, for the app and tray icons (§5.7).
 *
 *   node tools/icon.ts out.png [size]
 *
 * Feed the result to `pnpm tauri icon` to produce the .ico and the PNG set.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Grid, TRANSPARENT } from '../src/grid.ts';
import { FACES } from '../src/faces.ts';
import { drawBody, faceAnchor } from '../src/parts.ts';
import { encodePNG, hexToRgb } from './png.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const palette = JSON.parse(readFileSync(join(pkgRoot, 'palette.json'), 'utf8')) as {
  colors: Record<string, { hex: string }>;
};
const RGB = new Map(Object.entries(palette.colors).map(([k, v]) => [k, hexToRgb(v.hex)] as const));

const out = process.argv[2] ?? 'icon.png';
const size = Number(process.argv[3] ?? 1024);

// Antenna tip down to the bottom of the head, including the ear pieces.
const CROP = { x: 8, y: 2, w: 32, h: 32 };

const body = drawBody({ glow: 1 });
const anchor = faceAnchor({});
body.blit(Grid.fromRows(FACES.happy.frames[0] as string[]), anchor.x, anchor.y);

const scale = Math.max(1, Math.floor(size / CROP.w));
const dim = CROP.w * scale;
const rgba = new Uint8Array(dim * dim * 4);

for (let y = 0; y < CROP.h; y++) {
  for (let x = 0; x < CROP.w; x++) {
    const chr = body.get(CROP.x + x, CROP.y + y);
    if (chr === TRANSPARENT) continue;
    const rgb = RGB.get(chr);
    if (!rgb) throw new Error(`no palette colour for '${chr}'`);
    for (let j = 0; j < scale; j++) {
      for (let i = 0; i < scale; i++) {
        const px = x * scale + i;
        const py = y * scale + j;
        const n = (py * dim + px) * 4;
        rgba[n] = rgb[0];
        rgba[n + 1] = rgb[1];
        rgba[n + 2] = rgb[2];
        rgba[n + 3] = 255;
      }
    }
  }
}

writeFileSync(out, encodePNG(dim, dim, rgba));
console.log(`${out}  ${dim}x${dim}`);
