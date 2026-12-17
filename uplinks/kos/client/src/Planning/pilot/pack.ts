/*
 * A review's ticks packed for the kOS simulation in the game, as its
 * SimPacking reads them: the key states only, each with the fields that
 * changed since the key before it, and every tick between two keys a
 * straight-line blend of them. Sent whole, a minute of predicted flight is
 * three thousand states and about 1.4 MB, which a Wi-Fi link to the game
 * carries at about one review a second; packed, a coast or a wait on the pad
 * is a few keys.
 */

type Value = unknown;
type State = { t: number } & Record<string, Value>;

/** How close a blended number must come to the one flown: an absolute part and a part of its size. */
const ABSOLUTE = 1e-3;
const RELATIVE = 1e-5;
/** How far a tick's time may sit from its run of ticks. */
const TIME_TOLERANCE = 1e-6;

/**
 * Every number of `value` rounded to a multiple of 2^-`bits`, which a double
 * holds exactly, so a rounded state means the same to every machine. Numbers
 * too large to have a fraction, and anything that is not a finite number, stay
 * as they are.
 */
export function rounded<T>(value: T, bits: number): T {
  const scale = 2 ** bits;
  const round = (v: Value): Value => {
    if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * scale) / scale : v;
    if (Array.isArray(v)) return v.map(round);
    if (isObject(v)) {
      const out: Record<string, Value> = {};
      for (const k in v) out[k] = round(v[k]);
      return out;
    }
    return v;
  };
  return round(value) as T;
}

/** A review's states, packed: the key states, the tick each stands at, and the time of every tick as runs. */
export interface Packed {
  states: Record<string, Value>[];
  at: number[];
  ticks: [number, number, number][];
  columns?: Column[];
}

/**
 * A field every key state of a review has as numbers, taken out of the key
 * states and written as one text. `n` is how many numbers each state has under
 * it where it is a list, and `names` what each is under where it is an object.
 */
export interface Column {
  field: string;
  n?: number;
  names?: string[];
  /** Set where every number is a multiple of 2^-`scale` and the text writes it as that many of them, a whole number, in place of the bits of the double. */
  scale?: number;
  text: string;
}

/* The digits a column is written in, none of which JSON escapes. Each holds five bits, and one from the second half of them says another follows. */
const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/* The fewest key states a field is written as a column for. */
const COLUMN_KEYS = 8;

/** The state a fraction `f` of the way from `a` to `b`, every number blended in a straight line, or `undefined` where the two differ in shape. */
export function blend(a: Value, b: Value, f: number): Value | undefined {
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * f;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return undefined;
    const out: Value[] = [];
    for (let i = 0; i < a.length; i++) {
      const v = blend(a[i], b[i], f);
      if (v === undefined && a[i] !== undefined) return undefined;
      out.push(v);
    }
    return out;
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return undefined;
    const out: Record<string, Value> = {};
    for (const k of keys) {
      if (!(k in b)) return undefined;
      const v = blend(a[k], b[k], f);
      if (v === undefined && a[k] !== undefined) return undefined;
      out[k] = v;
    }
    return out;
  }
  return a === b ? a : undefined;
}

const isObject = (v: Value): v is Record<string, Value> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/*
 * True when the blend of `a` and `b` a fraction `f` of the way from `a`
 * stands for `want`: every number within tolerance and everything else equal,
 * in the same shape. It is asked of every tick of a review, so it is worked
 * out without building the blend.
 */
function blendsTo(a: Value, b: Value, f: number, want: Value): boolean {
  if (typeof want === "number")
    return (
      typeof a === "number" &&
      typeof b === "number" &&
      Math.abs(a + (b - a) * f - want) <= ABSOLUTE + RELATIVE * Math.abs(want)
    );
  if (Array.isArray(want)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== want.length || b.length !== want.length) return false;
    for (let i = 0; i < want.length; i++) if (!blendsTo(a[i], b[i], f, want[i])) return false;
    return true;
  }
  if (isObject(want)) {
    if (!isObject(a) || !isObject(b)) return false;
    let fields = 0;
    for (const k in want) {
      fields++;
      if (!(k in a) || !(k in b) || !blendsTo(a[k], b[k], f, want[k])) return false;
    }
    return fields === countOf(a) && fields === countOf(b);
  }
  return a === want && b === want;
}

function countOf(o: Record<string, Value>): number {
  let n = 0;
  for (const _ in o) n++;
  return n;
}

/* True when the two hold the same values in the same shape. */
function same(a: Value, b: Value): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  let fields = 0;
  for (const k in a) {
    fields++;
    if (!(k in b) || !same(a[k], b[k])) return false;
  }
  return fields === countOf(b);
}

/** The time of every tick as runs of `[first, step, count]`, and the time each run gives each tick. */
function runsOf(states: readonly State[]): { ticks: [number, number, number][]; times: number[] } {
  const ticks: [number, number, number][] = [];
  const times: number[] = [];
  let i = 0;
  while (i < states.length) {
    const first = states[i].t;
    const step = i + 1 < states.length ? states[i + 1].t - first : 0;
    let count = 1;
    while (
      i + count < states.length &&
      Math.abs(first + count * step - states[i + count].t) <= TIME_TOLERANCE
    )
      count++;
    ticks.push([first, step, count]);
    for (let k = 0; k < count; k++) times.push(first + k * step);
    i += count;
  }
  return { ticks, times };
}

/*
 * True when every tick strictly between keys `a` and `b` is the blend of them
 * at its time, so the simulation can be sent the two keys alone.
 */
function spans(states: readonly State[], times: readonly number[], a: number, b: number): boolean {
  const span = times[b] - times[a];
  for (let i = a + 1; i < b; i++) {
    const f = span > 0 ? (times[i] - times[a]) / span : 0;
    if (!blendsTo(states[a], states[b], f, states[i])) return false;
  }
  return true;
}

/*
 * The key after `from`: the furthest tick the run from `from` blends to,
 * found by doubling the reach and then halving back, so a long steady stretch
 * costs a few checks of it rather than one for every tick.
 */
function nextKey(states: readonly State[], times: readonly number[], from: number): number {
  const last = states.length - 1;
  let good = from + 1;
  let reach = 2;
  let bad = -1;
  while (good < last) {
    const to = Math.min(last, from + reach);
    if (!spans(states, times, from, to)) {
      bad = to;
      break;
    }
    good = to;
    reach *= 2;
  }
  if (bad < 0) return good;
  while (bad - good > 1) {
    const mid = (good + bad) >> 1;
    if (spans(states, times, from, mid)) good = mid;
    else bad = mid;
  }
  return good;
}

const double = new Float64Array(1);
const bits = new BigInt64Array(double.buffer);

/* The bits of each number as JSON would carry it, which has no negative zero. */
function bitsOf(value: number): bigint {
  double[0] = value + 0;
  return bits[0];
}

/*
 * Numbers written so that each is read back as the double it was. A smooth
 * series is close to the curve through the three numbers before it, so each is
 * written as how far its bits are from the curve through theirs. The sums are
 * of whole numbers and wrap at 64 bits, which every machine does alike.
 */
function written(values: readonly number[], every: number, scale?: number): string {
  let text = "";
  for (let of = 0; of < every; of++) {
    let a = 0n;
    let b = 0n;
    let c = 0n;
    for (let i = of; i < values.length; i += every) {
      const now = scale === undefined ? bitsOf(values[i]) : BigInt(Math.round(values[i] * 2 ** scale));
      const seen = (i - of) / every;
      const expected = seen > 2 ? 3n * (a - b) + c : seen === 2 ? 2n * a - b : a;
      const off = BigInt.asIntN(64, now - expected);
      let left = BigInt.asUintN(64, (off << 1n) ^ (off >> 63n));
      while (left > 31n) {
        text += DIGITS[32 + Number(left & 31n)];
        left >>= 5n;
      }
      text += DIGITS[Number(left)];
      c = b;
      b = a;
      a = now;
    }
  }
  return text;
}

/* True when `v` is a whole number of 2^-`bits`, small enough for the number of them to be exact. */
const onGrid = (v: number, bits: number): boolean => {
  const k = v * 2 ** bits;
  return Number.isInteger(k) && Math.abs(k) <= 2 ** 50;
};

const isNumber = (v: Value): v is number => typeof v === "number" && Number.isFinite(v);

/* The names the numbers of an object or a list stand under, or `undefined` where it holds anything else. */
function shapeOf(v: Value): { n?: number; names?: string[] } | undefined {
  if (isNumber(v)) return {};
  if (Array.isArray(v)) return v.length > 0 && v.every(isNumber) ? { n: v.length } : undefined;
  if (!isObject(v)) return undefined;
  const names = Object.keys(v);
  return names.length > 0 && names.every((k) => isNumber(v[k])) ? { names } : undefined;
}

/* The numbers of every state under `field`, or `undefined` where one of them has it in another shape. */
function numbersUnder(field: string, full: readonly Record<string, Value>[], { n, names }: { n?: number; names?: string[] }): number[] | undefined {
  const out: number[] = [];
  for (const state of full) {
    const v = state[field];
    if (names) {
      if (!isObject(v)) return undefined;
      const own = Object.keys(v);
      if (own.length !== names.length) return undefined;
      for (let i = 0; i < names.length; i++) {
        const x = v[names[i]];
        if (own[i] !== names[i] || !isNumber(x)) return undefined;
        out.push(x);
      }
    } else if (n !== undefined) {
      if (!Array.isArray(v) || v.length !== n) return undefined;
      for (const x of v) {
        if (!isNumber(x)) return undefined;
        out.push(x);
      }
    } else {
      if (!isNumber(v)) return undefined;
      out.push(v);
    }
  }
  return out;
}

/* Takes each field most of the keys carry as numbers out of them, as a column. `full` is the same keys with no field left out. */
function columnsOf(keys: Record<string, Value>[], full: readonly Record<string, Value>[], roundTo?: number): Column[] {
  if (keys.length < COLUMN_KEYS) return [];
  const carried = new Map<string, number>();
  for (const key of keys) for (const field in key) carried.set(field, (carried.get(field) ?? 0) + 1);
  const columns: Column[] = [];
  for (const [field, count] of carried) {
    if (count * 2 < keys.length) continue;
    const shape = shapeOf(full[0][field]);
    const values = shape && numbersUnder(field, full, shape);
    if (!shape || !values) continue;
    const scale = roundTo !== undefined && values.every((v) => onGrid(v, roundTo)) ? roundTo : undefined;
    columns.push({ field, ...shape, ...(scale === undefined ? {} : { scale }), text: written(values, shape.n ?? shape.names?.length ?? 1, scale) });
    for (const key of keys) delete key[field];
  }
  return columns;
}

/**
 * Packs a review's states for a simulation that takes packed reviews.
 * `last` is the last key state sent in this session, which the first key is
 * written against; the answer's `last` is the one to keep for the next review.
 * With `columns`, for a simulation that takes them, the numbers most keys
 * carry are written apart from the keys, each read back as the same double.
 * With `roundTo`, for a simulation that takes numbers rounded to 2^-`roundTo`,
 * every number of each key state but its time is rounded once the keys are
 * chosen, so the keys are the ones that would be sent unrounded.
 */
export function pack(
  states: readonly State[],
  last: Record<string, Value> | undefined,
  columns = false,
  roundTo?: number,
): { packed: Packed; last: Record<string, Value> } {
  const { ticks, times } = runsOf(states);
  const at = [0];
  while (at[at.length - 1] < states.length - 1) at.push(nextKey(states, times, at[at.length - 1]));
  let before = last;
  const wholes: Record<string, Value>[] = [];
  const keys = at.map((i) => {
    /* A field set to undefined is left out of the JSON, so it is unset here too. */
    const flown = Object.fromEntries(Object.entries(states[i]).filter(([, v]) => v !== undefined));
    const full = roundTo === undefined ? flown : { ...rounded(flown, roundTo), ..."t" in flown ? { t: flown.t } : {} };
    const key: Record<string, Value> = {};
    for (const [k, v] of Object.entries(full)) if (!before || !(k in before) || !same(before[k], v)) key[k] = v;
    const unset = before ? Object.keys(before).filter((k) => !(k in full)) : [];
    if (unset.length > 0) key.unset = unset;
    before = full;
    wholes.push(full);
    return key;
  });
  const apart = columns ? columnsOf(keys, wholes, roundTo) : [];
  return {
    packed: { states: keys, at, ticks, ...(apart.length > 0 ? { columns: apart } : {}) },
    last: before ?? {},
  };
}
