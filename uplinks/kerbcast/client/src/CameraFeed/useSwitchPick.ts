import type { CameraState } from "@ksp-gonogo/kerbcast";
import { isCameraDestroyed } from "@ksp-gonogo/kerbcast-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isAutoLatchable } from "./cameraPicker.js";
import { WAITING_LABEL_AFTER_SECONDS } from "./feedFault.js";

/* No part has this flight id. The shared feed holds a camera that drops out of
   its list for a while, and lets go of it at once only when the camera asked
   for changes, so this is what is asked for while there is none to name. */
const NO_CAMERA = -1;

const NONE_LEFT: ReadonlySet<number> = new Set();

/** What a tile that chooses its own camera does about a switch of craft. */
export interface SwitchMove {
  /**
   * The camera to ask the shared feed for: one of the new craft's, or an id no
   * camera has when the new craft has none to show, so the feed leaves the old
   * craft's. `null` when the switch asks for nothing.
   */
  pick: number | null;
  /** The cameras of the craft left behind, which the feed may not choose. */
  left: ReadonlySet<number>;
  /** The new craft's camera is still awaited, for no longer than {@link WAITING_LABEL_AFTER_SECONDS}. */
  waiting: boolean;
}

const SETTLED: SwitchMove = { pick: null, left: NONE_LEFT, waiting: false };

function sameMove(a: SwitchMove, b: SwitchMove): boolean {
  return (
    a.pick === b.pick &&
    a.waiting === b.waiting &&
    a.left.size === b.left.size &&
    [...a.left].every((id) => b.left.has(id))
  );
}

/**
 * The move a tile that chooses for itself should make because the craft being
 * flown has changed. It leaves the old craft's camera at once, although that
 * camera stays listed for one signal delay, and goes to the camera it last
 * showed on the new craft while that one is live, else to a live one of the new
 * craft. The move ends once the tile shows a camera of that craft, and there is
 * none for a pinned tile. Used by {@link CameraFeed}.
 */
export function useSwitchPick(
  pinned: number | null,
  displayed: number | null,
  cameras: readonly CameraState[],
  flown: { vesselId: string; cameraIds: readonly number[] } | undefined,
): SwitchMove {
  const [move, setMove] = useState<SwitchMove>(SETTLED);
  const craft = useRef<string | undefined>(undefined);
  const moving = useRef(false);
  const lastShown = useRef(new Map<string, number>());
  /* Every camera heard of on each craft flown so far. */
  const carried = useRef(new Map<string, Set<number>>());
  const [switches, setSwitches] = useState(0);
  const [waitedOut, setWaitedOut] = useState(0);

  /* Before the paint, so the old craft's picture is not drawn once more. */
  useLayoutEffect(() => {
    if (flown === undefined) return;
    if (craft.current !== undefined && craft.current !== flown.vesselId) {
      moving.current = true;
      setSwitches((n) => n + 1);
    }
    craft.current = flown.vesselId;
    const own = carried.current.get(flown.vesselId) ?? new Set<number>();
    for (const id of flown.cameraIds) own.add(id);
    carried.current.set(flown.vesselId, own);
    const live = cameras.filter(
      (c) => flown.cameraIds.includes(c.flightId) && !isCameraDestroyed(c) && isAutoLatchable(c),
    );
    /* The feed may already have taken another of the new craft's cameras by
       itself; the one last shown there still comes first. */
    const last = lastShown.current.get(flown.vesselId);
    const arrived = displayed !== null && flown.cameraIds.includes(displayed);
    const goal =
      live.find((c) => c.flightId === last)?.flightId ??
      (arrived ? displayed : live[0]?.flightId);
    if (pinned !== null || (arrived && goal === displayed)) moving.current = false;
    if (!moving.current) {
      if (arrived && pinned === null) lastShown.current.set(flown.vesselId, displayed);
      setMove(SETTLED);
      return;
    }
    const left = new Set<number>();
    for (const ids of carried.current.values()) {
      for (const id of ids) if (!flown.cameraIds.includes(id)) left.add(id);
    }
    const next: SwitchMove = {
      pick: goal ?? NO_CAMERA,
      left,
      waiting: displayed === null || left.has(displayed),
    };
    setMove((shown) => (sameMove(shown, next) ? shown : next));
  }, [pinned, displayed, cameras, flown]);

  useEffect(() => {
    if (switches === 0) return;
    const timer = setTimeout(
      () => setWaitedOut(switches),
      WAITING_LABEL_AFTER_SECONDS * 1000,
    );
    return () => clearTimeout(timer);
  }, [switches]);

  return move.waiting && waitedOut === switches ? { ...move, waiting: false } : move;
}
