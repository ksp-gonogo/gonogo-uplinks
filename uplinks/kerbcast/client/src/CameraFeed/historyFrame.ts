import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Why Kerbcast sent a black frame for a past instant, in its own neutral
 * vocabulary. `part-absent` is a part that was not there at that instant;
 * `part-ended` is the same frame after the same run drew the part, so the part
 * has since gone, destroyed or unloaded; which of the two is known only from
 * Kerbcast's report of the camera. `withheld`
 * is a camera Kerbcast has been given no instant to show yet, such as one
 * rebuilt after a craft switch or one on a craft the command centre has not
 * heard from. `unknown` is a reason this screen does not know yet.
 */
export type UndrawnReason =
  | "no-record"
  | "near-terrain"
  | "in-atmosphere"
  | "part-absent"
  | "part-ended"
  | "no-light-speed"
  | "withheld"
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
  /** Game seconds between the held picture's instant and the instant the screen now shows; `null` while frames arrive. */
  heldSeconds: number | null;
}

const NONE: HistoryFrameFacts = { fromRecord: false, undrawn: null, heldSeconds: null };

const facts = new Map<number, HistoryFrameFacts>();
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
): void {
  if (next === null) facts.delete(flightId);
  else facts.set(flightId, next);
  const reason = next?.undrawn;
  if (!waits(reason)) waitingSince.delete(flightId);
  else if (waitingSince.get(flightId)?.reason !== reason) {
    waitingSince.set(flightId, { reason, since: atMs });
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The history facts of one camera's latest released frame. */
export function useHistoryFrame(flightId: number | null): HistoryFrameFacts {
  return useSyncExternalStore(
    subscribe,
    () => (flightId === null ? NONE : (facts.get(flightId) ?? NONE)),
    () => NONE,
  );
}

/** Whether one camera has waited, for its first instant or for the ground to be built, at least `afterSeconds` real seconds. */
export function useWaitedLong(flightId: number | null, afterSeconds: number): boolean {
  const since = useSyncExternalStore(
    subscribe,
    () => (flightId === null ? null : (waitingSince.get(flightId)?.since ?? null)),
    () => null,
  );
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
