import type { KerbcastCameraHandle, KerbcastClient } from "@ksp-gonogo/kerbcast";
import { useCallback, useEffect, useSyncExternalStore } from "react";

interface FacePicture {
  /** Whether Kerbcast has drawn no frame of the video it now receives. */
  undecoded: boolean;
  listeners: Set<() => void>;
}

/* One record per camera for as long as Kerbcast keeps it, so a spotlight opened on a stopped picture knows what the cell knows. */
const pictures = new WeakMap<KerbcastCameraHandle, FacePicture>();

/*
 * Kerbcast says a camera is stalled both before the first frame of new video
 * and when frames stop after one, and holds the last frame only in the second
 * case. New video ends any stall, so the first stall after it is the wait for
 * a first frame, and the end of that stall is the frame.
 */
function pictureOf(camera: KerbcastCameraHandle): FacePicture {
  const known = pictures.get(camera);
  if (known) return known;
  const picture: FacePicture = { undecoded: camera.stalled, listeners: new Set() };
  let newVideo = true;
  const changed = () => {
    for (const listener of picture.listeners) listener();
  };
  const onVideo = () => {
    newVideo = true;
    changed();
  };
  camera.on("source", onVideo);
  camera.on("stream", onVideo);
  camera.on("stall", (stalled) => {
    picture.undecoded = stalled && newVideo;
    if (stalled) newVideo = false;
    changed();
  });
  pictures.set(camera, picture);
  return picture;
}

/**
 * Whether Kerbcast has no picture of a kerbal to draw: it receives no video of
 * them, or has decoded no frame of it yet. A frame's stamp can arrive and come
 * due without its picture, so a released stamp does not say there is one. Used
 * by the crew face, which draws the kerbal's initial meanwhile.
 *
 * It also turns off the static Kerbcast draws over a camera whose video stops,
 * so a face that stops keeps its last picture.
 */
export function useNoFacePicture(client: KerbcastClient, flightId: number): boolean {
  const camera = client.camera(flightId);
  useEffect(() => camera.setShowStatic(false), [camera]);
  const subscribe = useCallback(
    (onChange: () => void) => {
      const { listeners } = pictureOf(camera);
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    [camera],
  );
  return useSyncExternalStore(
    subscribe,
    () => pictureOf(camera).undecoded || (camera.mediaStream !== null && !camera.hasSource),
  );
}
