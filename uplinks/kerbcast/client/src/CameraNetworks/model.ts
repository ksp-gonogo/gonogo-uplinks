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
}

/** What the form edits. */
export interface NetworkDraft {
  name: string;
  /** The persistentId of the craft to watch; null follows the active craft. */
  watch: number | null;
  /** The keys of the chosen members. */
  members: readonly string[];
}

/** The longest name Kerbcast takes. */
export const MAX_NAME_LENGTH = 48;

/** The most members Kerbcast takes. */
export const MAX_MEMBERS = 64;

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
  };
}
