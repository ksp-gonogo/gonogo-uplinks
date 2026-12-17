import { describe, expect, it, vi } from "vitest";
import { blend, type Column, pack } from "./pack.js";

type State = { t: number } & Record<string, unknown>;

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/* A column's value at each key state, as SimPacking's Column reads it. */
function read({ n, names, text, scale }: Column, keys: number): unknown[] {
  let at = 0;
  const series = Array.from({ length: names?.length ?? n ?? 1 }, () => {
    const seen: bigint[] = [];
    for (let i = 0; i < keys; i++) {
      let off = 0n;
      let digit: number;
      let shift = 0n;
      do {
        digit = DIGITS.indexOf(text[at++]);
        off |= BigInt(digit & 31) << shift;
        shift += 5n;
      } while (digit > 31);
      const [c, b, a] = [seen[i - 3] ?? 0n, seen[i - 2] ?? 0n, seen[i - 1] ?? 0n];
      const expected = i > 2 ? 3n * (a - b) + c : i === 2 ? 2n * a - b : a;
      seen.push(BigInt.asIntN(64, expected + ((off >> 1n) ^ -(off & 1n))));
    }
    return scale === undefined ? [...new Float64Array(new BigInt64Array(seen).buffer)] : seen.map((k) => Number(k) / 2 ** scale);
  });
  expect(at).toBe(text.length);
  return Array.from({ length: keys }, (_, i) =>
    names ? Object.fromEntries(names.map((name, j) => [name, series[j][i]])) : n ? series.map((s) => s[i]) : series[0][i],
  );
}

/* The game's reading of a packed review, as SimPacking.Unpack does it. */
function unpack(
  packed: ReturnType<typeof pack>["packed"],
  last: Record<string, unknown> | undefined,
): State[] {
  let before = last;
  const columns = (packed.columns ?? []).map((c) => ({ field: c.field, values: read(c, packed.states.length) }));
  const keys = packed.states.map((key, i) => {
    const full: Record<string, unknown> = { ...(before ?? {}) };
    for (const k of (key.unset as string[] | undefined) ?? []) delete full[k];
    for (const [k, v] of Object.entries(key)) if (k !== "unset") full[k] = v;
    for (const { field, values } of columns) full[field] = values[i];
    before = full;
    return full;
  });
  const times = packed.ticks.flatMap(([first, step, count]) =>
    Array.from({ length: count }, (_, i) => first + i * step),
  );
  return times.map((time, i) => {
    let k = 0;
    while (k < packed.at.length - 1 && packed.at[k + 1] <= i) k++;
    if (packed.at[k] === i) return keys[k] as State;
    const t0 = times[packed.at[k]];
    const t1 = times[packed.at[k + 1]];
    return blend(keys[k], keys[k + 1], (time - t0) / (t1 - t0)) as State;
  });
}

/* A powered climb: altitude curving up, fuel draining, a stage at 3 s and a program started at 1 s. */
const climb = (n: number, from = 0): State[] =>
  Array.from({ length: n }, (_, i) => {
    const t = from + i * 0.02;
    return {
      t,
      status: t < 0.5 ? "PRELAUNCH" : "FLYING",
      stage: t < 3 ? 3 : 2,
      altitude: 72 + 4 * t * t,
      position: [600_072 + 4 * t * t, 175 * t, 0],
      stageResources: { SolidFuel: Math.max(0, 300 - 20 * t) },
      ...(Math.abs(t - 1) < 1e-9 ? { start: { cpu: "flight", file: "a.ks", args: [] } } : {}),
    };
  });

describe("a review's ticks packed for the kOS simulation", () => {
  it("unpacks to every tick within a few parts per million, with each one-off field on its own tick", () => {
    const states = climb(300);
    const { packed } = pack(states, undefined);
    const ticks = unpack(packed, undefined);

    expect(ticks).toHaveLength(states.length);
    expect(packed.states.length).toBeLessThan(states.length);
    states.forEach((s, i) => {
      const got = ticks[i];
      expect(got.status).toBe(s.status);
      expect(got.stage).toBe(s.stage);
      expect("start" in got).toBe("start" in s);
      expect(got.altitude as number).toBeCloseTo(s.altitude as number, 2);
      expect(got.t).toBeCloseTo(s.t, 6);
    });
  });

  it("writes each key against the session's last, and unsets what it no longer has", () => {
    const first = pack(climb(60), undefined);
    const second = pack(climb(60, 1.2), first.last);

    expect(second.packed.states[0]).not.toHaveProperty("status");
    expect(unpack(second.packed, first.last)[0]).toMatchObject({ status: "FLYING", stage: 3 });
    const startKey = first.packed.states.findIndex((k) => "start" in k);
    expect(first.packed.states[startKey + 1].unset).toEqual(["start"]);
  });

  it("tells which fields changed since the last key without writing them out", () => {
    const written = vi.spyOn(JSON, "stringify");
    try {
      pack(climb(300), undefined);
      expect(written).not.toHaveBeenCalled();
    } finally {
      written.mockRestore();
    }
  });
});

/* Numbers of every size and sign, which no curve runs through. */
const ROUGH = [0, -1.5, 1e308, -1e308, 5e-324, 0.1, 0.7, 0.30000000000000004, 600072.123456789, -74.55768051024455];
/* What the game's SimPackingTests reads the same numbers back from. */
const ROUGH_COLUMNS: Column[] = [{"field":"t","text":"Aggggggggggw_H__________n_Hggggggggggk_HggggggggggE__________BggggggggggCAA_________f"},{"field":"altitude","text":"A__________jgI_17wi6jjmjH_zo-6r45z5t_H9_________7_Hxyq7x66_4shiIpw3oqsv2mj08P-smz5smz5sm9H0m92m_hkglxGw2lpl_7stu_xP"},{"field":"position","n":3,"text":"A__________jgI_17wi6jjmjH_zo-6r45z5t_H9_________7_Hxyq7x66_4shiIpw3oqsv2mj08P-smz5smz5sm9H0m92m_hkglxGw2lpl_7stu_xPAgggggggggg4_H__________v_Hggggggggggs_HggggggggggE__________BggggggggggCAA_________fAgggggggggg8_Hgqkv9l88584_Pgs3hl0nmsmygI9_________7_Hxyq7x66_4shiIpw3oqsv2mj08P-smz5smz5sm9H0m92m_hkglxGw2lpl_7stu_xP"},{"field":"stageResources","names":["LiquidFuel","Oxidizer"],"text":"A05smz5smz58-Hz5smz5smz50-Hoz5smz5smzx-Hkz5smz5smzBoz5smz5smzBjz5smz5smzBiz5smz5smzBCAA__________jgI_17wi6jjmjH_zo-6r45z5t_H9_________7_Hxyq7x66_4shiIpw3oqsv2mj08P-smz5smz5sm9H0m92m_hkglxGw2lpl_7stu_xP"}];

describe("a review rounded to a power of two", () => {
  const states = [0, 1, 2, 3].map((i) => ({ t: i * 0.02, altitude: 100.123456789 + i * i, position: [1 / 3, -2 / 3, 1e300], status: "FLYING", nothing: null }));

  it("holds every finite number as a multiple of it and leaves the rest as they are", () => {
    const { packed } = pack(states, undefined, false, 20);
    const first = packed.states[0] as Record<string, unknown>;
    for (const v of [first.altitude, ...(first.position as number[]).slice(0, 2)]) expect((v as number) * 2 ** 20).toBe(Math.round((v as number) * 2 ** 20));
    expect((first.position as number[])[2]).toBe(1e300);
    expect(first.status).toBe("FLYING");
    expect(first.nothing).toBeNull();
  });

  it("moves no number by more than half of it", () => {
    const first = pack(states, undefined, false, 20).packed.states[0] as Record<string, number>;
    expect(Math.abs(first.altitude - states[0].altitude)).toBeLessThanOrEqual(2 ** -21);
  });

  it("is the same as an unrounded pack when no rounding is asked", () => {
    expect(pack(states, undefined, false)).toEqual(pack(states, undefined, false, undefined));
    expect(JSON.stringify(pack(states, undefined, false))).toContain("100.123456789");
  });
});

describe("a rounded review written as columns", () => {
  const states = climb(300).map((s, i) => ({ ...s, verticalSpeed: Math.sin(i) * 1e3, pressure: Math.exp(-i / 7) }));

  it("counts the numbers in 2^-n, except the time, and reads back as the rounded keys", () => {
    const rounded = pack(states, undefined, false, 20);
    const { packed } = pack(states, undefined, true, 20);
    const scaled = new Map((packed.columns ?? []).map((c) => [c.field, c.scale]));

    expect(scaled.get("altitude")).toBe(20);
    expect(scaled.get("position")).toBe(20);
    expect(scaled.get("t")).toBeUndefined();
    expect(unpack(packed, undefined)).toEqual(unpack(rounded.packed, undefined));
  });

  it("is smaller than the same review unrounded", () => {
    const curve = Array.from({ length: 300 }, (_, i) => ({
      t: i * 0.02,
      altitude: 72.14430487446953 + 1234.5678 * Math.sin(i / 40) + i * 0.3333333,
      position: [600072.123456789 * Math.cos(i / 900), 600072.123456789 * Math.sin(i / 900), -1018.0793143503837 + i * 0.1],
    }));
    const plain = pack(curve, undefined, true).packed;
    const { packed } = pack(curve, undefined, true, 20);
    expect(JSON.stringify(packed).length).toBeLessThan(JSON.stringify(plain).length * 0.7);
  });

  it("leaves a column in bits where its numbers are too large to count", () => {
    const big = climb(300).map((s) => ({ ...s, altitude: (s.altitude as number) * 1e12 }));
    const columns = pack(big, undefined, true, 20).packed.columns ?? [];
    expect(columns.find((c) => c.field === "altitude")?.scale).toBeUndefined();
  });
});

describe("the numbers of a packed review written as columns", () => {
  it("read back as the same doubles the keys alone would carry", () => {
    const states = climb(300).map((s, i) => ({ ...s, verticalSpeed: Math.sin(i) * 1e3, pressure: Math.exp(-i / 7) }));
    const plain = pack(states, undefined);
    const { packed, last } = pack(states, undefined, true);

    expect(packed.columns?.map((c) => c.field)).toEqual(expect.arrayContaining(["altitude", "position", "stageResources", "verticalSpeed"]));
    expect(unpack(packed, undefined)).toEqual(unpack(plain.packed, undefined));
    expect(last).toEqual(plain.last);
    expect(JSON.stringify(packed).length).toBeLessThan(JSON.stringify(plain.packed).length / 2);
  });

  it("hold numbers of any size exactly, in the text the game reads", () => {
    const states = ROUGH.map((x, i) => ({
      t: i * 0.5,
      altitude: x,
      position: [x, i, -x],
      stageResources: { LiquidFuel: i * 0.1, Oxidizer: x },
    }));
    const { packed } = pack(states, undefined, true);

    expect(packed.columns).toEqual(ROUGH_COLUMNS);
    const altitudes = unpack(packed, undefined).map((s) => s.altitude);
    expect(altitudes).toEqual(ROUGH);
  });

  it("leave a field in the keys where one state has it in another shape or as no number", () => {
    const states = climb(300).map((s, i) => ({
      ...s,
      verticalSpeed: i === 150 ? Number.NaN : Math.sin(i) * 1e3,
      stageResources: i < 150 ? { SolidFuel: i * i } : { SolidFuel: i * i, Ore: i },
    }));
    const fields = pack(states, undefined, true).packed.columns?.map((c) => c.field);

    expect(fields).toContain("altitude");
    expect(fields).not.toContain("verticalSpeed");
    expect(fields).not.toContain("stageResources");
  });
});
