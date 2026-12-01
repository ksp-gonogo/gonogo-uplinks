import { describe, expect, it } from "vitest";
import { coefficients } from "./farModel.js";
import recorded from "./recorded-capsule-table.json" with { type: "json" };
import { decodeTable } from "./tableData.js";

/*
 * A table the Uplink published from FAR on the Deck before the wind axes
 * kept the sign of cos(alpha), kept as evidence of what the defect did. It is
 * read through the model's own decoding and lookup at each node, with no pitch
 * command and no density increment, so the base block alone answers.
 */
const table = decodeTable({
  ...recorded,
  partIds: [],
  commandAxis: [],
  densityAxis: [1],
  pitch: "",
  densityIncrement: "",
  holdOutError: 0,
});
const A = recorded.angleOfAttackAxis;
const B = recorded.sideslipAxis;
const M = recorded.machAxis;
const entry = (a: number, b: number, m: number, k: number) =>
  coefficients(table, A[a], B[b], M[m], 0, 1)[k] as number;
const rad = (d: number) => (d * Math.PI) / 180;

const nose = [recorded.noseAxis.x, recorded.noseAxis.y, recorded.noseAxis.z];
const right = [recorded.rightAxis.x, recorded.rightAxis.y, recorded.rightAxis.z];
const down = [-recorded.upAxis.x, -recorded.upAxis.y, -recorded.upAxis.z];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The craft's velocity direction for the angles, with the cosine of alpha kept (`true`) or its sign lost. */
function direction(alpha: number, beta: number, signed: boolean): number[] {
  const sa = Math.sin(rad(alpha));
  const ca = signed ? Math.cos(rad(alpha)) : Math.sqrt(1 - sa * sa);
  const cb = Math.cos(rad(beta));
  return [0, 1, 2].map(
    (i) => nose[i] * ca * cb + right[i] * Math.sin(rad(beta)) + down[i] * sa * cb,
  );
}

describe("the table recorded before the wind axes kept the sign of cos(alpha)", () => {
  it("holds the same forces at an angle past 90 degrees as at its supplement", () => {
    const at = (alpha: number) => A.indexOf(alpha);
    for (const [past, supplement] of [
      [120, 60],
      [150, 30],
      [180, 0],
      [-120, -60],
      [-150, -30],
    ])
      for (let b = 0; b < B.length; b++)
        for (let m = 0; m < M.length; m++)
          for (let k = 0; k < 6; k++)
            expect(entry(at(past), b, m, k)).toBe(entry(at(supplement), b, m, k));
  });

  it("pushes the craft along its own velocity at some angles past 90 degrees, which no air does", () => {
    let wrong = 0;
    for (let a = 0; a < A.length; a++)
      for (let b = 0; b < B.length; b++) {
        const v = direction(A[a], B[b], true);
        for (let m = 0; m < M.length; m++) {
          const f = [0, 1, 2].map((k) => entry(a, b, m, k));
          const along = dot(f, v);
          if (Math.abs(A[a]) <= 90) expect(along).toBeLessThanOrEqual(1e-4);
          else if (along > 1e-3 * Math.hypot(f[0], f[1], f[2])) wrong++;
        }
      }
    expect(wrong).toBe(174);
  });

  it("gives a drag that opposes the velocity at every node once the force is read against the folded direction it was built from", () => {
    for (let a = 0; a < A.length; a++)
      for (let b = 0; b < B.length; b++) {
        const folded = direction(A[a], B[b], false);
        for (let m = 0; m < M.length; m++) {
          const f = [0, 1, 2].map((k) => entry(a, b, m, k));
          expect(dot(f, folded)).toBeLessThanOrEqual(1e-4);
        }
      }
  });

  it("is smooth almost everywhere and breaks at a few angles, which is where its worst hold-out error comes from", () => {
    const b = B.indexOf(0);
    const peak = [0, 1, 2, 3, 4, 5].map((k) => {
      let top = 0;
      for (let a = 0; a < A.length; a++)
        for (let m = 0; m < M.length; m++) top = Math.max(top, Math.abs(entry(a, b, m, k)));
      return top;
    });
    /* Each interior node against the straight line through its two neighbours, as a share of the component's peak. */
    const misses: number[] = [];
    const worst = { at: 0, miss: 0 };
    for (let a = 1; a < A.length - 1; a++) {
      const t = (A[a] - A[a - 1]) / (A[a + 1] - A[a - 1]);
      for (let m = 0; m < M.length; m++)
        for (let k = 0; k < 6; k++) {
          if (peak[k] === 0) continue;
          const line = entry(a - 1, b, m, k) * (1 - t) + entry(a + 1, b, m, k) * t;
          const miss = Math.abs(line - entry(a, b, m, k)) / peak[k];
          misses.push(miss);
          if (miss > worst.miss) Object.assign(worst, { at: A[a], miss });
        }
    }
    misses.sort((x, y) => x - y);
    expect(misses[Math.floor(misses.length / 2)]).toBeLessThan(1e-2);
    expect(worst.miss).toBeGreaterThan(0.4);
    expect(Math.abs(worst.at)).toBeGreaterThan(20);
  });
});
