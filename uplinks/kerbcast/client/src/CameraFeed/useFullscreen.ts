import { useSyncExternalStore } from "react";

function subscribe(changed: () => void): () => void {
  document.addEventListener("fullscreenchange", changed);
  return () => document.removeEventListener("fullscreenchange", changed);
}

const read = () => document.fullscreenElement != null;

/** Whether anything on the page fills the screen now. */
export function useFullscreen(): boolean {
  return useSyncExternalStore(subscribe, read);
}
