import { TerrainGrid } from "./terrain.js";

/** A 4 by 2 grid whose cells hold their own index times 100, in the mod's longitude-major order. */
function grid(): TerrainGrid {
  const cells = Int16Array.from({ length: 8 }, (_, i) => i * 100);
  return new TerrainGrid(4, 2, cells);
}

describe("a terrain grid", () => {
  it("holds a cell's height at the cell's own corner", () => {
    /* Cell (1, 0) is at longitude -90, latitude -90 and holds index 2. */
    expect(grid().heightAt(-90, -90)).toBe(200);
  });

  it("joins the four nearest cells between corners", () => {
    /* Halfway between cells (0, 0) and (1, 0) in longitude: indices 0 and 2. */
    expect(grid().heightAt(-90, -135)).toBeCloseTo(100, 6);
    /* Halfway up between cells (0, 0) and (0, 1): indices 0 and 1. */
    expect(grid().heightAt(-45, -180)).toBeCloseTo(50, 6);
  });

  it("wraps over the date line", () => {
    /* Past the last longitude cell the next one is the first. */
    const wrapped = grid().heightAt(-90, 175);
    expect(wrapped).toBeGreaterThan(0);
    expect(wrapped).toBeLessThan(700);
  });

  it("holds the last latitude row to the pole", () => {
    expect(grid().heightAt(90, -180)).toBe(100);
  });

  it("reads the mod's base64 little-endian heights", () => {
    const cells = Int16Array.from([1000, -250, 7, 8]);
    const heights = btoa(String.fromCharCode(...new Uint8Array(cells.buffer)));
    const read = TerrainGrid.fromAnswer({ width: 2, height: 2, heights });
    expect(read.heightAt(-90, -180)).toBe(1000);
    expect(read.heightAt(0, -180)).toBe(-250);
  });
});
