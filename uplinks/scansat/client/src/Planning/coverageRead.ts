import { getActiveTelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import type { PlaneAnswer, PlaneRequest } from "./scanEnd.js";
import type { HeightAnswer, HeightRequest } from "./terrain.js";
import { CoverageGrid } from "./scanModel.js";

/** Seconds a read of a body's coverage waits for the mod's answer before the run is stopped. */
const ANSWER_SECONDS = 10;

/** The percentage each body's coverage last read for a prediction stood at, by `<body>|<type bit>`. */
const readAt = new Map<string, number>();

/** The coverage of a body by one scan type as the last prediction read it, in %, or `undefined` before one has. */
export const coverageRead = (body: string, bit: number): number | undefined =>
  readAt.get(`${body}|${bit}`);

/** Notes the percentage of a body's coverage by one scan type that a prediction read. */
export const rememberCoverage = (body: string, bit: number, percent: number): void => {
  readAt.set(`${body}|${bit}`, percent);
};

/**
 * Seconds a Topic stays subscribed after its last read lets it go. Longer than the mod's
 * `ReseedGraceSeconds`, which refuses to re-send a Topic's last value to a subscriber
 * that comes back sooner: in the editor nothing else sends it again, so a read in that
 * window would wait for an answer that never comes.
 */
const HOLD_SECONDS = 30;

type Client = NonNullable<ReturnType<typeof getActiveTelemetryClient>>;

interface Held {
  client: Client;
  latest: unknown;
  hasLatest: boolean;
  readers: Set<(payload: unknown) => void>;
  unsubscribe: () => void;
  release?: ReturnType<typeof setTimeout>;
}

const held = new Map<string, Held>();

/**
 * Hands `cb` every payload on `topic`, the latest one first when the Topic is already
 * held, and answers the function that stops. The subscription outlives its last reader
 * by {@link HOLD_SECONDS}.
 */
function readHeld(client: Client, topic: string, cb: (payload: unknown) => void): () => void {
  let entry = held.get(topic);
  if (entry && entry.client !== client) {
    if (entry.release !== undefined) clearTimeout(entry.release);
    entry.unsubscribe();
    held.delete(topic);
    entry = undefined;
  }
  if (!entry) {
    const created: Held = {
      client,
      latest: undefined,
      hasLatest: false,
      readers: new Set(),
      unsubscribe: () => {},
    };
    created.unsubscribe = client.subscribe(topic, (payload) => {
      created.latest = payload;
      created.hasLatest = true;
      for (const reader of [...created.readers]) reader(payload);
    });
    held.set(topic, created);
    entry = created;
  }
  const current = entry;
  if (current.release !== undefined) {
    clearTimeout(current.release);
    current.release = undefined;
  }
  current.readers.add(cb);
  if (current.hasLatest) cb(current.latest);
  return () => {
    current.readers.delete(cb);
    if (current.readers.size > 0 || current.release !== undefined) return;
    current.release = setTimeout(() => {
      current.release = undefined;
      if (current.readers.size > 0 || held.get(topic) !== current) return;
      held.delete(topic);
      current.unsubscribe();
    }, HOLD_SECONDS * 1000);
  };
}

/** Forgets every reading, so a test starts with none. */
export const clearCoverageReads = (): void => readAt.clear();

/**
 * Reads the packed cells of a body's coverage by one scan type from the mod's
 * `scansat.saved.<body>.<bit>` Topic (the save's own plane, for a scene with no
 * SCANsat controller) or the `scansat.mask.<body>.<bit>` Topic, which the mod publishes for any body a
 * client watches. Rejects when no stream is connected or no plane comes.
 */
function readPlane(body: string, bit: number): Promise<PlaneAnswer> {
  const client = getActiveTelemetryClient();
  if (!client) return Promise.reject(new Error("No game is connected"));
  return new Promise((resolve, reject) => {
    let stop: (() => void) | undefined;
    let done = false;
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stop?.();
      settle();
    };
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(new Error(`SCANsat has published no coverage of ${body}`)),
        ),
      ANSWER_SECONDS * 1000,
    );
    /*
     * The save's own plane answers in a scene with no SCANsat controller, such as the editor, and the live one
     * everywhere else. Whichever comes first is the plan's starting point.
     */
    const answer = (payload: unknown) => {
      const plane = payload as { bits?: unknown } | null;
      if (typeof plane?.bits !== "string") return;
      const bits = plane.bits;
      finish(() => resolve({ bits }));
    };
    const stops = [
      readHeld(client, `scansat.saved.${body}.${bit}`, answer),
      readHeld(client, `scansat.mask.${body}.${bit}`, answer),
    ];
    stop = () => {
      for (const s of stops) s();
    };
    // A held Topic answers during `readHeld`, before `stop` exists.
    if (done) stop();
  });
}

/**
 * Reads a body's terrain heights from the mod's `scansat.savedheight.<body>` Topic, delivered now (the editor's
 * clock does not run, so the delayed `scansat.height.<body>` never releases there), or from `scansat.height.<body>`,
 * whichever comes first. Rejects when no stream is connected or no grid comes.
 */
function readHeights(body: string): Promise<HeightAnswer> {
  const client = getActiveTelemetryClient();
  if (!client) return Promise.reject(new Error("No game is connected"));
  return new Promise((resolve, reject) => {
    let stop: (() => void) | undefined;
    let done = false;
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stop?.();
      settle();
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error(`SCANsat has published no terrain of ${body}`))),
      ANSWER_SECONDS * 1000,
    );
    const answer = (payload: unknown) => {
      const grid = payload as Partial<HeightAnswer> | null;
      if (typeof grid?.heights !== "string" || typeof grid.width !== "number" || typeof grid.height !== "number") return;
      const read = { width: grid.width, height: grid.height, heights: grid.heights };
      finish(() => resolve(read));
    };
    const stops = [
      readHeld(client, `scansat.savedheight.${body}`, answer),
      readHeld(client, `scansat.height.${body}`, answer),
    ];
    stop = () => {
      for (const s of stops) s();
    };
    // A held Topic answers during `readHeld`, before `stop` exists.
    if (done) stop();
  });
}

/**
 * Answers what a run of the scan step's end rule sends: a request for a body's
 * coverage by one scan type. Notes the percentage it read for the step's card.
 */
export async function relay(message: unknown): Promise<unknown> {
  const request = message as (Partial<PlaneRequest> & Partial<HeightRequest>) | null;
  if (request?.height) return readHeights(request.height.body);
  const plane = request?.plane;
  if (!plane) throw new Error("The scan rule sent a request this relay does not know");
  const answer = await readPlane(plane.body, plane.type);
  const decoded = atob(answer.bits);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  rememberCoverage(plane.body, plane.type, CoverageGrid.fromBits(bytes).percent());
  return answer;
}
