/**
 * Sprite data invariants.
 *
 * Run: node --test src/atlas.test.ts
 *
 * Uses the built-in node:test runner rather than Vitest: this package has no
 * dependencies and is built with plain `node`, so adding a test runner just for
 * it would be the only install in the chain. The app packages use Vitest.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ANIMATIONS, ANIM_NAMES } from './animations.ts';
import { FACES, FACE_NAMES, FACE_W, FACE_H } from './faces.ts';
import { drawBody, faceAnchor, FRAME_W, FRAME_H, SCREEN } from './parts.ts';
import { Grid } from './grid.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const palette = JSON.parse(readFileSync(join(pkgRoot, 'palette.json'), 'utf8')) as {
  colors: Record<string, { hex: string }>;
};

test('the spec\'s animation table is fully present', () => {
  // BOZO_SPEC.md §4.
  const required = [
    'idle', 'walk_right', 'walk_left', 'wave', 'sit', 'jump', 'point', 'think',
    'sleep', 'pickup', 'dance', 'listen', 'drag', 'fall_land', 'talk',
  ];
  for (const name of required) assert.ok(ANIM_NAMES.includes(name as never), `missing ${name}`);
});

test('the spec\'s expression list is fully present', () => {
  // BOZO_SPEC.md §4.
  const required = [
    'neutral', 'happy', 'surprised', 'sad', 'sleepy', 'squint', 'angry',
    'annoyed', 'thinking', 'blink', 'loading',
  ];
  for (const name of required) assert.ok(FACE_NAMES.includes(name as never), `missing ${name}`);
});

test('every emotion the AI can return maps to a face', () => {
  // BOZO_SPEC.md §5.4 structured reply.
  const emotions = [
    'happy', 'surprised', 'sad', 'sleepy', 'angry', 'annoyed', 'thinking',
    'neutral', 'excited',
  ];
  for (const e of emotions) assert.ok(e in FACES, `no face for emotion '${e}'`);
});

test('frame counts from the spec table hold', () => {
  const expected: Record<string, number> = {
    idle: 4, walk_right: 6, walk_left: 6, wave: 4, jump: 5, point: 3,
    think: 4, pickup: 6, dance: 8, drag: 2, fall_land: 3, talk: 2,
  };
  for (const [name, count] of Object.entries(expected)) {
    const anim = ANIMATIONS[name as keyof typeof ANIMATIONS];
    assert.equal(anim.frames.length, count, `${name} should have ${count} frames`);
  }
});

test('every animation has one duration per frame, all positive', () => {
  for (const name of ANIM_NAMES) {
    const anim = ANIMATIONS[name];
    assert.equal(
      anim.durations.length,
      anim.frames.length,
      `${name}: ${anim.durations.length} durations for ${anim.frames.length} frames`,
    );
    for (const d of anim.durations) assert.ok(d > 0, `${name} has a non-positive duration`);
  }
});

test('loopFrom stays inside the frame list', () => {
  for (const name of ANIM_NAMES) {
    const anim = ANIMATIONS[name];
    if (anim.loopFrom === undefined) continue;
    assert.ok(
      anim.loopFrom >= 0 && anim.loopFrom < anim.frames.length,
      `${name}: loopFrom ${anim.loopFrom} is out of range`,
    );
  }
});

test('every face frame is exactly FACE_W x FACE_H', () => {
  for (const name of FACE_NAMES) {
    const face = FACES[name];
    assert.equal(face.durations.length, face.frames.length, `${name}: duration count`);
    face.frames.forEach((rows, i) => {
      assert.equal(rows.length, FACE_H, `${name} frame ${i}: ${rows.length} rows`);
      rows.forEach((row, y) => {
        assert.equal(row.length, FACE_W, `${name} frame ${i} row ${y}: ${row.length} chars`);
      });
    });
  }
});

test('every drawn pixel has a palette colour', () => {
  const known = new Set(Object.keys(palette.colors));
  for (const name of ANIM_NAMES) {
    for (const [i, opts] of ANIMATIONS[name].frames.entries()) {
      const g = drawBody(opts);
      for (const c of g.data) {
        if (c === '_') continue;
        assert.ok(known.has(c), `${name} frame ${i} uses unknown colour '${c}'`);
      }
    }
  }
  for (const name of FACE_NAMES) {
    for (const [i, rows] of FACES[name].frames.entries()) {
      for (const c of rows.join('')) {
        if (c === '_') continue;
        assert.ok(known.has(c), `face ${name} frame ${i} uses unknown colour '${c}'`);
      }
    }
  }
});

test('the palette stays within the 12-16 colour budget', () => {
  // BOZO_SPEC.md §4: "about 12-16 colors".
  const n = Object.keys(palette.colors).length;
  assert.ok(n >= 12 && n <= 16, `palette has ${n} colours`);
});

test('no frame is empty, and none overflows the 48x48 frame', () => {
  for (const name of ANIM_NAMES) {
    for (const [i, opts] of ANIMATIONS[name].frames.entries()) {
      const g = drawBody(opts);
      const b = g.bounds();
      assert.ok(b, `${name} frame ${i} is empty`);
      assert.ok(b.x >= 0 && b.y >= 0, `${name} frame ${i} starts off-frame`);
      assert.ok(
        b.x + b.w <= FRAME_W && b.y + b.h <= FRAME_H,
        `${name} frame ${i} overflows the frame`,
      );
    }
  }
});

test('the face always lands on the screen inset, never off the head', () => {
  for (const name of ANIM_NAMES) {
    for (const [i, opts] of ANIMATIONS[name].frames.entries()) {
      const a = faceAnchor(opts);
      assert.ok(a.x >= 0 && a.y >= 0, `${name} frame ${i}: face anchor is negative`);
      assert.ok(
        a.x + FACE_W <= FRAME_W && a.y + FACE_H <= FRAME_H,
        `${name} frame ${i}: face anchor pushes the face off-frame`,
      );

      // The body must actually have screen pixels where the face will be drawn,
      // otherwise the expression would float in mid-air.
      const g = drawBody(opts);
      assert.equal(
        g.get(a.x + 1, a.y + 1),
        'S',
        `${name} frame ${i}: no screen under the face anchor`,
      );
    }
  }
});

test('mirrored animations keep the same frame and duration count', () => {
  for (const name of ANIM_NAMES) {
    const anim = ANIMATIONS[name];
    if (!anim.mirrorOf) continue;
    const source = ANIMATIONS[anim.mirrorOf as keyof typeof ANIMATIONS];
    assert.ok(source, `${name} mirrors unknown animation '${anim.mirrorOf}'`);
    assert.equal(anim.frames.length, source.frames.length, `${name}: frame count`);
  }
});

test('Grid mirroring is an involution', () => {
  const g = drawBody({ armR: 'wave' as never });
  const twice = g.mirrored().mirrored();
  assert.equal(twice.toString(), g.toString());
});

test('the screen inset matches the face layer size', () => {
  assert.equal(SCREEN.w, FACE_W);
  assert.equal(SCREEN.h, FACE_H);
});

test('Grid.fromRows rejects ragged input', () => {
  assert.throws(() => Grid.fromRows(['aa', 'a']));
});
