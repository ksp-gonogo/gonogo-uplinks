import type {
  PredictionControlRule,
  PredictionControlUnit,
  PredictionGap,
  PredictionModel,
  PredictionResourceRate,
  TopicPayload,
} from "@ksp-gonogo/sitrep-sdk";

/** The id of RP-1's model of a craft in the vehicle editor. */
export const RP1_AVIONICS_MODEL = "rp1.avionics";

const CHARGE = "ElectricCharge";

const finite = (v: unknown): number | undefined => {
  if (v === null || v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

type Unit = NonNullable<TopicPayload<"rp1.editorAvionics">["units"]>[number];

/**
 * What the avionics of a craft in the editor come to through a predicted flight
 * under RP-1's rules:
 *
 * - the craft cannot be steered while it weighs more than the most one part's
 *   avionics control, with launch clamps left out, unless a command part with no
 *   avionics and the crew it needs is on it (launch clamps carry one, so a craft
 *   on the pad is held controlled until it lifts). The units on one part add up,
 *   those on different parts do not, and a unit that is dropped controls
 *   nothing. While it cannot be steered the throttle can only be full or cut
 * - a unit not rated interplanetary controls nothing past the near-Earth range
 *   or about another body, and the flight is marked where the craft first
 *   leaves that range with such a unit on it
 * - no unit works while the craft holds no charge
 * - each unit draws its enabled power from electric charge, as the command
 *   module's own draw is zeroed by RP-1. With no crew in its part, a unit
 *   switched off draws its disabled power, and one that can be switched off
 *   draws it while the craft coasts on rails. A dead unit draws nothing
 *
 * A figure that was not read is named in the model's gaps. Where it decides a
 * draw the enabled one is taken, and where it decides a range or a command
 * part's control, the range is not applied and the part does not control.
 *
 * `null` while the editor has no craft or the craft has no avionics and no
 * command part.
 */
export function buildAvionicsModel(topics: {
  "rp1.editorAvionics"?: TopicPayload<"rp1.editorAvionics">;
}): PredictionModel | null {
  const read = topics["rp1.editorAvionics"];
  if (!read) return null;
  const units: readonly Unit[] = read.units ?? [];
  const commands = read.commandPartIds ?? [];
  if (units.length === 0 && commands.length === 0) return null;

  const body = read.nearBody ?? undefined;
  const nearAltitude = finite(read.nearAltitude);
  const near =
    body !== undefined && nearAltitude !== undefined
      ? { body, altitude: nearAltitude }
      : undefined;
  /* The home world is named as the game names it. With no name read there is no range to leave either, so the words do not name one. */

  const gaps: PredictionGap[] = [];
  const live = units.filter((u) => u.partId && u.dead !== true);
  const rangeUnread = live.some(
    (u) => u.interplanetary !== true && (u.interplanetary == null || !near),
  );
  if (rangeUnread)
    gaps.push({
      id: "rp1.avionics.range-not-known",
      label: near
        ? "Where the avionics stop working is not known, as a unit's rating was not read"
        : "Where the avionics stop working is not known, as the home world's range was not read",
    });
  const unknownCommands = read.unknownCommandPartIds ?? [];
  if (unknownCommands.length > 0)
    gaps.push({
      id: "rp1.avionics.command-not-known",
      label: "Whether the command parts control the craft is not known, as their crew was not read",
    });

  const rule: PredictionControlRule = {
    id: "rp1.avionics.control",
    units: controlUnits(units, near),
    ...(commands.length > 0 ? { unlimitedBy: commands } : {}),
    needs: CHARGE,
    fullOrCutThrottle: true,
    words: {
      locked: "No control",
      axialOnly: "Axial only",
      overLimit: "{mass} against the {limit} the avionics control",
      noUnits: "no avionics left on the craft",
      outOfRange: `avionics only work near ${body ?? "the home world"}`,
      unpowered: "no charge reaches the avionics",
      fullOrCut: "throttle full or cut only",
      ...(body !== undefined
        ? { leavesRange: `Leaves the near-${body} avionics range` }
        : {}),
    },
  };

  const resources: PredictionResourceRate[] = [];
  let drawUnread = false;
  for (const u of units) {
    if (!u.partId || u.dead === true) continue;
    const enabled = finite(u.enabledPower);
    const disabled = finite(u.disabledPower);
    /* RP-1's GetPowerDraw: the enabled draw while crewed, else while switched on and not switched off for rails. */
    const off = or(u.crewed, u.systemEnabled);
    const on = or(u.crewed, and(u.systemEnabled, not(u.toggleable)));
    const pick = (enabledDraw: boolean | undefined) => {
      if (u.dead == null || enabledDraw === undefined) {
        drawUnread = true;
        return enabled;
      }
      if (enabledDraw) return enabled;
      if (disabled === undefined) drawUnread = true;
      return disabled ?? enabled;
    };
    const offDraw = pick(off);
    const onDraw = pick(on);
    if (offDraw === onDraw) {
      if (offDraw !== undefined && offDraw > 0)
        resources.push({ partId: u.partId, resource: CHARGE, perSecond: -offDraw });
      continue;
    }
    if (offDraw !== undefined && offDraw > 0)
      resources.push({
        partId: u.partId,
        resource: CHARGE,
        perSecond: -offDraw,
        when: { kind: "off-rails" },
      });
    if (onDraw !== undefined && onDraw > 0)
      resources.push({
        partId: u.partId,
        resource: CHARGE,
        perSecond: -onDraw,
        when: { kind: "on-rails" },
      });
  }
  if (drawUnread)
    gaps.push({
      id: "rp1.avionics.draw-not-known",
      label: "The avionics' draw is not known, as a unit's crew, switch or disabled draw was not read",
    });

  return {
    id: RP1_AVIONICS_MODEL,
    controlRules: [rule],
    ...(resources.length > 0 ? { resources } : {}),
    ...(gaps.length > 0 ? { gaps } : {}),
  };
}

const or = (a?: boolean | null, b?: boolean | null): boolean | undefined =>
  a === true || b === true ? true : a === false && b === false ? false : undefined;

const and = (a?: boolean | null, b?: boolean | null): boolean | undefined =>
  a === false || b === false ? false : a === true && b === true ? true : undefined;

const not = (a?: boolean | null): boolean | undefined =>
  a == null ? undefined : !a;

/**
 * The control units of the craft, one or two per part. RP-1 adds the masses of
 * the units on one part and lets the heaviest part decide. A part whose units
 * are not all rated interplanetary gives two: all its units within the near
 * range, and only its interplanetary ones everywhere, so the larger applies
 * near the home world and the smaller beyond it. A dead unit controls nothing
 * and adds nothing.
 */
function controlUnits(
  units: readonly Unit[],
  near: { body: string; altitude: number } | undefined,
): PredictionControlUnit[] {
  const parts = new Map<string, Unit[]>();
  for (const u of units) {
    if (!u.partId) continue;
    const list = parts.get(u.partId) ?? [];
    list.push(u);
    parts.set(u.partId, list);
  }
  const out: PredictionControlUnit[] = [];
  for (const [partId, list] of parts) {
    const all = sum(list);
    const axial = list.some((u) => u.allowsAxial === true)
      ? { allowsAxial: true }
      : {};
    const limited = list.some((u) => u.dead !== true && u.interplanetary === false);
    if (!limited || !near) {
      out.push({ partId, ...(all !== undefined ? { massLimit: all } : {}), ...axial });
      continue;
    }
    const far = sum(list.filter((u) => u.interplanetary !== false));
    out.push({ partId, ...(all !== undefined ? { massLimit: all } : {}), within: near, ...axial });
    if (list.some((u) => u.dead !== true && u.interplanetary !== false))
      out.push({ partId, ...(far !== undefined ? { massLimit: far } : {}), ...axial });
  }
  return out;
}

/** The mass the units control together, or undefined when any of their ratings was not read. */
function sum(list: readonly Unit[]): number | undefined {
  let total = 0;
  for (const u of list) {
    if (u.dead === true) continue;
    const limit = finite(u.massLimit);
    if (limit === undefined) return undefined;
    total += limit;
  }
  return total;
}
