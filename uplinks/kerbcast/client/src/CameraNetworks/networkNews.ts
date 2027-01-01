import {
  type TopicPayload,
  useLatestValue,
  useObservedVantage,
  useViewClockOptional,
} from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useMemo, useReducer, useRef } from "react";
import type { KerbcastNetwork, KerbcastNetworkMember, KerbcastNetworks } from "../__generated__/contract.js";
import { delayFromHome } from "../CameraFeed/cameraLink.js";
import { delayToHome, runOnScreen } from "../CameraFeed/networkRelease.js";
import { useCameraSites } from "../CameraFeed/useCameraSites.js";
import type { SiteRun } from "../siteRuns.js";

/** One reading of the networks, with the game time it reached this screen at. What it says was so `behindSeconds` earlier. */
export interface NetworksReading {
  ut: number;
  networks: readonly KerbcastNetwork[];
}

/** One running network as the news of it has reached the viewing centre. */
export interface NetworkNews {
  /** One way from the viewing centre to the member whose picture is on screen or on its way first, in seconds; null when it is not known. */
  delaySeconds: number | null;
  members: readonly KerbcastNetworkMember[];
  /** The craft the network has been told to watch and no member can see yet, by `Vessel.persistentId`, once that news has come with the picture. */
  awaitedCraftId?: number;
}

/**
 * Network `cameraId` as the viewing centre may show it at `nowUt`. Each
 * member's state is held for the way its news takes. The member on air follows
 * the picture on screen, which plays out what the last member sent and holds
 * its last frame until the next member's first arrives. A network drawn in the
 * past can go back to an earlier instant, and who is on air then follows what
 * was said last; what each member saw stays the latest that has arrived.
 *
 * `holdOf` is one way from the viewing centre to a member by its site key, null
 * while it is not known. Undefined when nothing has arrived.
 */
export function networkNews(
  readings: readonly NetworksReading[],
  cameraId: number | undefined,
  nowUt: number,
  holdOf: (siteKey: string) => number | null,
): NetworkNews | undefined {
  const held = readings.flatMap((r) => {
    const network = r.networks.find((n) => n.cameraId === cameraId);
    return network ? [{ ut: r.ut - behindOf(network), readUt: r.ut, network }] : [];
  });
  const newest = held.at(-1);
  if (!newest) return undefined;
  const latestFirst = [...held].sort((a, b) => a.ut - b.ut);
  const onAirSince = held.filter((h, i) => held.slice(i + 1).every((later) => later.ut > h.ut));
  const arrived = (ut: number, siteKey: string) => {
    const hold = holdOf(siteKey);
    return hold !== null && ut <= nowUt - hold;
  };
  const runs: SiteRun[] = [];
  onAirSince.forEach(({ ut, readUt, network }, i) => {
    const siteKey = network.members.find((m) => m.onAir)?.siteKey;
    if (siteKey !== undefined && siteKey !== runs.at(-1)?.siteKey) runs.push({ fromUt: ut, siteKey });
    const run = runs.at(-1);
    const next = onAirSince[i + 1];
    /* A reading stands until the next, and a picture that steps forward never shows what lies between. */
    if (run && next) run.toUt = Math.min(next.ut, next.readUt - (readUt - ut));
  });
  const shown = runs[runOnScreen(runs, nowUt, holdOf)];
  const onAir = shown && arrived(shown.fromUt, shown.siteKey) ? shown.siteKey : undefined;
  return {
    delaySeconds: shown ? holdOf(shown.siteKey) : null,
    awaitedCraftId:
      (shown && newestOf(onAirSince, ({ ut }) => arrived(ut, shown.siteKey))?.network.awaitedCraftId) ?? undefined,
    members: newest.network.members.map((member) => {
      const told = newestOf(latestFirst, ({ ut }) => arrived(ut, member.siteKey))?.network.members.find(
        (m) => m.siteKey === member.siteKey,
      );
      /* No signal and no delay ever known: home has heard nothing from it at all. */
      const silent = member.state === "noPath" && holdOf(member.siteKey) === null;
      return {
        ...member,
        state: silent ? member.state : told?.state,
        occluder: told?.occluder,
        onAir: member.siteKey === onAir,
      };
    }),
  };
}

/** How long before it was read what is said of `network` was so, in seconds. */
export function behindOf(network: Partial<Pick<KerbcastNetwork, "behindSeconds">>): number {
  return network.behindSeconds?.magnitude ?? 0;
}

function newestOf<T>(items: readonly T[], when: (item: T) => boolean): T | undefined {
  return items.filter(when).at(-1);
}

/** Real milliseconds between looks at news still on its way. */
const RELEASE_CHECK_MS = 500;

/**
 * The camera networks as the news of them reaches the viewing centre: which
 * craft home knows of, and each running network by its camera id. Used by the
 * networks dialog of the camera feed.
 */
export function useNetworkNews(): {
  networks: KerbcastNetworks | undefined;
  newsOf: (cameraId: number | undefined) => NetworkNews | undefined;
} {
  const networks = useLatestValue<TopicPayload<"kerbcast.networks">>("kerbcast.networks");
  const roster = useLatestValue<TopicPayload<"commandCentre.roster">>("commandCentre.roster");
  const separation = useLatestValue<TopicPayload<"commandCentre.separation">>(
    "commandCentre.separation",
  );
  const vantage = useObservedVantage();
  const clock = useViewClockOptional();
  const readings = useRef<NetworksReading[]>([]);
  const [, look] = useReducer((n: number) => n + 1, 0);

  const sites = useCameraSites();
  const holdOf = useMemo(() => {
    const fromHome = delayFromHome(roster, separation, vantage, sites);
    return (siteKey: string) => {
      const toHome = delayToHome(siteKey, roster, separation, sites);
      return fromHome == null || toHome === null ? null : fromHome + toHome;
    };
  }, [roster, separation, vantage, sites]);

  const nowUt = clock?.utNowEstimate();
  const last = useRef<KerbcastNetworks | undefined>(undefined);
  if (networks && nowUt !== undefined && last.current !== networks) {
    last.current = networks;
    /* A reading from later than now is of a timeline that a load or a revert has replaced. */
    readings.current = [
      ...readings.current.filter((r) => r.ut <= nowUt),
      { ut: nowUt, networks: networks.networks },
    ];
  }
  const longest = Math.max(
    0,
    ...readings.current.flatMap((r) =>
      r.networks.flatMap((n) => n.members.map((m) => holdOf(m.siteKey) ?? 0)),
    ),
  );
  if (nowUt !== undefined) {
    const oldest = newestOf(readings.current, (r) => r.ut <= nowUt - longest)?.ut;
    if (oldest !== undefined) readings.current = readings.current.filter((r) => r.ut >= oldest);
  }
  /* Started by the list itself, not by a figure worked out from the clock: React may drop the effects of a draw in
     which no state changed and still remember what they were given. */
  const running = (networks?.networks.length ?? 0) > 0;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(look, RELEASE_CHECK_MS);
    return () => clearInterval(timer);
  }, [running]);

  return {
    networks,
    newsOf: (cameraId) =>
      nowUt === undefined ? undefined : networkNews(readings.current, cameraId, nowUt, holdOf),
  };
}
