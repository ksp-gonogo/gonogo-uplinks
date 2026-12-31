import { useEffect, useState } from "react";

/**
 * Whether the `<video>` inside `wrap` has been given a new stream that has put
 * no frame on it yet, so the element is black. Kerbcast's own report of a
 * camera does not say so where only the delayed stream was rebuilt. Useful for
 * drawing something over the picture until its first frame. Used by the camera
 * feed.
 */
export function useVideoEmpty(wrap: HTMLElement | null): boolean {
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    if (!wrap) return;
    /* Media events do not bubble, so they are caught on the way down. */
    const emptied = () => setEmpty(true);
    const filled = () => setEmpty(false);
    wrap.addEventListener("emptied", emptied, true);
    wrap.addEventListener("loadeddata", filled, true);
    return () => {
      wrap.removeEventListener("emptied", emptied, true);
      wrap.removeEventListener("loadeddata", filled, true);
      setEmpty(false);
    };
  }, [wrap]);
  return empty;
}
