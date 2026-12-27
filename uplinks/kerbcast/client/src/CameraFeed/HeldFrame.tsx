import { type CSSProperties, useEffect, useRef, useState } from "react";

/** How often the picture on screen is copied aside, in milliseconds. */
export const HELD_FRAME_SAMPLE_MS = 1000;

const HELD_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  zIndex: 1,
  objectFit: "contain",
  pointerEvents: "none",
  background: "#000",
};

/**
 * Keeps a copy of the picture a camera feed last presented, so a feed whose
 * video connection has gone can go on showing it. While `sampling` is true the
 * `<video>` inside `wrap` is copied about once a second, so the copy is never
 * newer than what the signal delay has released to the screen. The copy is
 * dropped when the camera changes, and while `discard` is true, as it is while
 * the game rebuilds the craft. `held` is true once a copy exists, and `frame`
 * is that copy. Used by the camera feed.
 */
export function useHeldFrame(
  flightId: number | null,
  wrap: HTMLElement | null,
  sampling: boolean,
  discard = false,
): { held: boolean; frame: HTMLCanvasElement | null } {
  const frameRef = useRef<HTMLCanvasElement | null>(null);
  const [held, setHeld] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the camera id is the trigger, not a value read
  useEffect(() => {
    frameRef.current = null;
    setHeld(false);
  }, [flightId]);

  useEffect(() => {
    if (!discard) return;
    frameRef.current = null;
    setHeld(false);
  }, [discard]);

  useEffect(() => {
    if (!sampling || !wrap || flightId === null) return;
    const copy = () => {
      const video = wrap.querySelector("video");
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      const canvas = frameRef.current ?? document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext?.("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frameRef.current = canvas;
      setHeld(true);
    };
    const timer = setInterval(copy, HELD_FRAME_SAMPLE_MS);
    return () => clearInterval(timer);
  }, [sampling, wrap, flightId]);

  return { held, frame: frameRef.current };
}

/**
 * The last picture a camera feed presented, drawn still over the whole picture
 * while the video connection has nothing to show. Used by {@link CameraFeed}
 * when a fault outside the game has left the feed with no stream.
 */
export function HeldFrame({ frame }: Readonly<{ frame: HTMLCanvasElement }>) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = frame.width;
    canvas.height = frame.height;
    canvas.getContext?.("2d")?.drawImage(frame, 0, 0);
  }, [frame]);
  return <canvas ref={ref} data-kc-held-frame="" aria-hidden="true" style={HELD_STYLE} />;
}
