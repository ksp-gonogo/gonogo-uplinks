import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import type { CameraSite } from "./cameraSite.js";

/** What a release clock can also be asked, beyond what the delay buffer needs of it. */
type ReadableClock = DelayClockLike & {
  utNowEstimate?: () => number;
  snapshot?: () => { delaySeconds: number };
  sampleStepSeconds?: () => number | undefined;
};

interface Continuing {
  target: ReadableClock;
  clock: ReadableClock;
}

/* Keyed by the screen's clock, so a new stream provider starts with none, then by camera, so every consumer of one camera holds the same clock. */
const continuing = new WeakMap<DelayClockLike, Map<number, Continuing>>();

/**
 * The clock the camera `flightId` is released against: one object for as long
 * as the screen's clock is the same, whichever craft is being flown. The video
 * held against it therefore stays held across a switch of craft.
 *
 * It reads as the screen's clock while the camera is on the flown craft, and
 * as the camera's own Topic's clock once it stands elsewhere and that Topic is
 * arriving. In between, for a craft still in contact, it runs behind the
 * game's present by the delay the camera was last shown at. For a camera on a
 * craft just switched to, whose delay the screen's clock does not have yet, it
 * runs behind the present by the delay the picture is shown at.
 */
export function continuingClock(
  flightId: number | null,
  shared: DelayClockLike | undefined,
  site: CameraSite,
): DelayClockLike | undefined {
  if (flightId === null || shared === undefined) {
    return site.kind === "elsewhere" ? site.clock : shared;
  }
  const target = targetClock(shared, site);
  if (target === undefined) return undefined;
  let cameras = continuing.get(shared);
  if (cameras === undefined) {
    cameras = new Map();
    continuing.set(shared, cameras);
  }
  let entry = cameras.get(flightId);
  if (entry === undefined) {
    entry = createContinuing(shared, target);
    cameras.set(flightId, entry);
  }
  entry.target = target;
  return entry.clock;
}

function targetClock(
  shared: ReadableClock,
  site: CameraSite,
): ReadableClock | undefined {
  if (site.kind === "active" && site.drawnDelaySeconds !== undefined) {
    return untilDelayKnown(shared, site.drawnDelaySeconds);
  }
  if (site.kind !== "elsewhere") return shared;
  const { inContact, partEnded, delaySeconds, link, clock } = site;
  /* A destroyed part's topic stops short of its end, and its clock never runs past what it has delivered. */
  if (link === "live" || !(inContact || partEnded) || delaySeconds === undefined) return clock;
  return behindPresent(shared, delaySeconds) ?? clock;
}

/** The screen's clock, standing in `delaySeconds` behind the present for as long as it has no edge of its own. */
function untilDelayKnown(
  shared: ReadableClock,
  delaySeconds: number,
): ReadableClock {
  const behind = behindPresent(shared, delaySeconds);
  if (behind === undefined) return shared;
  const current = () =>
    Number.isFinite(shared.confirmedEdgeUt()) ? shared : behind;
  return {
    confirmedEdgeUt: () => current().confirmedEdgeUt(),
    onFrame: (cb) => shared.onFrame(cb),
    sampleStepSeconds: () => shared.sampleStepSeconds?.(),
    utNowEstimate: shared.utNowEstimate?.bind(shared),
    snapshot: shared.snapshot && snapshotOf(shared, current),
  };
}

/** The screen's clock held `delaySeconds` behind the game's present, or undefined when it cannot say what the present is. */
function behindPresent(
  shared: ReadableClock,
  delaySeconds: number,
): ReadableClock | undefined {
  const { utNowEstimate, snapshot } = shared;
  if (!utNowEstimate) return undefined;
  return {
    confirmedEdgeUt: () => utNowEstimate.call(shared) - delaySeconds,
    onFrame: (cb) => shared.onFrame(cb),
    sampleStepSeconds: () => shared.sampleStepSeconds?.(),
    utNowEstimate: () => utNowEstimate.call(shared),
    snapshot: snapshot && (() => ({ ...snapshot.call(shared), delaySeconds })),
  };
}

function createContinuing(
  shared: ReadableClock,
  initial: ReadableClock,
): Continuing {
  const entry: Continuing = {
    target: initial,
    clock: {
      confirmedEdgeUt: () => entry.target.confirmedEdgeUt(),
      /* Ticked by the screen's clock, which outlives every target. */
      onFrame: (cb) => shared.onFrame(() => cb(entry.target.confirmedEdgeUt())),
      sampleStepSeconds: () => entry.target.sampleStepSeconds?.(),
      utNowEstimate: shared.utNowEstimate?.bind(shared),
      snapshot: shared.snapshot && snapshotOf(shared, () => entry.target),
    },
  };
  return entry;
}

/** The snapshot of whichever clock is being followed, or the screen's own where that one has none. */
function snapshotOf(
  shared: ReadableClock,
  target: () => ReadableClock,
): ReadableClock["snapshot"] {
  return () => {
    const followed = target();
    const source = followed.snapshot ? followed : shared;
    return (source.snapshot as () => { delaySeconds: number }).call(source);
  };
}
