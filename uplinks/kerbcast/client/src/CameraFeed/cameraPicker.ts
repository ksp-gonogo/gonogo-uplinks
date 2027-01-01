import {
  CameraKind,
  type CameraState,
  type KerbcastClient,
} from "@ksp-gonogo/kerbcast";
import { isCameraDestroyed, isNetworkCamera } from "@ksp-gonogo/kerbcast-react";

const NO_FLOWN_CAMERAS: ReadonlySet<number> = new Set();

/**
 * Whether the shared feed may choose this camera on its own, as the first live
 * one or when the displayed one goes away. A command camera is a ground feed
 * that follows a craft rather than a camera on it, so it is only ever shown
 * when the operator picks it.
 */
export function isAutoLatchable(camera: CameraState): boolean {
  return camera.kind !== CameraKind.Command;
}

/**
 * Whether the shared feed, left to choose a camera itself, has a camera it may
 * choose: a live one that is not a command camera. When it has none, the
 * command cameras are withheld from it so it shows nothing rather than one.
 */
export function hasAutoLatchableCamera(
  cameras: readonly CameraState[],
): boolean {
  return cameras.some((c) => !isCameraDestroyed(c) && isAutoLatchable(c));
}

/**
 * The cameras in picker order: live cameras first, grouped by craft, with
 * command cameras after the rest of the live ones so the shared feed's
 * first-live choice never lands on one, then destroyed cameras. The craft being
 * flown comes first, being the one whose cameras are the list; every other
 * craft follows in the order it first appears. Order within a craft is the
 * registry's, so camera numbering stays stable.
 *
 * `activeFlightIds` is the camera ids the craft being flown's own list names,
 * empty while that list has not been heard.
 */
export function orderCamerasForPicker<T extends CameraState>(
  cameras: readonly T[],
  activeFlightIds: ReadonlySet<number> = NO_FLOWN_CAMERAS,
): T[] {
  /* The craft being flown is told by its cameras, since another craft can have its name. */
  const craftRank = new Map<string, number>();
  for (const c of cameras) {
    if (!activeFlightIds.has(c.flightId) && !craftRank.has(c.vesselName)) {
      craftRank.set(c.vesselName, craftRank.size + 1);
    }
  }
  const size = craftRank.size + 1;
  const rank = (c: T) =>
    (isCameraDestroyed(c) ? 2 : isAutoLatchable(c) ? 0 : 1) * size +
    (activeFlightIds.has(c.flightId) ? 0 : (craftRank.get(c.vesselName) ?? 0));
  return [...cameras].sort((a, b) => rank(a) - rank(b));
}

/**
 * The flight ids the picker may offer. A destroyed camera is offered only while
 * it is the selected one (it keeps its last frame under SIGNAL LOST) or when no
 * camera is live, so lost cameras never crowd the live ones.
 */
export function selectableFlightIds(
  cameras: readonly CameraState[],
  selectedFlightId: number | null,
): Set<number> {
  const anyLive = cameras.some((c) => !isCameraDestroyed(c));
  return new Set(
    cameras
      .filter(
        (c) =>
          !anyLive || !isCameraDestroyed(c) || c.flightId === selectedFlightId,
      )
      .map((c) => c.flightId),
  );
}

/**
 * A view of the client whose camera registry is in picker order. The shared
 * feed lists cameras in the order its client reports them and offers no
 * ordering of its own, so the order is applied where it reads them.
 */
export function withPickerOrder(
  client: KerbcastClient,
  activeFlightIds: ReadonlySet<number> = NO_FLOWN_CAMERAS,
  kept: () => CameraState | undefined = () => undefined,
): KerbcastClient {
  /* The camera a tile is pinned to stays in the tile's list after it has left
     Kerbcast's, so the shared feed does not put another one in its place. */
  const listed = (cameras: readonly CameraState[]): CameraState[] => {
    const held = kept();
    const gone =
      held !== undefined && !cameras.some((c) => c.flightId === held.flightId);
    return orderCamerasForPicker(
      gone
        ? [...cameras, { ...held, supportsPan: false, supportsZoom: false }]
        : cameras,
      activeFlightIds,
    );
  };
  return new Proxy(client, {
    get(target, prop) {
      if (prop === "cameras") {
        return listed(target.cameras);
      }
      if (prop === "on") {
        return (event: string, handler: (...args: unknown[]) => void) =>
          (target.on as (e: string, h: (...a: unknown[]) => void) => () => void)(
            event,
            event === "cameras-change"
              ? (next: unknown) => handler(listed(next as CameraState[]))
              : handler,
          );
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/**
 * The live part camera a widget should move to when the part camera it holds
 * is gone: the same camera name and kind on a craft of the same name. `held`
 * is the last state seen for the held id. Returns null while the held camera is
 * still live, for command cameras (their id survives a relaunch) and for kerbal
 * face cameras, and when no such camera is live on that craft, so that a switch
 * to another craft never moves a tile onto one of its cameras. Among several
 * the lowest id wins, so the answer does not depend on the order the list
 * arrives in. `mayFollow` rules out cameras the caller knows are not a
 * replacement: two craft can share a name, so the name alone does not say that
 * one replaced the other.
 */
export function followedPartCameraId(
  cameras: readonly CameraState[],
  held: CameraState | undefined,
  mayFollow: (flightId: number) => boolean = () => true,
  heldDeleted = false,
): number | null {
  if (heldDeleted && held && isNetworkCamera(held)) return remadeNetworkId(cameras, held);
  if (!held || held.kind === CameraKind.Command || held.kind === CameraKind.Kerbal) {
    return null;
  }
  const current = cameras.find((c) => c.flightId === held.flightId);
  if (current && !isCameraDestroyed(current)) return null;
  const sameCraft = cameras
    .filter(
      (c) =>
        c.flightId !== held.flightId &&
        !isCameraDestroyed(c) &&
        c.cameraName === held.cameraName &&
        c.kind === held.kind &&
        c.vesselName === held.vesselName &&
        mayFollow(c.flightId),
    )
    .sort((a, b) => a.flightId - b.flightId);
  return sameCraft[0]?.flightId ?? null;
}

/* A network made again under a deleted one's name runs as a new camera; the lowest id wins. */
function remadeNetworkId(cameras: readonly CameraState[], held: CameraState): number | null {
  const current = cameras.find((c) => c.flightId === held.flightId);
  if (current && !isCameraDestroyed(current)) return null;
  const remade = cameras
    .filter(
      (c) =>
        c.flightId !== held.flightId &&
        !isCameraDestroyed(c) &&
        isNetworkCamera(c) &&
        c.vesselName === held.vesselName,
    )
    .sort((a, b) => a.flightId - b.flightId);
  return remade[0]?.flightId ?? null;
}
