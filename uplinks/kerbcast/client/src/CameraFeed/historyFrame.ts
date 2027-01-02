import type { CrewLocation } from "@ksp-gonogo/kerbcast";
import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PIPELINE_RELEASE_GRACE_MS } from "../hooks/useKerbcastStream.js";

/**
 * Why Kerbcast sent a black frame for a past instant, in its own neutral
 * vocabulary. `part-absent` is a part that was not there at that instant;
 * `part-ended` is the same frame after the same run drew the part, so the part
 * has since gone, destroyed or unloaded; which of the two is known only from
 * Kerbcast's report of the camera. `withheld`
 * is a camera Kerbcast has been given no instant to show yet, such as one
 * rebuilt after a craft switch or one on a craft the command centre has not
 * heard from. `not-seated` is a kerbal who was in no seat at that instant, on
 * EVA or not yet aboard, and `no-still` a kerbal no portrait was ever taken of.
 * `unknown` is a reason this screen does not know yet.
 */
export type UndrawnReason =
  | "no-record"
  | "near-terrain"
  | "in-atmosphere"
  | "part-absent"
  | "part-ended"
  | "no-light-speed"
  | "withheld"
  | "not-seated"
  | "no-still"
  | "unknown";

/**
 * What the latest frame released to this screen says about history, for one
 * camera: whether it was drawn from the record rather than live, why it is
 * black when it is, and how old the held picture is while nothing newer has
 * arrived. Used by the camera feed.
 */
export interface HistoryFrameFacts {
  fromRecord: boolean;
  undrawn: UndrawnReason | null;
  /** The picture is a still portrait of a kerbal, not video; absent for any other. */
  still?: true;
  /** Where the kerbal of a kerbal camera was when the frame was stamped; absent for any other camera. */
  crewLocation?: CrewLocation;
  /** Game seconds between the held picture's instant and the instant the screen now shows; `null` while frames arrive. */
  heldSeconds: number | null;
}

const NONE: HistoryFrameFacts = { fromRecord: false, undrawn: null, heldSeconds: null };

const facts = new Map<number, HistoryFrameFacts>();
/* The instant the latest known released frame of each camera shows, for the ones whose stamps say. */
const factsUt = new Map<number, number>();
/* The latest instant stamped with the same facts as the released frame. Frames alike are not queued one by one,
   so as the time shown moves on, this is how far the picture has moved with it. */
const runEndUt = new Map<number, number>();
/* Each waiting camera's reason, and the real milliseconds (performance.now) since it began. */
const waitingSince = new Map<number, { reason: UndrawnReason; since: number }>();

/* The reasons a black picture is a wait: a camera with no instant yet, and ground still being built. */
function waits(reason: UndrawnReason | null | undefined): reason is UndrawnReason {
  return reason === "withheld" || reason === "near-terrain";
}
const listeners = new Set<() => void>();

/* Fed from each released frame's metadata once the Kerbcast SDK carries it;
   the render setup feeds it directly. */
export function noteHistoryFrame(
  flightId: number,
  next: HistoryFrameFacts | null,
  atMs: number = performance.now(),
  ut?: number,
): void {
  if (next === null) facts.delete(flightId);
  else facts.set(flightId, next);
  runEndUt.delete(flightId);
  if (next === null || ut === undefined) factsUt.delete(flightId);
  else factsUt.set(flightId, ut);
  const reason = next?.undrawn;
  if (!waits(reason)) waitingSince.delete(flightId);
  else if (waitingSince.get(flightId)?.reason !== reason) {
    waitingSince.set(flightId, { reason, since: atMs });
  }
  for (const listener of listeners) listener();
}

function warpOf(view: DelayClockLike): number {
  const { snapshot } = view as { snapshot?: () => { warpRate?: number } };
  return snapshot?.call(view).warpRate ?? 1;
}

function setFactsUt(flightId: number, ut: number): void {
  if (factsUt.get(flightId) === ut) return;
  factsUt.set(flightId, ut);
  for (const listener of listeners) listener();
}

/* Frames are spaced further apart in game time under warp, so the last one can fall that much short of the end. */
function reached(flightId: number, endUt: number): boolean {
  const shown = facts.get(flightId);
  const ut = factsUt.get(flightId);
  if (!shown?.fromRecord || shown.undrawn !== null || ut === undefined) return false;
  const view = releaseClocks.get(flightId)?.at(-1);
  return ut >= endUt - Math.max(1, view ? warpOf(view) : 1);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/* Consecutive frames with the same facts: the instant of the first, and of the last stamped so far. */
interface HistoryRun {
  ut: number;
  endUt: number;
  facts: HistoryFrameFacts;
}

/* A stamp arrives as Kerbcast draws its frame, which a delayed feed shows only
   once the view clock reaches it. Until then its facts wait here. */
const releaseClocks = new Map<number, DelayClockLike[]>();
const pending = new Map<number, HistoryRun[]>();
const datedUt = new Map<number, number>();
/* When each camera last left the screen, in real milliseconds (performance.now). */
const leftScreenAt = new Map<number, number>();

/* The view clock steps back as it corrects its estimate, which must not take a picture off the screen: telemetry
   holds still through the step, and so does the picture. In real seconds, since a correction is as many times larger
   in game time as the warp rate. */
const EDGE_WOBBLE_SECONDS = 1;

/* The longer the delay, the further its estimate can be out. A step larger than this part of the delay is no
   correction: the picture was let through on no delay, or on another craft's. */
const EDGE_WOBBLE_OF_DELAY = 0.2;

/* The timeline each camera's picture was last held against. A step back onto a new one is a revert or a quickload,
   however small, and the picture is of a game that no longer happened. */
const heldEpoch = new Map<number, number>();
/* The screen's own clock for each camera. Each craft's clock counts its timelines for itself, so a change of craft
   would read as a change of timeline on the clock a camera follows. */
const screenClocks = new Map<number, DelayClockLike>();

/* How many times the game has gone back to before the picture each camera had on screen. */
const undone = new Map<number, number>();

/* Whether the screen's clock is on another timeline than when one camera was last asked about. */
function timelineChanged(flightId: number, view: DelayClockLike): boolean {
  const epoch = epochOf(screenClocks.get(flightId) ?? view);
  const held = heldEpoch.get(flightId);
  if (epoch !== undefined) heldEpoch.set(flightId, epoch);
  return held !== undefined && epoch !== undefined && held !== epoch;
}

function epochOf(clock: DelayClockLike): number | undefined {
  const { snapshot } = clock as { snapshot?: () => { epoch?: number } };
  return snapshot?.call(clock).epoch;
}

function edgeWobble(view: DelayClockLike): number {
  const { snapshot } = view as {
    snapshot?: () => { warpRate?: number; delaySeconds?: number };
  };
  const { warpRate = 1, delaySeconds = 0 } = snapshot?.call(view) ?? {};
  const ofDelay = Number.isFinite(delaySeconds) ? delaySeconds * EDGE_WOBBLE_OF_DELAY : 0;
  return Math.max(EDGE_WOBBLE_SECONDS * Math.max(1, warpRate), ofDelay);
}

/* A frame taken before the signal delay was known is newer than the instant
   now shown, so its facts wait again. Returns whether there was one. */
function recallEarly(flightId: number, edge: number, margin: number): boolean {
  const ut = factsUt.get(flightId);
  const early = facts.get(flightId);
  if (ut === undefined || !early || ut <= edge + margin) return false;
  const endUt = Math.max(ut, runEndUt.get(flightId) ?? ut);
  pending.set(flightId, [{ ut, endUt, facts: early }, ...(pending.get(flightId) ?? [])]);
  noteHistoryFrame(flightId, null);
  return true;
}

/* The picture on the screen moves on through its run as the time shown does. */
function followRun(flightId: number, edge: number): void {
  const ut = factsUt.get(flightId);
  const endUt = runEndUt.get(flightId);
  if (ut === undefined || endUt === undefined) return;
  setFactsUt(flightId, Math.max(ut, Math.min(edge, endUt)));
}

function releaseDue(flightId: number): void {
  const view = releaseClocks.get(flightId)?.at(-1);
  if (!view) return;
  const edge = view.confirmedEdgeUt();
  if (Number.isFinite(edge)) {
    const reloaded = timelineChanged(flightId, view);
    if (recallEarly(flightId, edge, reloaded ? 0 : edgeWobble(view)) && reloaded) {
      undone.set(flightId, (undone.get(flightId) ?? 0) + 1);
      for (const listener of listeners) listener();
    }
  }
  releaseQueued(flightId, edge);
  followRun(flightId, edge);
}

function releaseQueued(flightId: number, edge: number): void {
  const queue = pending.get(flightId);
  if (!queue) return;
  let due: HistoryRun | undefined;
  while (queue.length > 0 && queue[0].ut <= edge) due = queue.shift();
  if (queue.length === 0) pending.delete(flightId);
  if (!due) return;
  noteHistoryFrame(flightId, due.facts, undefined, due.ut);
  runEndUt.set(flightId, due.endUt);
}

/* A camera back on screen has a new picture to wait for, so what an earlier one
   showed says nothing about it. */
function startShowing(flightId: number, edge: number): void {
  recallEarly(flightId, edge, 0);
  const left = leftScreenAt.get(flightId);
  const remounted =
    left !== undefined && performance.now() - left < PIPELINE_RELEASE_GRACE_MS;
  if (!remounted && factsUt.has(flightId)) noteHistoryFrame(flightId, null);
}

/**
 * Holds one camera's stamped facts until `view` releases the frames they
 * belong to. `screen` is the screen's own clock, which says when the game has
 * gone back in time; `view` stands for it when left out. Returns the function
 * that stops it.
 */
export function releaseHistoryWith(
  flightId: number,
  view: DelayClockLike,
  screen: DelayClockLike = view,
): () => void {
  screenClocks.set(flightId, screen);
  const views = releaseClocks.get(flightId) ?? [];
  if (views.length === 0) startShowing(flightId, view.confirmedEdgeUt());
  views.push(view);
  releaseClocks.set(flightId, views);
  const stop = view.onFrame(() => releaseDue(flightId));
  releaseDue(flightId);
  return () => {
    stop();
    views.splice(views.lastIndexOf(view), 1);
    if (views.length > 0) return;
    releaseClocks.delete(flightId);
    leftScreenAt.set(flightId, performance.now());
  };
}

/* A camera whose stamps have stopped saying undrawn for this long, in real milliseconds, is no longer known to have no picture. */
const UNDRAWN_STAMP_FRESH_MS = 10_000;

/* Each camera whose latest received stamp says its frame is not drawn, with the timer that lets the fact lapse. */
const undrawnStamps = new Map<number, ReturnType<typeof setTimeout>>();

/* Taken as the stamp arrives, not as it is released: a delayed screen has released nothing through a long wait. */
function noteReceivedStamp(flightId: number, undrawn: boolean): void {
  const lapse = undrawnStamps.get(flightId);
  clearTimeout(lapse);
  if (undrawn) {
    undrawnStamps.set(
      flightId,
      setTimeout(() => noteReceivedStamp(flightId, false), UNDRAWN_STAMP_FRESH_MS),
    );
  } else undrawnStamps.delete(flightId);
  if ((lapse !== undefined) === undrawn) return;
  for (const listener of listeners) listener();
}

/** Whether Kerbcast's stamps, as they arrive now, say this camera's frames are not drawn. */
export function useUndrawnStamps(flightId: number | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => flightId !== null && undrawnStamps.has(flightId),
    () => false,
  );
}

/**
 * The facts of one frame stamp. `ut` is the instant the frame shows, or `null`
 * for a stamp that does not date its frame, whose facts go with the frame
 * before it. A camera with no release clock takes them at once.
 */
export function noteStampedHistory(
  flightId: number,
  next: HistoryFrameFacts,
  ut: number | null,
): void {
  noteReceivedStamp(flightId, next.undrawn !== null);
  const at = ut ?? datedUt.get(flightId);
  if (ut !== null) datedUt.set(flightId, ut);
  let queue = pending.get(flightId) ?? [];
  /* A game gone back in time leaves entries no later frame belongs behind. */
  if (ut !== null) queue = queue.filter((entry) => entry.ut <= ut);
  const held = releaseClocks.has(flightId) && at !== undefined;
  const last = (held ? queue.at(-1)?.facts : undefined) ?? facts.get(flightId);
  const unchanged =
    last?.fromRecord === next.fromRecord &&
    last.undrawn === next.undrawn &&
    last.still === next.still &&
    last.crewLocation === next.crewLocation;
  if (!held) {
    pending.delete(flightId);
    if (!unchanged) noteHistoryFrame(flightId, next, undefined, at);
    else if (at !== undefined) setFactsUt(flightId, at);
    return;
  }
  const waiting = queue.at(-1);
  if (!unchanged) queue.push({ ut: at, endUt: at, facts: next });
  else if (waiting) waiting.endUt = at;
  else {
    runEndUt.set(flightId, at);
    if (at <= (releaseClocks.get(flightId)?.at(-1)?.confirmedEdgeUt() ?? at)) setFactsUt(flightId, at);
  }
  if (queue.length === 0) pending.delete(flightId);
  else pending.set(flightId, queue);
  releaseDue(flightId);
}

/** Forgets every camera's facts, shown and waiting, when the connection that stamped them is gone. */
export function forgetHistoryFrames(): void {
  dropPendingHistory();
  for (const flightId of [...undrawnStamps.keys()]) noteReceivedStamp(flightId, false);
  for (const flightId of [...facts.keys()]) noteHistoryFrame(flightId, null);
}

/** Forgets the facts still waiting for frames a restart has thrown away, for one camera or for all. */
export function dropPendingHistory(flightId?: number): void {
  if (flightId === undefined) {
    pending.clear();
    datedUt.clear();
    runEndUt.clear();
    return;
  }
  pending.delete(flightId);
  datedUt.delete(flightId);
  runEndUt.delete(flightId);
}

/**
 * Whether one camera's recorded picture on this screen has reached `endUt`, the
 * instant its record ends at, within one second, or under time warp within as
 * many seconds as the warp rate. False while the frame shown is live or black,
 * or when no end is given. Used by the camera feed to say the
 * link is lost.
 */
export function useRecordEndReached(
  flightId: number | null,
  endUt: number | undefined,
): boolean {
  return useSyncExternalStore(
    subscribe,
    () => flightId !== null && endUt !== undefined && reached(flightId, endUt),
    () => false,
  );
}

/** The history facts of one camera's latest released frame. */
export function useHistoryFrame(flightId: number | null): HistoryFrameFacts {
  return useSyncExternalStore(
    subscribe,
    () => (flightId === null ? NONE : (facts.get(flightId) ?? NONE)),
    () => NONE,
  );
}

/** Whether a frame of one camera has been released to this screen since the camera came on it, and is not later than the instant shown. */
export function useFrameReleased(flightId: number | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => flightId !== null && facts.has(flightId),
    () => false,
  );
}

/**
 * A number that goes up each time the game goes back to before the picture one
 * camera has on screen, as a load does, so that picture is of a game that no
 * longer happened. Used by the camera feed to take it off the screen.
 */
export function useUndonePicture(flightId: number | null): number {
  return useSyncExternalStore(
    subscribe,
    () => (flightId === null ? 0 : (undone.get(flightId) ?? 0)),
    () => 0,
  );
}

/** The game instant of one camera's newest released frame, or `undefined` when its stamps have not said. */
export function releasedInstant(flightId: number): number | undefined {
  return factsUt.get(flightId);
}

/**
 * The instant one camera's frames are released up to now, the game's timeline
 * it is on, and how far past it a frame on screen may read while the clock
 * corrects itself. The instant is `-Infinity` while the clock has none, as for
 * a craft not heard from. `undefined` while nothing delays the camera.
 */
export function releaseEdge(
  flightId: number,
): { ut: number; timeline: number | undefined; margin: number } | undefined {
  const view = releaseClocks.get(flightId)?.at(-1);
  if (!view) return undefined;
  return {
    ut: view.confirmedEdgeUt(),
    timeline: epochOf(screenClocks.get(flightId) ?? view),
    margin: edgeWobble(view),
  };
}

/** Whether one camera has waited, for its first instant or for the ground to be built, at least `afterSeconds` real seconds. */
export function useWaitedLong(flightId: number | null, afterSeconds: number): boolean {
  const since = useSyncExternalStore(
    subscribe,
    () => (flightId === null ? null : (waitingSince.get(flightId)?.since ?? null)),
    () => null,
  );
  return useElapsed(since, afterSeconds);
}

/**
 * Times the words one tile would give a camera's reason for having no picture.
 * `lasted` is true once the same `words` have applied to the same camera on this
 * tile for `afterSeconds` real seconds; a change of words or of camera starts
 * the count again. `earlier` is the last words that lasted since the camera
 * came on the tile with a reason in force, or an empty string. Used by the
 * camera feed.
 */
export function useLastedWords(
  flightId: number | null,
  words: string | null,
  afterSeconds: number,
): { lasted: boolean; earlier: string } {
  const held = useRef({ flightId, words, since: performance.now(), earlier: "" });
  const h = held.current;
  if (h.flightId !== flightId || words === null) {
    held.current = { flightId, words, since: performance.now(), earlier: "" };
  } else if (h.words !== words) {
    h.words = words;
    h.since = performance.now();
  }
  const now = held.current;
  const lasted = useElapsed(words === null ? null : now.since, afterSeconds);
  if (lasted && words !== null) now.earlier = words;
  return { lasted, earlier: now.earlier };
}

function useElapsed(since: number | null, afterSeconds: number): boolean {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (since === null) return;
    const left = since + afterSeconds * 1000 - performance.now();
    if (left <= 0) return;
    const timer = setTimeout(() => setTick((n) => n + 1), left);
    return () => clearTimeout(timer);
  }, [since, afterSeconds]);
  return since !== null && performance.now() - since >= afterSeconds * 1000;
}
