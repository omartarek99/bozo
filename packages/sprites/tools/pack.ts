/**
 * Builds the Bozo sprite atlas.
 *
 *   src/*.ts (pixel sources)
 *     -> src/frames/*.png   editable per-frame exports
 *     -> dist/bozo-sheet.png
 *     -> dist/bozo-anims.json   frame rects, durations, anchors, face anchors
 *
 * Run with: node tools/pack.ts   (Node >= 22 strips the types)
 */

import { mkdirSync, writeFileSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Grid, TRANSPARENT } from '../src/grid.ts';
import { ANIMATIONS, type AnimName, type BodyAnim } from '../src/animations.ts';
import { FACES, FACE_W, FACE_H, type FaceName } from '../src/faces.ts';
import { drawBody, faceAnchor, FRAME_W, FRAME_H, ANCHOR } from '../src/parts.ts';
import { encodePNG, hexToRgb } from './png.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, '..');

const palette = JSON.parse(
  await import('node:fs/promises').then((fs) => fs.readFile(join(pkgRoot, 'palette.json'), 'utf8')),
) as { colors: Record<string, { hex: string }> };

const RGB = new Map<string, [number, number, number]>();
for (const [key, value] of Object.entries(palette.colors)) RGB.set(key, hexToRgb(value.hex));

/** Render an indexed Grid into an RGBA buffer at (ox, oy) of a larger canvas. */
function blitRGBA(
  dest: Uint8Array,
  destW: number,
  grid: Grid,
  ox: number,
  oy: number,
): void {
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      const c = grid.get(x, y);
      if (c === TRANSPARENT) continue;
      const rgb = RGB.get(c);
      if (!rgb) throw new Error(`Palette has no colour for '${c}' (at ${x},${y})`);
      const i = ((oy + y) * destW + (ox + x)) * 4;
      dest[i] = rgb[0];
      dest[i + 1] = rgb[1];
      dest[i + 2] = rgb[2];
      dest[i + 3] = 255;
    }
  }
}

function gridToPNG(grid: Grid): Buffer {
  const rgba = new Uint8Array(grid.w * grid.h * 4);
  blitRGBA(rgba, grid.w, grid, 0, 0);
  return encodePNG(grid.w, grid.h, rgba);
}

/* ------------------------------------------------------------ render pass */

interface PackedFrame {
  grid: Grid;
  rect: { x: number; y: number; w: number; h: number };
}

const bodyFrames = new Map<string, PackedFrame[]>();
const faceFrames = new Map<string, PackedFrame[]>();
/** Face anchor offset, per body frame, relative to the frame's top-left. */
const bodyFaceOffsets = new Map<string, { x: number; y: number }[]>();

for (const [name, animUntyped] of Object.entries(ANIMATIONS)) {
  const anim = animUntyped as BodyAnim;
  const frames: PackedFrame[] = [];
  const offsets: { x: number; y: number }[] = [];

  for (const opts of anim.frames) {
    let grid = drawBody(opts);
    let anchor = faceAnchor(opts);
    if (anim.mirrorOf) {
      grid = grid.mirrored();
      // Mirroring the 48-wide frame maps x -> 47 - x; the face box keeps its width.
      anchor = { x: FRAME_W - anchor.x - FACE_W, y: anchor.y };
    }
    frames.push({ grid, rect: { x: 0, y: 0, w: FRAME_W, h: FRAME_H } });
    offsets.push(anchor);
  }

  bodyFrames.set(name, frames);
  bodyFaceOffsets.set(name, offsets);
}

for (const [name, face] of Object.entries(FACES)) {
  const frames: PackedFrame[] = face.frames.map((rows) => ({
    grid: Grid.fromRows(rows as readonly string[] as string[]),
    rect: { x: 0, y: 0, w: FACE_W, h: FACE_H },
  }));
  faceFrames.set(name, frames);
}

/* -------------------------------------------------------------- pack pass */

const SHEET_W = 384; // 8 body frames per row
let cursorX = 0;
let cursorY = 0;
let rowH = 0;

function place(frame: PackedFrame): void {
  const { w, h } = frame.rect;
  if (cursorX + w > SHEET_W) {
    cursorX = 0;
    cursorY += rowH;
    rowH = 0;
  }
  frame.rect.x = cursorX;
  frame.rect.y = cursorY;
  cursorX += w;
  rowH = Math.max(rowH, h);
}

for (const frames of bodyFrames.values()) for (const f of frames) place(f);
// Start the face block on a fresh row so the sheet is easy to read by eye.
cursorX = 0;
cursorY += rowH;
rowH = 0;
for (const frames of faceFrames.values()) for (const f of frames) place(f);

const SHEET_H = cursorY + rowH;

const sheet = new Uint8Array(SHEET_W * SHEET_H * 4);
for (const frames of bodyFrames.values()) {
  for (const f of frames) blitRGBA(sheet, SHEET_W, f.grid, f.rect.x, f.rect.y);
}
for (const frames of faceFrames.values()) {
  for (const f of frames) blitRGBA(sheet, SHEET_W, f.grid, f.rect.x, f.rect.y);
}

/* ------------------------------------------------------------ write files */

const distDir = join(pkgRoot, 'dist');
const framesDir = join(pkgRoot, 'src', 'frames');
mkdirSync(distDir, { recursive: true });
rmSync(framesDir, { recursive: true, force: true });
mkdirSync(framesDir, { recursive: true });

writeFileSync(join(distDir, 'bozo-sheet.png'), encodePNG(SHEET_W, SHEET_H, sheet));

for (const [name, frames] of bodyFrames) {
  frames.forEach((f, i) => {
    writeFileSync(join(framesDir, `${name}_${String(i).padStart(2, '0')}.png`), gridToPNG(f.grid));
  });
}
for (const [name, frames] of faceFrames) {
  frames.forEach((f, i) => {
    writeFileSync(join(framesDir, `face_${name}_${String(i).padStart(2, '0')}.png`), gridToPNG(f.grid));
  });
}

const manifest = {
  meta: {
    version: 1,
    sheet: 'bozo-sheet.png',
    sheetW: SHEET_W,
    sheetH: SHEET_H,
    frameW: FRAME_W,
    frameH: FRAME_H,
    faceW: FACE_W,
    faceH: FACE_H,
    anchor: ANCHOR,
    palette: 'palette.json',
    note:
      'Generated by tools/pack.ts — do not edit by hand. Body and face are two ' +
      'layers: draw the body frame, then the face frame at the body frame\'s faceOffset.',
  },
  animations: Object.fromEntries(
    Object.entries(ANIMATIONS).map(([name, animUntyped]) => {
      const anim = animUntyped as BodyAnim;
      const frames = bodyFrames.get(name) as PackedFrame[];
      const offsets = bodyFaceOffsets.get(name) as { x: number; y: number }[];
      return [
        name,
        {
          loop: anim.loop,
          loopFrom: anim.loopFrom ?? 0,
          ...(anim.note ? { note: anim.note } : {}),
          ...(anim.mirrorOf ? { mirrorOf: anim.mirrorOf } : {}),
          frames: frames.map((f, i) => ({
            rect: f.rect,
            duration: anim.durations[i] as number,
            faceOffset: offsets[i] as { x: number; y: number },
          })),
        },
      ];
    }),
  ),
  faces: Object.fromEntries(
    Object.entries(FACES).map(([name, face]) => {
      const frames = faceFrames.get(name) as PackedFrame[];
      return [
        name,
        {
          loop: face.loop,
          frames: frames.map((f, i) => ({
            rect: f.rect,
            duration: face.durations[i] as number,
          })),
        },
      ];
    }),
  ),
};

writeFileSync(join(distDir, 'bozo-anims.json'), `${JSON.stringify(manifest, null, 2)}\n`);

/* ------------------------------------------------- browser build of player */

// preview.html and any plain-HTML consumer need runnable JavaScript. Node's
// built-in type stripper gives us that with no bundler and no dependency; the
// only fixup needed is rewriting the .ts specifiers to .js.
const playerSrc = join(pkgRoot, 'player');
const playerOut = join(playerSrc, 'dist');
rmSync(playerOut, { recursive: true, force: true });
mkdirSync(playerOut, { recursive: true });

let playerFiles = 0;
for (const entry of readdirSync(playerSrc)) {
  if (!entry.endsWith('.ts')) continue;
  const code = readFileSync(join(playerSrc, entry), 'utf8');
  const js = stripTypeScriptTypes(code, { mode: 'strip' }).replace(
    /(\bfrom\s+['"])(\.[^'"]*?)\.ts(['"])/g,
    '$1$2.js$3',
  );
  writeFileSync(join(playerOut, entry.replace(/\.ts$/, '.js')), js);
  playerFiles++;
}

const bodyCount = [...bodyFrames.values()].reduce((n, f) => n + f.length, 0);
const faceCount = [...faceFrames.values()].reduce((n, f) => n + f.length, 0);
console.log(
  `bozo-sheet.png  ${SHEET_W}x${SHEET_H}\n` +
    `  ${bodyFrames.size} animations / ${bodyCount} body frames\n` +
    `  ${faceFrames.size} expressions / ${faceCount} face frames\n` +
    `  ${bodyCount + faceCount} PNGs written to src/frames/\n` +
    `  ${playerFiles} player modules written to player/dist/`,
);

export type { AnimName, FaceName };
