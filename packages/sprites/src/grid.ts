/**
 * Tiny indexed-pixel canvas.
 *
 * Every pixel is a single palette character (see ../palette.json); '_' means
 * transparent. Working in characters rather than RGBA keeps the art diffable in
 * git and makes the palette the single source of truth for colour.
 */

export const TRANSPARENT = '_';

export class Grid {
  readonly w: number;
  readonly h: number;
  readonly data: string[];

  constructor(w: number, h: number, fill: string = TRANSPARENT) {
    this.w = w;
    this.h = h;
    this.data = new Array<string>(w * h).fill(fill);
  }

  /** Build a grid from an array of equal-length strings. */
  static fromRows(rows: readonly string[]): Grid {
    const h = rows.length;
    const w = h === 0 ? 0 : (rows[0] as string).length;
    const g = new Grid(w, h);
    for (let y = 0; y < h; y++) {
      const row = rows[y] as string;
      if (row.length !== w) {
        throw new Error(`Grid.fromRows: row ${y} has length ${row.length}, expected ${w}`);
      }
      for (let x = 0; x < w; x++) g.data[y * w + x] = row[x] as string;
    }
    return g;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  get(x: number, y: number): string {
    return this.inBounds(x, y) ? (this.data[y * this.w + x] as string) : TRANSPARENT;
  }

  /** Write a pixel, including transparent (use to erase). Out of bounds is a no-op. */
  set(x: number, y: number, c: string): void {
    if (this.inBounds(x, y)) this.data[y * this.w + x] = c;
  }

  /** Write a pixel unless the colour is transparent. */
  plot(x: number, y: number, c: string): void {
    if (c !== TRANSPARENT) this.set(x, y, c);
  }

  fillRect(x: number, y: number, w: number, h: number, c: string): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.plot(x + i, y + j, c);
  }

  hline(x: number, y: number, len: number, c: string): void {
    this.fillRect(x, y, len, 1, c);
  }

  vline(x: number, y: number, len: number, c: string): void {
    this.fillRect(x, y, 1, len, c);
  }

  /**
   * Filled rectangle with pixel-style rounded corners. A corner pixel is omitted
   * when dx + dy < radius, which gives the classic 1px / 2px pixel-art bevel.
   */
  roundRect(x: number, y: number, w: number, h: number, r: number, c: string): void {
    const rad = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const dx = Math.min(i, w - 1 - i);
        const dy = Math.min(j, h - 1 - j);
        if (dx + dy < rad) continue;
        this.plot(x + i, y + j, c);
      }
    }
  }

  /** Rounded rectangle with a 1px outline: outline drawn full size, fill inset by 1. */
  panel(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string,
    outline: string,
  ): void {
    this.roundRect(x, y, w, h, r, outline);
    this.roundRect(x + 1, y + 1, w - 2, h - 2, Math.max(0, r - 1), fill);
  }

  /** Copy another grid on top of this one, skipping its transparent pixels. */
  blit(src: Grid, dx: number, dy: number): void {
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        const c = src.get(x, y);
        if (c !== TRANSPARENT) this.set(dx + x, dy + y, c);
      }
    }
  }

  mirrored(): Grid {
    const out = new Grid(this.w, this.h);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) out.set(this.w - 1 - x, y, this.get(x, y));
    }
    return out;
  }

  translated(dx: number, dy: number): Grid {
    const out = new Grid(this.w, this.h);
    out.blit(this, dx, dy);
    return out;
  }

  /** Tight bounding box of non-transparent pixels, or null when fully empty. */
  bounds(): { x: number; y: number; w: number; h: number } | null {
    let minX = this.w;
    let minY = this.h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y) === TRANSPARENT) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  clone(): Grid {
    const out = new Grid(this.w, this.h);
    for (let i = 0; i < this.data.length; i++) out.data[i] = this.data[i] as string;
    return out;
  }

  /** Human-readable dump, handy in tests. */
  toString(): string {
    const rows: string[] = [];
    for (let y = 0; y < this.h; y++) {
      rows.push(this.data.slice(y * this.w, (y + 1) * this.w).join(''));
    }
    return rows.join('\n');
  }
}
