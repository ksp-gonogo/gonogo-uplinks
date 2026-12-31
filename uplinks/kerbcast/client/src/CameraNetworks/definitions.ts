import {
  type CommandVantage,
  CommandAimKind,
  CommandVantageKind,
  type NetworkDefinition,
  type NetworkVantageSpec,
  type SaveNetworkSpec,
  type SiteCatalogPayload,
} from "@ksp-gonogo/kerbcast";
import { CatalogContact, type CatalogEntry, VesselType } from "@ksp-gonogo/sitrep-sdk";
import type { KerbcastNetworks } from "../__generated__/contract.js";
import type { NetworkNews } from "./networkNews.js";
import type { CameraNetwork, MemberChoice, NetworkDraft, WatchedCraft } from "./model.js";

/** A craft the command centre knows of, by the id Kerbcast names it with. */
export interface KnownCraft {
  persistentId: number;
  name: string;
  type: string;
  silent: boolean;
  lost: boolean;
}

/* As the game writes a vessel type where the member's own name would run together. */
const TYPE_NAMES: Partial<Record<VesselType, string>> = {
  [VesselType.DeployedScienceController]: "Deployed science",
};

/**
 * Every craft the command centre lists that can be named to Kerbcast, by name.
 * The catalogue decides what is known; the networks reading only gives each
 * craft's other id.
 */
export function knownCraft(
  catalog: readonly CatalogEntry[] | undefined,
  networks: KerbcastNetworks | undefined,
): KnownCraft[] {
  const ids = new Map(networks?.craft.map((c) => [c.vesselId.replace(/^vessel:/, ""), c.craftId]));
  return (catalog ?? [])
    .flatMap((entry) => {
      const persistentId = ids.get(entry.vesselId);
      if (persistentId === undefined) return [];
      const lost = entry.contact === CatalogContact.Lost || entry.contact === CatalogContact.Gone;
      return [
        {
          persistentId,
          name: entry.name,
          type: TYPE_NAMES[entry.vesselType] ?? VesselType[entry.vesselType] ?? "Craft",
          silent: entry.contact === CatalogContact.Silent || entry.contact === CatalogContact.Overdue,
          lost,
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const vesselKey = (persistentId: number) => `vessel:${persistentId}`;

/** What a saved vantage is keyed by; a vantage that is neither a station nor a craft is keyed by its whole content. */
export function memberKey(vantage: CommandVantage): string {
  switch (vantage.kind) {
    case CommandVantageKind.Station:
      return `station:${vantage.station ?? ""}`;
    case CommandVantageKind.Vessel:
      return vesselKey(vantage.persistentId ?? 0);
    default:
      return `other:${JSON.stringify(vantage)}`;
  }
}

/** Every ground station the game has turned on, then every craft the command centre knows of. */
export function memberChoices(
  catalog: SiteCatalogPayload | null,
  craft: readonly KnownCraft[],
): MemberChoice[] {
  return [
    ...(catalog?.stations ?? [])
      .filter((s) => s.enabled)
      .map((s) => ({ key: `station:${s.nodeName}`, name: s.displayName, type: "Ground station" })),
    ...craft.filter((c) => !c.lost).map((c) => ({
      key: vesselKey(c.persistentId),
      name: c.name,
      type: c.type,
      silent: c.silent,
    })),
  ];
}

/** A saved network as the operator sees it. A craft the command centre does not know of is not named. */
export function toCameraNetwork(
  definition: NetworkDefinition,
  choices: readonly MemberChoice[],
  craft: readonly KnownCraft[],
  running?: NetworkNews,
): CameraNetwork {
  const watched = definition.watch?.kind === CommandAimKind.Vessel ? definition.watch.persistentId : undefined;
  const watch: WatchedCraft | null =
    watched === undefined
      ? null
      : {
          persistentId: watched,
          name: craft.find((c) => c.persistentId === watched)?.name ?? "Unknown craft",
        };
  return {
    id: definition.networkId,
    revision: definition.revision ?? 0,
    name: definition.name,
    watch,
    flightId: definition.flightId,
    owner: definition.owner,
    members: definition.vantages.map((spec) => {
      const key = memberKey(spec.vantage);
      const listed = choices.find((c) => c.key === key);
      const station = spec.vantage.kind === CommandVantageKind.Station;
      return {
        key,
        name: spec.label ?? listed?.name ?? (station ? (spec.vantage.station ?? "") : "Unknown craft"),
        type: listed?.type ?? (station ? "Ground station" : "Craft"),
        silent: listed?.silent,
        ...memberView(spec.vantage, craft, running),
      };
    }),
  };
}

/** What the command centre knows of one member's view, from the running network. */
function memberView(
  vantage: CommandVantage,
  craft: readonly KnownCraft[],
  running: NetworkNews | undefined,
): { onAir: boolean; state?: string; occluder?: string } {
  const isCraft = vantage.kind === CommandVantageKind.Vessel;
  if (isCraft && craft.some((c) => c.persistentId === vantage.persistentId && c.lost)) {
    return { onAir: false, state: "gone" };
  }
  const member = running?.members.find((m) =>
    isCraft ? m.craftId === vantage.persistentId : m.craftId == null && m.siteKey === vantage.station,
  );
  return {
    onAir: member?.onAir ?? false,
    state: member?.state ?? undefined,
    occluder: member?.occluder ?? undefined,
  };
}

/** The save that turns `definition` into `draft`, keeping every setting the form does not show. `edited` is the version the draft was made over, or null for a new network. */
export function toSaveSpec(
  definition: NetworkDefinition | null,
  draft: NetworkDraft,
  edited: Pick<CameraNetwork, "id" | "revision"> | null,
): SaveNetworkSpec {
  const kept = new Map(definition?.vantages.map((spec) => [memberKey(spec.vantage), spec]));
  return {
    networkId: edited?.id,
    baseRevision: edited?.revision,
    name: draft.name.trim() || undefined,
    watch:
      draft.watch === null
        ? undefined
        : { kind: CommandAimKind.Vessel, persistentId: draft.watch },
    vantages: draft.members.map((key) => kept.get(key) ?? { vantage: vantageOf(key) }),
    options: definition?.options,
  } satisfies SaveNetworkSpec & { vantages: NetworkVantageSpec[] };
}

function vantageOf(key: string): CommandVantage {
  const at = key.indexOf(":");
  const id = key.slice(at + 1);
  return key.slice(0, at) === "station"
    ? { kind: CommandVantageKind.Station, station: id }
    : { kind: CommandVantageKind.Vessel, persistentId: Number(id) };
}
