/**
 * Bozo's screen expressions, drawn as 16x10 pixel maps.
 *
 * This is the second sprite layer. It is composited over the dark screen inset
 * at the per-frame face anchor, so any expression combines with any body pose
 * (a happy face while walking, a sleepy face while sitting, and so on).
 *
 * 'Y' is the yellow pixel colour, 'y' its dark shade, '_' is transparent and
 * lets the screen show through.
 */

export const FACE_W = 16;
export const FACE_H = 10;

export interface FaceAnim {
  /** One entry per frame; each is FACE_H rows of FACE_W characters. */
  frames: readonly (readonly string[])[];
  /** Milliseconds per frame; one entry per frame. */
  durations: readonly number[];
  loop: boolean;
}

const f = (...rows: string[]): readonly string[] => rows;

/** A single-frame, non-looping expression. */
const still = (rows: readonly string[]): FaceAnim => ({
  frames: [rows],
  durations: [1000],
  loop: false,
});

// ---------------------------------------------------------------- the faces

const neutral = f(
  '________________',
  '________________',
  '____YY____YY____',
  '____YY____YY____',
  '____YY____YY____',
  '____YY____YY____',
  '____YY____YY____',
  '________________',
  '________________',
  '________________',
);

const happy = f(
  '________________',
  '________________',
  '___Y________Y___',
  '__Y_Y______Y_Y__',
  '_Y___Y____Y___Y_',
  '________________',
  '________________',
  '____Y______Y____',
  '_____YYYYYY_____',
  '________________',
);

const surprised = f(
  '________________',
  '___YYYY__YYYY___',
  '___Y__Y__Y__Y___',
  '___Y__Y__Y__Y___',
  '___Y__Y__Y__Y___',
  '___YYYY__YYYY___',
  '________________',
  '_____YYYYYY_____',
  '________________',
  '________________',
);

const sad = f(
  '________________',
  '__YYYYY__YYYYY__',
  '____Y______Y____',
  '____Y______Y____',
  '____Y______Y____',
  '____Y______Y____',
  '________________',
  '_____YYYYYY_____',
  '____Y______Y____',
  '________________',
);

const sleepy = f(
  '________________',
  '________________',
  '__YYYY____YYYY__',
  '____Y_______Y___',
  '___Y_______Y____',
  '__YYYY____YYYY__',
  '________________',
  '_____YYYYYY_____',
  '________________',
  '________________',
);

const squint = f(
  '________________',
  '________________',
  '___Y________Y___',
  '____Y______Y____',
  '_____Y____Y_____',
  '____Y______Y____',
  '___Y________Y___',
  '________________',
  '_____YYYYYY_____',
  '________________',
);

const angry = f(
  '________________',
  '__YY________YY__',
  '___YY______YY___',
  '____YYY__YYY____',
  '____YY____YY____',
  '____YY____YY____',
  '________________',
  '_____YYYYYY_____',
  '____Y______Y____',
  '________________',
);

const annoyed = f(
  '________________',
  '________________',
  '________________',
  '___YYYY__YYYY___',
  '___YYYY__YYYY___',
  '________________',
  '________________',
  '_____YYYYYY_____',
  '________________',
  '________________',
);

// Eyes raised, mouth pushed to one side: pondering.
const thinking = f(
  '________________',
  '____YY____YY____',
  '____YY____YY____',
  '____YY____YY____',
  '________________',
  '________________',
  '________________',
  '______YYY_______',
  '________________',
  '________________',
);

const excited = f(
  '________________',
  '_Y_____________Y',
  '___Y________Y___',
  '__Y_Y______Y_Y__',
  '_Y___Y____Y___Y_',
  '________________',
  '____YYYYYYYY____',
  '____Y______Y____',
  '_____YYYYYY_____',
  '________________',
);

/* ----------------------------------------------------------- animated sets */

const blink: FaceAnim = {
  frames: [
    f(
      '________________',
      '________________',
      '________________',
      '____YY____YY____',
      '____YY____YY____',
      '____YY____YY____',
      '________________',
      '________________',
      '________________',
      '________________',
    ),
    f(
      '________________',
      '________________',
      '________________',
      '________________',
      '____YY____YY____',
      '________________',
      '________________',
      '________________',
      '________________',
      '________________',
    ),
  ],
  durations: [70, 90],
  loop: false,
};

/** A scanning line sweeping down the screen, played while Claude is thinking. */
const loading: FaceAnim = {
  frames: [0, 1, 2, 3, 4, 5].map((i) => {
    const rows: string[] = [];
    for (let y = 0; y < FACE_H; y++) {
      if (y === i + 2) rows.push('_YYYYYYYYYYYYYY_');
      else if (y === i + 1) rows.push('__yyyyyyyyyyyy__');
      else rows.push('________________');
    }
    return rows as readonly string[];
  }),
  durations: [90, 90, 90, 90, 90, 160],
  loop: true,
};

/** Mouth flicker driven by speechSynthesis while Bozo is talking. */
const talk: FaceAnim = {
  frames: [
    f(
      '________________',
      '________________',
      '____YY____YY____',
      '____YY____YY____',
      '____YY____YY____',
      '____YY____YY____',
      '________________',
      '_____YYYY_______',
      '________________',
      '________________',
    ),
    f(
      '________________',
      '________________',
      '____YY____YY____',
      '____YY____YY____',
      '____YY____YY____',
      '____YY____YY____',
      '________________',
      '_____YYYY_______',
      '_____Y__Y_______',
      '_____YYYY_______',
    ),
  ],
  durations: [110, 110],
  loop: true,
};

export const FACES = {
  neutral: still(neutral),
  happy: still(happy),
  surprised: still(surprised),
  sad: still(sad),
  sleepy: still(sleepy),
  squint: still(squint),
  angry: still(angry),
  annoyed: still(annoyed),
  thinking: still(thinking),
  excited: still(excited),
  blink,
  loading,
  talk,
} as const satisfies Record<string, FaceAnim>;

export type FaceName = keyof typeof FACES;

export const FACE_NAMES = Object.keys(FACES) as FaceName[];
