import type { CSSProperties } from "react";

/* The shared feed's own "Waiting for target" badge, which it draws only for a camera with no craft at all. */
const BADGE: CSSProperties = {
  position: "absolute",
  bottom: 8,
  left: "50%",
  transform: "translateX(-50%)",
  zIndex: 2,
  maxWidth: "calc(100% - 16px)",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  padding: "2px 6px",
  background: "rgba(0, 0, 0, 0.6)",
  border: "1px solid rgba(255, 255, 255, 0.4)",
  borderRadius: 3,
  color: "rgba(255, 255, 255, 0.9)",
  fontSize: 10,
  fontWeight: 600,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  textShadow: "0 1px 2px rgba(0, 0, 0, 0.9)",
  pointerEvents: "none",
};

/**
 * The "Waiting for target" line over a camera network's picture while it still
 * shows the craft before the one it was told to watch. Useful for telling the
 * operator that the order has arrived and no member can see the new craft yet.
 * Used by the camera feed.
 */
export function WaitingForTarget() {
  return (
    <div role="status" aria-live="polite" style={BADGE}>
      Waiting for target
    </div>
  );
}
