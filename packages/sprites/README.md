# @bozo/sprites

Single source of truth for Bozo's art. The desktop pet and the website both
render from this package, so Bozo looks and moves the same everywhere.

## Layout

```
palette.json          15 colours sampled from the character sheet
src/grid.ts           indexed-pixel canvas (one palette char per pixel)
src/parts.ts          Bozo drawn from parts: antenna, head, ears, torso, arms, treads
src/faces.ts          13 screen expressions as 16x10 pixel maps
src/animations.ts     the §4 animation table, as data
src/atlas.test.ts     data invariants (node --test)
src/frames/*.png      generated per-frame exports
tools/pack.ts         build: frames -> atlas + manifest + browser player
tools/png.ts          dependency-free RGBA PNG encoder
tools/contact.ts      zoomed contact sheets for reviewing art without a browser
tools/serve.ts        static server for preview.html
player/               the shared TS sprite player
dist/bozo-sheet.png   packed atlas
dist/bozo-anims.json  frame rects, durations, anchors, face anchors
preview.html          plays every animation and expression
```

## Commands

```powershell
node tools/pack.ts
```

```powershell
node --test src/atlas.test.ts
```

```powershell
node tools/serve.ts
```

Then open <http://localhost:5174/>.

## How the art is built

Frames are **composed from parts**, not hand-drawn one by one. `drawBody()`
takes a pose description (arm poses, tread phase, bob offset, glow level) and
assembles the character; `src/animations.ts` is then just a list of those
descriptions. Adding a frame cannot put Bozo off-model, and a change to the
chest light applies to all 65 frames at once.

Colour lives only in `palette.json`. The pixel sources store palette *keys*, so
the art stays diffable in git and recolouring is a one-file change.

## Two layers

Every frame is a **body** (pose) plus a **face** (screen expression) drawn on
top at that frame's `faceOffset`. Any expression combines with any pose — a
happy face while walking, a sleepy face while sitting. The test suite asserts
that the face anchor always lands on screen pixels, so an expression can never
float off the head.

## Using the player

```ts
import { loadBozo } from '@bozo/sprites';

const bozo = await loadBozo({ canvas, basePath: '/sprites', scale: 3 });
bozo.setFace('happy');
bozo.setAnimation('wave', { onComplete: () => bozo.setAnimation('idle') });
bozo.setSpeed(bpm / 120);   // beat-synced dancing
bozo.hitTest(x, y);         // per-pixel alpha, for desktop click-through
```

Rendering is nearest-neighbour at integer scale only — `imageSmoothingEnabled`
is off and positions are whole pixels, so nothing ever blurs.

`preview.html` loads the player from `player/dist/`, which `tools/pack.ts`
produces from the TypeScript source using Node's built-in type stripper. There
is no bundler and no dependency anywhere in this package.

## Reference

Redrawn from `reference/character-sheet.jpg`. The "K-95" label on that sheet is
a model-number easter egg for the website and the About screen only; the
character's name is Bozo.
