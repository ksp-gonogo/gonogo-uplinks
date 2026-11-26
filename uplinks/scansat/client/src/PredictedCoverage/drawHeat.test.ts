import { GRID_HEIGHT, GRID_WIDTH } from "../Planning/scanModel.js";
import { HELD, type ScannerHeat } from "./accumulate.js";
import {
  cellOpacity,
  drawHeat,
  familyOf,
  HELD_KEEPS,
  BEST_HEIGHT_DOTS,
  dotOpacity,
  SHARE_OPACITY,
} from "./drawHeat.js";

const cells = GRID_WIDTH * GRID_HEIGHT;
const scanner = { id: "r", types: 1, fov: 3, minAlt: 0, maxAlt: 1, bestAlt: 1, requireLight: false };
const heat = (): ScannerHeat => ({
  scanner,
  weak: new Float32Array(cells),
  strong: new Float32Array(cells),
  maybe: new Float32Array(cells),
  held: new Uint8Array(cells),
  lightKnown: true,
});
const cell = (lon: number, lat: number) => (lon + 180) * GRID_HEIGHT + (lat + 90);

describe("how strongly a cell is drawn", () => {
  it("counts the share of runs whose steps are not known as drawn, not as none", () => {
    const h = heat();
    h.maybe[0] = 1;
    expect(cellOpacity(h, 0)).toBeCloseTo(SHARE_OPACITY);
  });

  it("is the share of runs that cover the cell on one scale, whatever height they fly at", () => {
    const h = heat();
    h.weak[0] = 1;
    h.strong[1] = 1;
    h.strong[2] = 0.5;
    h.weak[3] = 0.5;
    h.strong[3] = 0.5;
    expect(cellOpacity(h, 0)).toBeCloseTo(SHARE_OPACITY);
    expect(cellOpacity(h, 1)).toBeCloseTo(SHARE_OPACITY);
    expect(cellOpacity(h, 2)).toBeCloseTo(SHARE_OPACITY / 2);
    expect(cellOpacity(h, 3)).toBeCloseTo(SHARE_OPACITY);
  });

  it("puts dots only on the share of runs at or above the best height", () => {
    const h = heat();
    h.weak[0] = 1;
    h.strong[1] = 1;
    h.strong[2] = 0.5;
    h.weak[2] = 0.5;
    expect(dotOpacity(h, 0)).toBe(0);
    expect(dotOpacity(h, 1)).toBeCloseTo(BEST_HEIGHT_DOTS);
    expect(dotOpacity(h, 2)).toBeCloseTo(BEST_HEIGHT_DOTS / 2);
  });

  it("falls to a fraction of itself where the save already holds the cell, and not where it is not known", () => {
    const h = heat();
    h.strong[0] = 1;
    h.held[0] = HELD.yes;
    h.strong[1] = 1;
    h.held[1] = HELD.unknown;
    expect(cellOpacity(h, 0)).toBeCloseTo(SHARE_OPACITY * HELD_KEEPS);
    expect(cellOpacity(h, 1)).toBeCloseTo(SHARE_OPACITY);
  });
});

describe("the family of a scanner", () => {
  it("is biome for anything that takes biomes, then altimetry, anomalies and resources", () => {
    expect(familyOf(12)).toBe("biome");
    expect(familyOf(1)).toBe("altimetry");
    expect(familyOf(2)).toBe("altimetry");
    expect(familyOf(16)).toBe("anomaly");
    expect(familyOf(256)).toBe("resources");
  });
});

describe("drawing the heat", () => {
  /** A plain map 720 px wide for the whole world and 360 px high, 2 px a degree. */
  const project = (lat: number, lon: number) => ({ x: (lon + 180) * 2, y: (90 - lat) * 2 });
  const record = () => {
    const rects: { x: number; y: number; w: number; h: number; style: unknown; alpha: number }[] = [];
    const ctx = {
      fillStyle: "" as string | CanvasGradient | CanvasPattern,
      globalAlpha: 1,
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      fillRect(x: number, y: number, w: number, h: number) {
        rects.push({ x, y, w, h, style: this.fillStyle, alpha: this.globalAlpha });
      },
    };
    return { ctx, rects };
  };
  const drawing = { width: 720, height: 360, repeatWidth: 720, project, hatch: () => "HATCH", dots: () => "DOTS" };

  it("paints black over the layer, then one square a degree for each cell that has heat, in its family's colour", () => {
    const { ctx, rects } = record();
    const h = heat();
    h.strong[cell(10, 0)] = 1;
    drawHeat(ctx, [h], drawing);
    expect(rects[0]).toMatchObject({ x: 0, y: 0, w: 720, h: 360, style: "#000" });
    expect(rects).toHaveLength(3);
    expect(rects[1]).toMatchObject({ style: "rgb(74, 163, 255)", alpha: SHARE_OPACITY });
    expect(rects[2]).toMatchObject({ style: "DOTS", alpha: BEST_HEIGHT_DOTS });
    expect(rects[1]?.x).toBeCloseTo(380);
    expect(rects[1]?.w).toBeCloseTo(2, 5);
  });

  it("draws a cell again in each repeat of the world that reaches the layer, and in none that does not", () => {
    const h = heat();
    h.strong[cell(10, 0)] = 1;
    const wide = record();
    // The cell sits at x 380; the next repeat of it is at 1100.
    drawHeat(wide.ctx, [h], { ...drawing, width: 1400 });
    expect(wide.rects.slice(1).filter((r) => r.style !== "DOTS").map((r) => Math.round(r.x))).toEqual([380, 1100]);
    const narrow = record();
    drawHeat(narrow.ctx, [h], { ...drawing, width: 1100 });
    expect(narrow.rects.slice(1).filter((r) => r.style !== "DOTS").map((r) => Math.round(r.x))).toEqual([380]);
  });

  it("hatches a cell whose coverage is not known, a little stronger", () => {
    const { ctx, rects } = record();
    const h = heat();
    h.strong[cell(10, 0)] = 1;
    h.held[cell(10, 0)] = HELD.unknown;
    drawHeat(ctx, [h], drawing);
    expect(rects[1]?.style).toBe("HATCH");
    expect(rects[1]?.alpha).toBeCloseTo(Math.min(1, SHARE_OPACITY * 1.6));
    expect(rects.some((r) => r.style === "DOTS")).toBe(false);
  });

  it("draws nothing for a layer with no width to repeat across", () => {
    const { ctx, rects } = record();
    drawHeat(ctx, [heat()], { ...drawing, repeatWidth: 0 });
    expect(rects).toHaveLength(1);
  });
});

describe("cutting cells at device pixels", () => {
  const project = (lat: number, lon: number) => ({ x: (lon + 180) * 2.7, y: (90 - lat) * 1.8 });
  it("meets neighbouring cells edge to edge, with no overlap, at the screen's pixel ratio", () => {
    const rects: { x: number; w: number }[] = [];
    const ctx = {
      fillStyle: "" as string | CanvasGradient | CanvasPattern,
      globalAlpha: 1,
      globalCompositeOperation: "source-over" as GlobalCompositeOperation,
      fillRect(x: number, _y: number, w: number) {
        rects.push({ x, w });
      },
    };
    const h = heat();
    for (let lon = 0; lon < 4; lon++) h.strong[(lon + 180) * GRID_HEIGHT + 90] = 1;
    drawHeat(ctx, [h], {
      width: 972,
      height: 324,
      repeatWidth: 972,
      project,
      pixelRatio: 2,
      hatch: () => "HATCH",
      dots: () => "DOTS",
    });
    const solid = rects.slice(1).filter((_, i) => i % 2 === 0);
    for (let i = 1; i < solid.length; i++) {
      const before = solid[i - 1] as { x: number; w: number };
      const here = solid[i] as { x: number; w: number };
      expect(before.x + before.w).toBeCloseTo(here.x, 9);
    }
    for (const r of solid) {
      expect(r.x * 2).toBeCloseTo(Math.round(r.x * 2), 9);
      expect(r.w * 2).toBeCloseTo(Math.round(r.w * 2), 9);
    }
  });
});
