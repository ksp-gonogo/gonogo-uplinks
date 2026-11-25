import { getActiveTelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useState } from "react";

/**
 * A payload of the save, read off the stream client itself. A screen that is
 * planning answers a Topic about the game with nothing for what the plan does
 * not model, so the save's own terrain and coverage are read here instead.
 * `undefined` until the mod has sent the payload, and while no stream is up.
 */
export function useSavedLayer<T>(topic: string | undefined): T | undefined {
  const [payload, setPayload] = useState<T | undefined>(undefined);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setPayload(undefined);
    if (!topic) return;
    const client = getActiveTelemetryClient();
    if (!client) {
      /* The stream client is mounted by the app after its first paint, so ask again shortly. */
      const again = setTimeout(() => setRetry((n) => n + 1), 250);
      return () => clearTimeout(again);
    }
    return client.subscribe(topic, (value) => {
      setPayload((value ?? undefined) as T | undefined);
    });
  }, [topic, retry]);
  return payload;
}
