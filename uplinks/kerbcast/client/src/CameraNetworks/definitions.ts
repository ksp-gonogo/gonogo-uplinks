import {
  type CommandVantage,
  CommandAimKind,
  CommandVantageKind,
  type CatalogVessel,
  type NetworkDefinition,
  type NetworkVantageSpec,
  type SaveNetworkSpec,
  type SiteCatalogPayload,
} from "@ksp-gonogo/kerbcast";
import { CatalogContact, type CatalogEntry, VesselType } from "@ksp-gonogo/sitrep-sdk";
import type { KerbcastNetwork, KerbcastNetworks } from "../__generated__/contract.js";
import type { NetworkNews } from "./networkNews.js";
import {
  type CameraNetwork,
  type MemberChoice,
  type NetworkDraft,
  type NetworkMember,
  sameRule,
  toRule,
  toRuleDraft,
  typeLabel,
  type WatchedCraft,
} from "./model.js";

/** A craft the command centre knows of, by the id Kerbcast names it with. */
export interface KnownCraft {
  persistentId: number;
  name: string;
  /** The game's name for the craft type. */
  type: string;
  silent: boolean;
  lost: boolean;
}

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
          type: VesselType[entry.vesselType] ?? "Unknown",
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

/** What a rule is counted over: the craft the command centre knows of, and which of them Kerbcast lists with their antennas. */
export interface RuleCraft {
  /** Every craft known of and not lost, under the command centre's name and type for it. */
  known: CatalogVessel[];
  /** Those whose relay antenna is known. */
  listed: CatalogVessel[];
  /** Kerbcast cut its list short, so a count that asks about antennas may be low. */
  cutShort: boolean;
}

/** The craft a rule is counted over. Kerbcast's list only supplies the antenna: which craft exist is the command centre's word. */
export function ruleCraft(
  catalog: SiteCatalogPayload | null,
  craft: readonly KnownCraft[],
): RuleCraft {
  const antennas = new Map(catalog?.vessels?.map((v) => [v.persistentId, v]));
  const known: CatalogVessel[] = [];
  const listed: CatalogVessel[] = [];
  for (const c of craft) {
    if (c.lost) continue;
    const own = antennas.get(c.persistentId);
    const seen = {
      ...own,
      persistentId: c.persistentId,
      name: c.name,
      vesselType: c.type,
    } as CatalogVessel;
    known.push(seen);
    if (own) listed.push(seen);
  }
  return { known, listed, cutShort: (catalog?.vesselsOmitted ?? 0) > 0 };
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
      type: typeLabel(c.type),
      silent: c.silent,
    })),
  ];
}

/**
 * The craft a running network watches, by `Vessel.persistentId`, or null for the
 * active craft. Undefined while the mod does not say, as for a network that does
 * not run.
 */
export function watchedNow(
  networks: KerbcastNetworks | undefined,
  cameraId: number | undefined,
): number | null | undefined {
  const running: Partial<KerbcastNetwork> | undefined = networks?.networks.find(
    (n) => n.cameraId === cameraId,
  );
  return running?.watchesActiveCraft ? null : (running?.watchedCraftId ?? undefined);
}

/** What Kerbcast has saved the network to watch: a craft by `Vessel.persistentId`, or null for the active craft. */
export function savedWatch(definition: NetworkDefinition): number | null {
  return definition.watch?.kind === CommandAimKind.Vessel ? (definition.watch.persistentId ?? null) : null;
}

/** A saved network as the operator sees it, watching `watched`. A craft the command centre does not know of is not named. */
export function toCameraNetwork(
  definition: NetworkDefinition,
  choices: readonly MemberChoice[],
  craft: readonly KnownCraft[],
  running?: NetworkNews,
  watched: number | null = savedWatch(definition),
): CameraNetwork {
  const watch: WatchedCraft | null =
    watched === null
      ? null
      : {
          persistentId: watched,
          name: craft.find((c) => c.persistentId === watched)?.name ?? "Unknown craft",
        };
  const member = (spec: NetworkVantageSpec): NetworkMember => {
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
  };
  const named = definition.vantages.map(member);
  const taken = new Set(named.map((m) => m.key));
  const byRule = (definition.ruleMembers ?? [])
    .filter((spec) => !taken.has(memberKey(spec.vantage)) && hasReached(spec.vantage, craft, running))
    .map((spec) => ({ ...member(spec), byRule: true }));
  return {
    id: definition.networkId,
    revision: definition.revision ?? 0,
    name: definition.name,
    watch,
    flightId: definition.flightId,
    owner: definition.owner,
    rule: definition.rule,
    ruleOmitted: definition.ruleMembersOmitted,
    members: [...named, ...byRule],
  };
}

/*
 * A craft the rule has taken joins the list once the command centre knows of
 * it and, where the network is running, once word of it as a member is in.
 */
function hasReached(
  vantage: CommandVantage,
  craft: readonly KnownCraft[],
  running: NetworkNews | undefined,
): boolean {
  if (vantage.kind !== CommandVantageKind.Vessel) return true;
  if (!craft.some((c) => c.persistentId === vantage.persistentId)) return false;
  return (
    running === undefined ||
    running.members.some((m) => m.craftId === vantage.persistentId && m.state !== undefined)
  );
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
  /* A rule the operator has not touched is not sent, so Kerbcast keeps what it has. */
  const ruleChanged = !sameRule(draft.rule, toRuleDraft(definition?.rule));
  return {
    ...(ruleChanged ? { rule: draft.rule ? toRule(draft.rule) : null } : {}),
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
