import { NetworkNameMatch, type NetworkRule } from "@ksp-gonogo/kerbcast";

/** One place a network can watch from: a ground station or a craft. */
export interface MemberChoice {
  /** Identifies the member within a network: `station:<node name>` or `vessel:<persistentId>`. */
  key: string;
  name: string;
  /** What the game lists it as, such as Relay or Probe; "Ground station" for a station. */
  type: string;
  /** Home has no contact with this craft. */
  silent?: boolean;
}

/** One member of a saved network, with what the command centre knows of its view. */
export interface NetworkMember extends MemberChoice {
  /** The network's rule took this craft; it was not named. */
  byRule?: boolean;
  /** The picture comes from here. */
  onAir: boolean;
  /** Why it cannot see the craft, or `ok`; absent while nothing is known. */
  state?: string;
  /** The body in the way while `state` is `occluded`. */
  occluder?: string;
}

/** The craft a network is pointed at; null follows the active craft. */
export interface WatchedCraft {
  persistentId: number;
  name: string;
}

/** One camera network as the operator sees it. */
export interface CameraNetwork {
  id: string;
  /** Which saved version this is; a save over an older one is refused. */
  revision: number;
  name: string;
  watch: WatchedCraft | null;
  members: readonly NetworkMember[];
  /** The camera it runs as; absent where no command camera runs. */
  flightId?: number;
  /** The mod that made it, which alone can change it. */
  owner?: string;
  /** What it takes craft by, besides its named members. */
  rule?: NetworkRule;
  /** How many more craft match the rule than the network can hold. */
  ruleOmitted?: number;
}

/** A rule as the form holds it, which may not yet say enough to be saved. */
export interface RuleDraft {
  /** The craft types taken, by the game's names; empty takes any type but debris. */
  types: readonly string[];
  /** Whether a craft must, or must not, have a relay antenna; null asks nothing. */
  relay: boolean | null;
  /** Where the text must stand in the craft's name; null asks nothing. */
  nameMatch: NetworkNameMatch | null;
  nameText: string;
}

/** What the form edits. */
export interface NetworkDraft {
  name: string;
  /** The persistentId of the craft to watch; null follows the active craft. */
  watch: number | null;
  /** The keys of the chosen members. */
  members: readonly string[];
  /** The rule craft are taken by; null where the network has none. */
  rule: RuleDraft | null;
}

/** The longest name Kerbcast takes. */
export const MAX_NAME_LENGTH = 48;

/** The most members Kerbcast takes. */
export const MAX_MEMBERS = 64;

/** The longest rule text Kerbcast takes. */
export const MAX_RULE_TEXT = 64;

/** Every craft type a rule can name, in the order they are offered. */
export const RULE_TYPES = [
  "Relay",
  "Probe",
  "Station",
  "Ship",
  "Lander",
  "Base",
  "Rover",
  "Plane",
  "EVA",
  "Flag",
  "Debris",
  "SpaceObject",
  "DroppedPart",
  "DeployedScienceController",
  "DeployedSciencePart",
  "DeployedGroundPart",
  "Unknown",
] as const;

/* As the game writes a vessel type where the member's own name would run together. */
const TYPE_LABELS: Readonly<Record<string, string>> = {
  EVA: "Kerbal",
  SpaceObject: "Asteroid",
  DroppedPart: "Dropped part",
  DeployedScienceController: "Deployed science",
  DeployedSciencePart: "Science part",
  DeployedGroundPart: "Ground part",
};

/** The words for a craft type, from the game's name for it. */
export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type;
}

export const NAME_MATCH_LABELS: Readonly<Record<NetworkNameMatch, string>> = {
  [NetworkNameMatch.StartsWith]: "Starts with",
  [NetworkNameMatch.Contains]: "Contains",
  [NetworkNameMatch.EndsWith]: "Ends with",
};

export const EMPTY_RULE: RuleDraft = { types: [], relay: null, nameMatch: null, nameText: "" };

/** A saved rule as the form holds it. */
export function toRuleDraft(rule: NetworkRule | undefined): RuleDraft | null {
  if (!rule) return null;
  return {
    types: rule.vesselTypes ?? [],
    relay: rule.relayAntenna ?? null,
    nameMatch: rule.name?.match ?? null,
    nameText: rule.name?.text ?? "",
  };
}

/** The rule `draft` says, or null while it says nothing or names no text to look for. */
export function toRule(draft: RuleDraft): NetworkRule | null {
  const text = draft.nameText.trim();
  if (draft.nameMatch !== null && text === "") return null;
  const rule: NetworkRule = {
    ...(draft.types.length > 0 ? { vesselTypes: [...draft.types] } : {}),
    ...(draft.relay !== null ? { relayAntenna: draft.relay } : {}),
    ...(draft.nameMatch !== null ? { name: { match: draft.nameMatch, text } } : {}),
  };
  return Object.keys(rule).length > 0 ? rule : null;
}

export function sameRule(a: RuleDraft | null, b: RuleDraft | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.relay === b.relay &&
    a.nameMatch === b.nameMatch &&
    a.nameText === b.nameText &&
    a.types.length === b.types.length &&
    a.types.every((t) => b.types.includes(t))
  );
}

const NAME_MATCH_WORDS: Readonly<Record<NetworkNameMatch, string>> = {
  [NetworkNameMatch.StartsWith]: "starts with",
  [NetworkNameMatch.Contains]: "contains",
  [NetworkNameMatch.EndsWith]: "ends with",
};

const TYPE_PLURALS: Readonly<Record<string, string>> = {
  Relay: "relays",
  Probe: "probes",
  Station: "stations",
  Ship: "ships",
  Lander: "landers",
  Base: "bases",
  Rover: "rovers",
  Plane: "planes",
  EVA: "kerbals",
  Flag: "flags",
  Debris: "debris",
  SpaceObject: "asteroids",
  DroppedPart: "dropped parts",
  DeployedScienceController: "deployed science",
  DeployedSciencePart: "science parts",
  DeployedGroundPart: "ground parts",
  Unknown: "craft of unknown type",
};

/** What a rule takes, in words that follow "Takes", such as `relays or probes with a relay antenna`. */
export function ruleLabel(rule: NetworkRule): string {
  const types = (rule.vesselTypes ?? []).map((type) => TYPE_PLURALS[type] ?? type);
  const last = types.pop();
  let label = "any craft";
  if (last !== undefined) label = types.length > 0 ? `${types.join(", ")} or ${last}` : last;
  if (rule.relayAntenna !== undefined) {
    label += ` ${rule.relayAntenna ? "with" : "without"} a relay antenna`;
  }
  if (rule.name !== undefined) {
    label += `, name ${NAME_MATCH_WORDS[rule.name.match]} "${rule.name.text}"`;
  }
  return label;
}

/** The words for what a member sees, `ok` included. A code not listed reads as unable to see. */
export function memberStateLabel(member: Pick<NetworkMember, "state" | "occluder">): string {
  switch (member.state) {
    case "ok":
      return "Clear";
    case "occluded":
      return member.occluder ? `Blocked by ${member.occluder}` : "Blocked";
    case "belowHorizon":
      return "Below horizon";
    case "tooFar":
      return "Too far";
    case "noPath":
      return "No path home";
    case "subject":
      return "Is the target";
    case "disabled":
      return "Turned off";
    case "gone":
      return "Lost";
    case "noSubject":
      return "No target";
    default:
      return "No view";
  }
}

/** The words for a refused save or delete, by Kerbcast's code. */
export function refusalLabel(code: string): string {
  switch (code) {
    case "stale":
      return "Changed on another screen";
    case "notFound":
      return "Deleted on another screen";
    case "timeout":
      return "No reply from the game";
    case "notConnected":
      return "Kerbcast not connected";
    case "badRule":
      return "Matching rules not accepted";
    case "noVantages":
      return "Choose a member or set a matching rule";
    case "writeFailed":
      return "The game could not write the file";
    default:
      return "Refused by the game";
  }
}

const TYPE_ORDER = ["Relay", "Ground station"];

/** The members offered, in headed groups: relays, then ground stations, then every other craft. Empty groups are left out. */
export function groupChoices(
  choices: readonly MemberChoice[],
): { heading: string; choices: MemberChoice[] }[] {
  const headings = ["Relays", "Ground stations", "Other craft"];
  const groups = headings.map((heading) => ({ heading, choices: [] as MemberChoice[] }));
  for (const choice of choices) {
    const at = TYPE_ORDER.indexOf(choice.type);
    groups[at < 0 ? 2 : at].choices.push(choice);
  }
  return groups.filter((g) => g.choices.length > 0);
}

/** `draft`, made over `base`, moved on to `newer`: what the operator changed is kept, and the rest is as newly saved. */
export function rebaseDraft(draft: NetworkDraft, base: NetworkDraft, newer: NetworkDraft): NetworkDraft {
  const added = draft.members.filter((k) => !base.members.includes(k) && !newer.members.includes(k));
  const removed = base.members.filter((k) => !draft.members.includes(k));
  return {
    name: draft.name === base.name ? newer.name : draft.name,
    watch: draft.watch === base.watch ? newer.watch : draft.watch,
    members: [...newer.members.filter((k) => !removed.includes(k)), ...added],
    rule: sameRule(draft.rule, base.rule) ? newer.rule : draft.rule,
  };
}
