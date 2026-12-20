import type { CameraState } from "@ksp-gonogo/kerbcast";
import { getUplinkHandle, logger } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useRef } from "react";
import type { KerbcastDataSource } from "../KerbcastDataSource.js";
import { inboundStats } from "./useFeedStallWatch.js";

/** How often a bound feed's received video rate is logged, in milliseconds. */
export const RATE_LOG_MS = 5000;

/** Which step of Kerbcast's resolution ladder a camera is rendering on. */
export type FeedRung = "full" | "reduced" | "unknown";

/**
 * The rung a camera is on: "full" while it renders at the size asked of it,
 * "reduced" once Kerbcast has scaled it below that to shed load, "unknown"
 * before the camera's state is heard.
 */
export function feedRung(camera: CameraState | undefined): FeedRung {
  if (!camera) return "unknown";
  const rendered = camera.renderWidth * camera.renderHeight;
  const asked = camera.operatorWidth * camera.operatorHeight;
  return rendered < asked ? "reduced" : "full";
}

/**
 * Logs, under the `kerbcast:rate` tag and every {@link RATE_LOG_MS} while a
 * camera is bound, one line of the form `cam=<id> rung=<rung> kbps=<n>`: the
 * video the browser received for that camera in the last interval, in
 * kilobits per second, and the rung of Kerbcast's resolution ladder it is on.
 * An interval where the peer's counter went backwards, as after a reconnect,
 * logs nothing. Used by the camera feed.
 */
export function useFeedRateMeter(
  flightId: number | null,
  camera: CameraState | undefined,
): void {
  const rung = useRef<FeedRung>("unknown");
  rung.current = feedRung(camera);

  useEffect(() => {
    if (flightId === null) return;
    const log = logger.tag("kerbcast:rate");
    let last: { bytes: number; at: number } | null = null;
    let stopped = false;

    const sample = async () => {
      const client = getUplinkHandle<KerbcastDataSource>("kerbcast")?.getClient();
      if (!client) return;
      const stats = (await inboundStats(client)).get(flightId);
      if (stopped) return;
      const now = performance.now();
      if (!stats) {
        last = null;
        return;
      }
      const previous = last;
      last = { bytes: stats.bytesReceived, at: now };
      if (!previous || stats.bytesReceived < previous.bytes) return;
      const seconds = (now - previous.at) / 1000;
      if (seconds <= 0) return;
      const kbps = Math.round(((stats.bytesReceived - previous.bytes) * 8) / 1000 / seconds);
      log.info(`cam=${flightId} rung=${rung.current} kbps=${kbps}`);
    };

    void sample();
    const timer = setInterval(() => {
      void sample();
    }, RATE_LOG_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [flightId]);
}
