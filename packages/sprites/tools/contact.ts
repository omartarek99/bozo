/**
 * Renders zoomed contact sheets for eyeballing the art without a browser.
 *
 *   node tools/contact.ts poses  out.png   one frame per body animation
 *   node tools/contact.ts faces  out.png   every expression, head crop
 *   node tools/contact.ts anim   out.png idle   every frame of one animation
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Grid, TRANSPARENT } from '../src/grid.ts';
import { ANIMATIONS, type AnimName } from '../src/animations.ts';
import { FACES, type FaceName } from '../src/faces.ts';
import { drawBody, faceAnchor } from '../src/parts.ts';
import { encodePNG, hexToRgb } from './png.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const palette = JSON.parse(readFileSync(join(pkgRoot, 'palette.json'), 'utf8')) as {
  colors: Record<string, { hex: string }>;
};
const RGB = new Map(Object.entries(palette.colors).map(([k, v]) => [k, hexToRgb(v.hex)] as const));

interface Cell {
  grid: Grid;
  crop?: { x: number; y: number; w: number; h: number };
}

function render(cells: Cell[], cols: number, scale: number, out: string): void {
  const first = cells[0] as Cell;
  const cw = first.crop?.w ?? first.grid.w;
  const ch = first.crop?.h ?? first.grid.h;
  const rows = Math.ceil(cells.length / cols);
  const W = cols * cw * scale;
  const H = rows * ch * scale;
  const rgba = new Uint8Array(W * H * 4);

  // Checkerboard backdrop so transparency and silhouette edges are visible.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const dark = (((x >> 3) + (y >> 3)) & 1) === 1;
      const v = dark ? 0x2a : 0x34;
      rgba[i] = v;
      rgba[i + 1] = v;
      rgba[i + 2] = v + 8;
      rgba[i + 3] = 255;
    }
  }
  // Cell separators.
  for (let c = 1; c < cols; c++) {
    const x = c * cw * scale;
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      rgba[i] = 0x55;
      rgba[i + 1] = 0x55;
      rgba[i + 2] = 0x60;
    }
  }
  for (let r = 1; r < rows; r++) {
    const y = r * ch * scale;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      rgba[i] = 0x55;
      rgba[i + 1] = 0x55;
      rgba[i + 2] = 0x60;
    }
  }

  cells.forEach((cell, n) => {
    const ox = (n % cols) * cw * scale;
    const oy = Math.floor(n / cols) * ch * scale;
    const crop = cell.crop ?? { x: 0, y: 0, w: cell.grid.w, h: cell.grid.h };
    for (let y = 0; y < crop.h; y++) {
      for (let x = 0; x < crop.w; x++) {
        const chr = cell.grid.get(crop.x + x, crop.y + y);
        if (chr === TRANSPARENT) continue;
        const rgb = RGB.get(chr);
        if (!rgb) throw new Error(`no palette colour for '${chr}'`);
        for (let j = 0; j < scale; j++) {
          for (let i2 = 0; i2 < scale; i2++) {
            const px = ox + x * scale + i2;
            const py = oy + y * scale + j;
            const i = (py * W + px) * 4;
            rgba[i] = rgb[0];
            rgba[i + 1] = rgb[1];
            rgba[i + 2] = rgb[2];
            rgba[i + 3] = 255;
          }
        }
      }
    }
  });

  writeFileSync(out, encodePNG(W, H, rgba));
  console.log(`${out}  ${W}x${H}  (${cells.length} cells)`);
}

/** Body frame with a face composited at the frame's face anchor. */
function composed(anim: AnimName, frameIndex: number, face: FaceName = 'neutral'): Grid {
  const opts = ANIMATIONS[anim].frames[frameIndex];
  if (!opts) throw new Error(`${anim} has no frame ${frameIndex}`);
  const g = drawBody(opts);
  const a = faceAnchor(opts);
  g.blit(Grid.fromRows(FACES[face].frames[0] as string[]), a.x, a.y);
  return g;
}

const mode = process.argv[2] ?? 'poses';
const out = process.argv[3] ?? 'contact.png';

if (mode === 'poses') {
  const cells: Cell[] = (Object.keys(ANIMATIONS) as AnimName[]).map((name) => {
    const face: FaceName =
      name === 'sleep' ? 'sleepy' : name === 'think' ? 'thinking' : name === 'wave' ? 'happy' : 'neutral';
    const idx = name === 'jump' ? 2 : name === 'sit' ? 3 : 0;
    return { grid: composed(name, idx, face) };
  });
  render(cells, 5, 4, out);
} else if (mode === 'faces') {
  // Crop to the head so the expressions fill the cell.
  const crop = { x: 8, y: 10, w: 32, h: 20 };
  const cells: Cell[] = (Object.keys(FACES) as FaceName[]).map((name) => {
    const g = drawBody({});
    const a = faceAnchor({});
    g.blit(Grid.fromRows(FACES[name].frames[0] as string[]), a.x, a.y);
    return { grid: g, crop };
  });
  render(cells, 5, 7, out);
} else if (mode === 'anim') {
  const name = (process.argv[4] ?? 'idle') as AnimName;
  const anim = ANIMATIONS[name];
  if (!anim) throw new Error(`unknown animation: ${name}`);
  const cells: Cell[] = anim.frames.map((_, i) => ({ grid: composed(name, i) }));
  render(cells, anim.frames.length, 5, out);
} else {
  throw new Error(`unknown mode: ${mode}`);
}
