import { getActiveTelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useState } from "react";

/**
 * A payload of the save, read off the stream client itself. A screen that is
 * planning answers a Topic about the game with nothing for what the plan does
 * not model, so the save's own terrain and coverage are read here instead.
 * `undefined` until the mod has sent the payload, and while no stream is up.
 */
export function useSavedLayer<T>(topic: string | readonly string[] | undefined): T | undefined {
  const [payload, setPayload] = useState<T | undefined>(undefined);
  const [retry, setRetry] = useState(0);
  const key = typeof topic === "string" ? topic : topic?.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the topics are named by `key`, so a new array of the same topics does not resubscribe
  useEffect(() => {
    setPayload(undefined);
    const topics = typeof topic === "string" ? [topic] : (topic ?? []);
    if (topics.length === 0) return;
    const client = getActiveTelemetryClient();
    if (!client) {
      /* The stream client is mounted by the app after its first paint, so ask again shortly. */
      const again = setTimeout(() => setRetry((n) => n + 1), 250);
      return () => clearTimeout(again);
    }
    /* Whichever topic answers first or last is the payload: a body is published on one of them in a scene. */
    const offs = topics.map((t) =>
      client.subscribe(t, (value) => {
        setPayload((value ?? undefined) as T | undefined);
      }),
    );
    return () => {
      for (const off of offs) off();
    };
  }, [key, retry]);
  return payload;
}
