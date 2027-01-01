import { Badge } from "@ksp-gonogo/ui-kit";
import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import type { FeedFault } from "./feedFault.js";

/** Where the label is drawn: over a picture, over static, or centred on a cover that hides the picture. */
export type FaultLabelPlacement = "picture" | "static" | "centre";

const OVER_PICTURE: CSSProperties = {
  position: "absolute",
  top: "var(--gutter-overlay)",
  left: "var(--gutter-overlay)",
  /* Bounded on the right so a long label wraps inside the picture rather
     than running off it. */
  right: "var(--gutter-overlay)",
  display: "flex",
  // Above the SDK's noise and top gradient (2) and its action bar (3), below
  // the delayed controls: it is a label, not a scrim.
  zIndex: 3,
  pointerEvents: "none",
};

/* Over the static the label needs a solid ground of its own to be read. */
const OVER_STATIC: CSSProperties = {
  ...OVER_PICTURE,
  right: "auto",
  maxWidth: "calc(100% - 2 * var(--gutter-overlay))",
  borderRadius: "999px",
  background: "#000",
};

/*
 * Cover over the whole picture where the video cannot be delayed; no stream is
 * bound behind it, so no undelayed picture is ever seen. It sits over the video
 * and under Kerbcast's title and action bar (2 and 3), and is click-through so
 * hovering it still reveals them: the operator can always move to another
 * camera. The aim controls are withdrawn while it is up.
 */
const COVER: CSSProperties = {
  position: "absolute",
  inset: 0,
  zIndex: 1,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "var(--gap-related-comfortable)",
  padding: "var(--gutter-overlay)",
  textAlign: "center",
  background: "rgba(0, 0, 0, 0.92)",
  pointerEvents: "none",
};

const STYLES: Record<FaultLabelPlacement, CSSProperties> = {
  picture: OVER_PICTURE,
  static: OVER_STATIC,
  centre: COVER,
};

const LABEL: CSSProperties = { whiteSpace: "normal", minWidth: 0 };

/** The camera's name, which Kerbcast draws over the top left of the picture. */
const TITLE = "[data-kc-signal] h3";

/**
 * How far below the top of the feed the camera's name ends, in pixels, or null
 * where there is none. The name is one or two lines long, and on a narrow tile
 * it drops below the buttons. Its own overlay changes size in each case, so
 * that is what is watched. The place is kept while the name is faded out, so
 * the label does not jump when the pointer arrives.
 */
function useTitleBottom(feed: () => HTMLElement | null): number | null {
  const [title, setTitle] = useState<HTMLElement | null>(null);
  const [bottom, setBottom] = useState<number | null>(null);
  useLayoutEffect(() => {
    setTitle(feed()?.querySelector<HTMLElement>(TITLE) ?? null);
  });
  useLayoutEffect(() => {
    const box = feed();
    if (!title || !box) {
      setBottom(null);
      return;
    }
    const measure = () =>
      setBottom(Math.round(title.getBoundingClientRect().bottom - box.getBoundingClientRect().top));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    const overlay = title.parentElement?.parentElement;
    if (overlay) observer.observe(overlay);
    return () => observer.disconnect();
  }, [title]);
  return bottom;
}

/**
 * The words a camera feed shows for what is wrong with its picture, such as
 * NO SIGNAL, drawn in the top left below the camera's name. Useful for telling
 * the operator why the picture is stopped or missing. Used by the camera feed.
 */
export function FaultLabel({
  fault,
  placement,
}: Readonly<{ fault: FeedFault; placement: FaultLabelPlacement }>) {
  const ref = useRef<HTMLDivElement>(null);
  const titleBottom = useTitleBottom(() => ref.current?.parentElement ?? null);
  const below =
    placement !== "centre" && titleBottom !== null && titleBottom > 0
      ? { top: `calc(${titleBottom}px + var(--gap-related-comfortable))` }
      : undefined;
  return (
    <div ref={ref} role="status" aria-live="polite" style={{ ...STYLES[placement], ...below }}>
      <Badge tone={fault.tone} style={LABEL}>
        {fault.label}
      </Badge>
    </div>
  );
}
