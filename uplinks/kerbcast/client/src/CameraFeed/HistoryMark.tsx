import { Tooltip } from "@ksp-gonogo/ui-kit";
import type { CSSProperties } from "react";

/** What the mark says on hover and focus, and its accessible name. */
export const HISTORY_MARK_TEXT = "Rebuilt from game data; some elements may be wrong";

/* Half the 16 px clock icon it replaced, in the very corner, so it stays
   quiet. Grey rather than the modelled blue: the picture is rebuilt, not a
   figure a model carried to now. */
const SIZE = 8;

const MARK: CSSProperties = {
  position: "absolute",
  left: "3px",
  bottom: "3px",
  zIndex: 3,
  display: "flex",
  lineHeight: 0,
  color: "rgb(160 160 160)",
  filter: "drop-shadow(0 0 1px #000)",
};

/**
 * A small grey triangle in the bottom-left corner of a camera picture that was
 * drawn from Kerbcast's record of an earlier instant rather than live, with
 * "Rebuilt from game data; some elements may be wrong" on hover and focus.
 * Useful for telling the operator that what they see is a reconstruction.
 * Used by the camera feed.
 */
export function HistoryMark() {
  return (
    <Tooltip text={HISTORY_MARK_TEXT} focusable announce={false} placement="above">
      <span data-kc-history-mark="" style={MARK} role="img" aria-label={HISTORY_MARK_TEXT}>
        <svg width={SIZE} height={SIZE} viewBox="0 0 8 8" aria-hidden="true">
          <path d="M4 0.5 L7.5 7.5 L0.5 7.5 Z" fill="currentColor" />
        </svg>
      </span>
    </Tooltip>
  );
}
