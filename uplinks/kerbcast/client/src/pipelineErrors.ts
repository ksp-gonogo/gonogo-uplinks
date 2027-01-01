import { logger } from "@ksp-gonogo/sitrep-sdk";

const log = logger.tag("kerbcast:frame-delay");

/* An error from the delay worker comes as text, its name leading the message. */
function isInvalidState(error: unknown, text: string): boolean {
  return (
    (error instanceof Error && error.name === "InvalidStateError") ||
    text.startsWith("InvalidStateError:")
  );
}

/**
 * A reporter for the errors of one frame delay pipeline, made anew for each.
 * Once the frames it delays have ended, the picture it writes to is closed
 * too, so a frame still held has nowhere to go: that write is part of the end
 * and is not warned of. A failed write before the end, and any other error, is.
 */
export function createPipelineErrorReporter(): (error: unknown) => void {
  let ended = false;
  return (error) => {
    const text = error instanceof Error ? error.message : String(error);
    if (ended && isInvalidState(error, text)) {
      log.debug("held frame dropped, its picture has ended", { error: text });
      return;
    }
    if (text.includes("the frame source ended")) ended = true;
    log.warn("frame pipeline error", { error: text });
  };
}
