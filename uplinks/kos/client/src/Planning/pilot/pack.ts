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

/** A review's states, packed: the key states, the tick each stands at, and the time of every tick as runs. */
export interface Packed {
  states: Record<string, Value>[];
  at: number[];
  ticks: [number, number, number][];
}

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

/**
 * Packs a review's states for a simulation that takes packed reviews.
 * `last` is the last key state sent in this session, which the first key is
 * written against; the answer's `last` is the one to keep for the next review.
 */
export function pack(
  states: readonly State[],
  last: Record<string, Value> | undefined,
): { packed: Packed; last: Record<string, Value> } {
  const { ticks, times } = runsOf(states);
  const at = [0];
  while (at[at.length - 1] < states.length - 1) at.push(nextKey(states, times, at[at.length - 1]));
  let before = last;
  const keys = at.map((i) => {
    /* A field set to undefined is left out of the JSON, so it is unset here too. */
    const full = Object.fromEntries(Object.entries(states[i]).filter(([, v]) => v !== undefined));
    const key: Record<string, Value> = {};
    for (const [k, v] of Object.entries(full)) if (!before || !(k in before) || !same(before[k], v)) key[k] = v;
    const unset = before ? Object.keys(before).filter((k) => !(k in full)) : [];
    if (unset.length > 0) key.unset = unset;
    before = full;
    return key;
  });
  return { packed: { states: keys, at, ticks }, last: before ?? {} };
}
