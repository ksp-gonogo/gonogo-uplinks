/** The cells of a height grid and the metres each holds, as the mod's `scansat.height` Topic carries them. */
export interface HeightAnswer {
  width: number;
  height: number;
  /** Base64 of signed 16-bit little-endian metres above the datum, a cell each, longitude cell times the grid's height plus latitude cell. */
  heights: string;
}

/** What a run sends the page to read a body's terrain heights. */
export interface HeightRequest {
  height: { body: string };
}

/**
 * A body's terrain as a grid of heights above its datum, in metres. Each cell
 * holds the height at its own corner: longitude cell `i` is at `i * 360 / width
 * - 180` degrees and latitude cell `j` at `j * 180 / height - 90` degrees.
 */
export class TerrainGrid {
  private readonly metres: Int16Array;

  constructor(
    private readonly width: number,
    private readonly height: number,
    metres: Int16Array,
  ) {
    this.metres = metres;
  }

  /** The grid a `scansat.height` payload's heights describe. */
  static fromAnswer(answer: HeightAnswer): TerrainGrid {
    const raw = atob(answer.heights);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new TerrainGrid(
      answer.width,
      answer.height,
      new Int16Array(bytes.buffer, 0, answer.width * answer.height),
    );
  }

  private cell(i: number, j: number): number {
    const wrapped = ((i % this.width) + this.width) % this.width;
    const clamped = Math.min(Math.max(j, 0), this.height - 1);
    return this.metres[wrapped * this.height + clamped];
  }

  /** The height of the highest ground in the grid, in metres above the datum. */
  highest(): number {
    let most = Number.NEGATIVE_INFINITY;
    for (const m of this.metres) if (m > most) most = m;
    return most;
  }

  /** The terrain height at a latitude and longitude in degrees, in metres above the datum, joined between the four nearest cells. */
  heightAt(lat: number, lon: number): number {
    const x = ((lon + 180) * this.width) / 360;
    const y = ((lat + 90) * this.height) / 180;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const low = this.cell(i, j) * (1 - fx) + this.cell(i + 1, j) * fx;
    const high = this.cell(i, j + 1) * (1 - fx) + this.cell(i + 1, j + 1) * fx;
    return low * (1 - fy) + high * fy;
  }
}
