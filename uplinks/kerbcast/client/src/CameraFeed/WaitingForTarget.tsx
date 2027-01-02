import type { CSSProperties } from "react";

/* The shared feed's own "Waiting for target" badge, which it draws only for a camera with no craft at all. */
const BADGE: CSSProperties = {
  position: "absolute",
  bottom: 8,
  /* Wraps between the zoom column at bottom left and the pan pad at bottom right. */
  left: 44,
  right: 64,
  width: "fit-content",
  maxWidth: "calc(100% - 108px)",
  minWidth: "min-content",
  margin: "0 auto",
  zIndex: 2,
  textAlign: "center",
  textWrap: "balance",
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
 * The "Waiting for target" line over the picture of a camera network or of a
 * relay's own camera while it still shows the craft before the one it was told
 * to watch. Useful for telling the operator that the order has arrived and the
 * new craft cannot be seen yet.
 * Used by the camera feed.
 */
export function WaitingForTarget() {
  return (
    <div role="status" aria-live="polite" style={BADGE}>
      Waiting for target
    </div>
  );
}
