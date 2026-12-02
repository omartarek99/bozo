import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Grid } from '../../../packages/sprites/src/grid.ts';
import { ANIMATIONS } from '../../../packages/sprites/src/animations.ts';
import { drawBody, faceAnchor } from '../../../packages/sprites/src/parts.ts';
import { FACES } from '../../../packages/sprites/src/faces.ts';
import { encodePNG, hexToRgb } from '../../../packages/sprites/tools/png.ts';

const sprites = new URL('../../../packages/sprites/', import.meta.url);
const output = new URL('../public/', import.meta.url);
mkdirSync(new URL('sprites/', output), { recursive: true });
for (const name of ['bozo-anims.json', 'bozo-sheet.png']) {
  copyFileSync(new URL('dist/' + name, sprites), new URL('sprites/' + name, output));
}
copyFileSync(new URL('../../desktop/src-tauri/icons/64x64.png', import.meta.url), new URL('favicon.png', output));

const { colors } = JSON.parse(readFileSync(new URL('palette.json', sprites), 'utf8'));
const palette = Object.fromEntries(Object.entries(colors).map(([key, value]) => [key, [...hexToRgb(value.hex), 255]]));
function writeImage(grid, scale, name) {
  const width = grid.w * scale;
  const height = grid.h * scale;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = palette[grid.get(Math.floor(x / scale), Math.floor(y / scale))];
      if (color) rgba.set(color, (y * width + x) * 4);
    }
  }
  writeFileSync(new URL(name, output), encodePNG(width, height, rgba));
}

const pose = ANIMATIONS.wave.frames[1];
const robot = drawBody(pose);
const anchor = faceAnchor(pose);
robot.blit(Grid.fromRows(FACES.happy.frames[0]), anchor.x, anchor.y);
writeImage(robot, 1, 'bozo-wave.png');

// A 120×63 pixel composition at 10× for the 1200×630 social card.
const card = new Grid(120, 63, 'K');
card.hline(6, 6, 108, 'u');
card.hline(6, 55, 108, 'u');
card.hline(6, 6, 8, 'Y');
card.blit(robot, 62, 8);
const letters = {
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
};
for (const [index, letter] of [...'BOZO'].entries()) {
  letters[letter].forEach((row, y) => [...row].forEach((dot, x) => {
    if (dot === '1') card.fillRect(10 + index * 12 + x * 2, 24 + y * 2, 2, 2, 'T');
  }));
}
writeImage(card, 10, 'og.png');
console.log('Website art ready in', fileURLToPath(output));
