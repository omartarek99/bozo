/** Shapes of dist/bozo-anims.json, shared by the desktop app and the website. */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface AnimFrame {
  rect: Rect;
  /** Milliseconds this frame is held at speed 1. */
  duration: number;
  /** Where the face layer goes, relative to the body frame's top-left. */
  faceOffset: Point;
}

export interface AnimDef {
  loop: boolean;
  /** Frame the loop returns to; lets an animation play an intro once. */
  loopFrom: number;
  note?: string;
  mirrorOf?: string;
  frames: AnimFrame[];
}

export interface FaceFrame {
  rect: Rect;
  duration: number;
}

export interface FaceDef {
  loop: boolean;
  frames: FaceFrame[];
}

export interface AtlasMeta {
  version: number;
  sheet: string;
  sheetW: number;
  sheetH: number;
  frameW: number;
  frameH: number;
  faceW: number;
  faceH: number;
  anchor: Point;
  palette: string;
  note: string;
}

export interface Atlas {
  meta: AtlasMeta;
  animations: Record<string, AnimDef>;
  faces: Record<string, FaceDef>;
}
