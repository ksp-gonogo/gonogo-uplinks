import { getUplinkHandle, useTelemetry, useViewClockOptional } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  cameraEndDue,
  END_REVEAL_MARGIN_SECONDS,
  endUndatable,
  type RevealClock,
} from "./cameraEndDue.js";
import { useCameraSite } from "./CameraFeed/cameraSite.js";
import { useGroundRelease } from "./CameraFeed/useGroundRelease.js";
import type { CameraEndGate, HeldEnd } from "./cameraEndGate.js";
import type { KerbcastDataSource } from "./KerbcastDataSource.js";

/** How often a held end is checked against the delayed view, in milliseconds. */
export const END_CHECK_MS = 250;

function presentOf(view: RevealClock): number | undefined {
  const present = view.utNowEstimate?.();
  return present !== undefined && Number.isFinite(present) ? present : undefined;
}

/**
 * Shows each camera end the gate holds once the signal delay has brought the
 * screen to it, and not before. While it is mounted the gate holds every end
 * Kerbcast reports: a camera destroyed, gone from the list, moved to another
 * craft, or the game leaving flight. Each camera's end is shown when the
 * delayed view of the place that camera stands reaches it, which is when the
 * last frame captured before it has played. With no telemetry stream mounted
 * there is no delay, and every end is shown as it arrives.
 *
 * Renders nothing. Used by the Kerbcast Uplink's root provider.
 */
export function CameraEndKeeper({ gate }: Readonly<{ gate: CameraEndGate }>) {
  const view = useViewClockOptional() as RevealClock | undefined;
  const held = useSyncExternalStore(gate.subscribe, gate.held);
  const scene = useSyncExternalStore(gate.subscribe, () => gate.heldScene());

  useEffect(() => {
    gate.setHolding(true);
    return () => gate.setHolding(false);
  }, [gate]);

  const reading = useTelemetry("kerbcast.flownCraft");
  const loadCount =
    reading.state === "observed" || reading.state === "held"
      ? reading.value.loadCount?.magnitude
      : undefined;
  useEffect(() => {
    if (loadCount !== undefined) gate.followLoads(loadCount);
  }, [gate, loadCount]);

  useEffect(() => {
    if (!view && (held.length > 0 || scene)) gate.revealAll();
  }, [gate, view, held, scene]);

  /* The game leaving flight covers every feed at once, so it is shown last:
     after the delayed view has reached it and every camera end that can be
     dated has been shown. */
  useEffect(() => {
    if (!view || !scene) return;
    const date = () => {
      const present = presentOf(view);
      if (present !== undefined) gate.dateScene(present);
    };
    date();
    const check = () => {
      const ut = gate.heldScene()?.ut;
      if (ut === undefined) return;
      if (ut === null) {
        date();
        return;
      }
      if (view.confirmedEdgeUt() < ut + END_REVEAL_MARGIN_SECONDS) return;
      if (gate.held().every((end) => end.undatable)) gate.revealScene();
    };
    check();
    const timer = setInterval(check, END_CHECK_MS);
    return () => clearInterval(timer);
    // biome-ignore lint/correctness/useExhaustiveDependencies: the held scene is dated once, when it is first seen
  }, [gate, view, scene === null]);

  if (!view) return null;
  return (
    <>
      {held.map((end) => (
        <HeldCameraEnd key={end.flightId} gate={gate} end={end} view={view} />
      ))}
    </>
  );
}

function HeldCameraEnd({
  gate,
  end,
  view,
}: Readonly<{ gate: CameraEndGate; end: HeldEnd; view: RevealClock }>) {
  const { flightId } = end;
  const site = useCameraSite(flightId);
  const groundRelease = useGroundRelease(flightId);
  const latest = useRef({ end, site, groundRelease });
  latest.current = { end, site, groundRelease };

  useEffect(() => {
    /* Kerbcast's clock sample can be a second old and telemetry can run behind
       it, so the end is dated by the later of the two presents. */
    const present = presentOf(view);
    if (present !== undefined) gate.date(flightId, present);
    const check = () => {
      const now = latest.current;
      gate.setUndatable(flightId, endUndatable(now.site, view));
      if (now.end.ut === null) {
        const again = presentOf(view);
        if (again !== undefined) gate.date(flightId, again);
        return;
      }
      /* A command camera drawn in the past sent nothing later than the last instant it drew, and that is what is left to play. */
      const lastDrawn =
        now.site.kind === "ground"
          ? getUplinkHandle<KerbcastDataSource>("kerbcast")?.recordedUpTo(flightId)
          : undefined;
      const due = cameraEndDue(
        {
          ut: Math.min(now.end.ut, lastDrawn ?? Number.POSITIVE_INFINITY),
          neverLive: now.end.neverLive,
          heldMs: Date.now() - now.end.heldAtMs,
        },
        now.site,
        view,
        now.groundRelease,
      );
      if (due) gate.reveal(flightId);
    };
    check();
    const timer = setInterval(check, END_CHECK_MS);
    return () => clearInterval(timer);
  }, [gate, flightId, view]);

  return null;
}
