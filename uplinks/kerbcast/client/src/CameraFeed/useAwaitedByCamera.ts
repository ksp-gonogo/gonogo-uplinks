import { type TopicPayload, useLatestValue, useViewClockOptional } from "@ksp-gonogo/sitrep-sdk";
import { useRef } from "react";

interface Order {
  /** The game time of the first picture taken while this was so. */
  ut: number;
  /** The craft awaited by `Vessel.persistentId`, or `undefined` when the camera waits for none. */
  craft: number | undefined;
  behindSeconds: number;
}

/**
 * The craft a relay's own camera `cameraId` had been told to watch and did not
 * know yet when the picture from game time `pictureUt` was taken, by
 * `Vessel.persistentId`. `undefined` when it waited for none, and for a camera
 * network, whose news comes from each of its members. With no `pictureUt` it is
 * the craft awaited now. Used by the camera feed widget.
 */
export function useAwaitedByCamera(
  cameraId: number | undefined,
  pictureUt: number | undefined,
): number | undefined {
  const networks = useLatestValue<TopicPayload<"kerbcast.networks">>("kerbcast.networks");
  const nowUt = useViewClockOptional()?.utNowEstimate();
  const orders = useRef<{ cameraId: number | undefined; list: Order[] }>({ cameraId, list: [] });
  if (orders.current.cameraId !== cameraId) orders.current = { cameraId, list: [] };
  if (networks && nowUt !== undefined) {
    /* An order from later than now is of a timeline that a load or a revert has replaced. */
    const list = orders.current.list.filter((order) => order.ut <= nowUt);
    const last = list.at(-1);
    /* A mod from before this was said sends no list. */
    const entry = networks.awaitingCameras?.find((camera) => camera.cameraId === cameraId);
    if (!last || last.craft !== entry?.awaitedCraftId) {
      const behindSeconds = entry?.behindSeconds.magnitude ?? last?.behindSeconds ?? 0;
      list.push({ ut: nowUt - behindSeconds, craft: entry?.awaitedCraftId, behindSeconds });
    }
    const shown = inPicture(list, pictureUt);
    orders.current.list = shown ? list.slice(list.indexOf(shown)) : list;
  }
  return inPicture(orders.current.list, pictureUt)?.craft;
}

function inPicture(orders: readonly Order[], pictureUt: number | undefined): Order | undefined {
  return orders.filter((order) => pictureUt === undefined || order.ut <= pictureUt).at(-1);
}
