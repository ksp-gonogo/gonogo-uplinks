import {
  KSP_RESOURCE_FLOW_MODE_NAMES,
  KspResourceFlowMode,
  type ResourceCrossing,
} from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf, magnitudeOr } from "@ksp-gonogo/ui-kit";
import type {
  KerbalismBrokerRate,
  KerbalismLifeSupport,
  KerbalismProcessDef,
  KerbalismProfile,
} from "./__generated__/contract.js";

/**
 * Derivation over the Kerbalism wire payloads: the resource graph, the
 * per-source rate ledger, and the root-cause walk.
 *
 * The mod parses, the app derives. `kerbalism.profile` carries the loaded
 * profile's own rules and processes and nothing else, so everything here is a
 * pure function of two payloads plus the vessel's resource levels. No React, no
 * hooks, no KSP: a widget calls these, and so does a test.
 *
 * Nothing in this file names a resource. Every name comes from the profile.
 */

// ── Shared plumbing ─────────────────────────────────────────────────────────
//
// Quantities come off the wire through ui-kit's `magnitudeOf` (null when a
// field is absent) and `magnitudeOr` (a stated default). Every default in this
// file is a modelling decision written at its own call site: a process nobody
// reported a capacity for contributes nothing to a sum, an unreported
// environment modifier means "no correction available" and so is 1. What is
// NOT a default is a reading an operator will look at, which stays null all
// the way to the widget.

/** A resource this profile touches, with the static facts about it. */
export interface ResourceFacts {
  name: string;
  displayName: string;
  /** KSP ResourceFlowMode name as a display label, or "" when the mod could not
   *  read one. {@link pooled} is derived from the ordinal, never from this. */
  flowMode: string;
  /**
   * True when the profile declares a Supply for it, i.e. it is life support
   * rather than a propellant some process merely touches. The profile's call,
   * never ours.
   */
  isSupply: boolean;
  /**
   * True when the resource pools across the whole vessel, so a per-part meter
   * is bookkeeping rather than a reading. Unknown (`undefined`) when flowMode
   * is missing, which a consumer must not read as "not pooled": the honest
   * render is "share of a vessel-wide pool, mode unknown".
   */
  pooled: boolean | undefined;
}

/**
 * The flow modes that pool across the whole vessel, by ordinal.
 *
 * Comparing by name instead would let a renamed `ResourceFlowMode` member
 * miss the set and produce `false` - a confident "not pooled" - rather than
 * the `undefined` that means "vessel-wide pool, mode unknown". A resource
 * that pools vessel-wide would then be given a per-part meter presented as
 * a reading rather than as bookkeeping, which is precisely what the field
 * exists to prevent.
 */
const POOLED_MODES: ReadonlySet<number> = new Set([
  KspResourceFlowMode.ALL_VESSEL,
  KspResourceFlowMode.ALL_VESSEL_BALANCE,
]);

/**
 * Whether a resource pools vessel-wide. `undefined` when we cannot tell, which
 * is a third answer and not a soft no: no ordinal arrived, or the ordinal is one
 * this build does not recognise. A mod adding a flow mode lands here, and
 * "unknown" is the honest verdict for it.
 */
function pooledFrom(ordinal: number | null | undefined): boolean | undefined {
  if (ordinal == null) return undefined;
  if (POOLED_MODES.has(ordinal)) return true;
  return KSP_RESOURCE_FLOW_MODE_NAMES.has(ordinal) ? false : undefined;
}

export function resourceFacts(
  profile: KerbalismProfile | undefined,
): Map<string, ResourceFacts> {
  const out = new Map<string, ResourceFacts>();
  for (const [name, def] of Object.entries(profile?.resources ?? {})) {
    out.set(name, {
      name,
      displayName: def.displayName || name,
      flowMode: def.flowMode ?? "",
      isSupply: def.isSupply === true,
      pooled: pooledFrom(def.flowModeOrdinal),
    });
  }
  return out;
}

// ── The ledger ──────────────────────────────────────────────────────────────

/** One signed term in a resource's net rate. */
export interface LedgerTerm {
  /**
   * Process name from the profile, rule name for a crew rule, the part's title
   * for a part, or Kerbalism's own title for any other kind of consumer or
   * producer it accounts for (solar panels, lights, comms, "Others").
   */
  name: string;
  kind: "process" | "rule" | "part" | "system";
  /**
   * The part's flightID for a part, and for a process when the ledger was
   * built from the profile. Undefined for a crew rule, a system, and a process
   * measured by Kerbalism, which groups every part running it into one rate.
   */
  flightId?: number;
  /** Signed units/s. Negative consumes, positive produces. */
  ratePerSecond: number;
  /** Process capacity, or crew count for a rule, or 1. What the rate was scaled by. */
  scale: number;
}

export interface Ledger {
  resource: string;
  terms: LedgerTerm[];
  /** Sum of the terms, units/s. What we think the net is. */
  derivedNet: number;
  /**
   * Kerbalism's own `ResourceAverageRate`, units/s, or undefined when it
   * reported none.
   */
  reportedNet: number | undefined;
  /**
   * reportedNet - derivedNet: how far the terms fall short of the rate
   * Kerbalism reports. Near zero when the terms are Kerbalism's own measured
   * rates; larger when they are worked out from the profile, which cannot see
   * how far Kerbalism throttled a process short of its inputs or output room.
   * A large residual means the breakdown is not to be trusted. Undefined when
   * there is no reported net to compare against.
   */
  residual: number | undefined;
}

/** Index the profile's processes by the pseudo-resource that joins to a part. */
export function processesByModifier(
  profile: KerbalismProfile | undefined,
): Map<string, KerbalismProcessDef> {
  const out = new Map<string, KerbalismProcessDef>();
  for (const proc of profile?.processes ?? []) {
    for (const token of proc.modifiers ?? []) out.set(token, proc);
  }
  return out;
}

export interface LedgerInput {
  resource: string;
  profile: KerbalismProfile | undefined;
  lifeSupport: KerbalismLifeSupport | undefined;
  /** Head count aboard; crew rules scale by it. */
  crew: number;
  /**
   * Parts the game reports producing or drawing the resource through a stock
   * module, such as a solar panel or a reaction wheel. Kerbalism's own net
   * includes them, so the ledger does too. A part already named by a process
   * is skipped.
   */
  parts?: readonly LedgerPart[];
}

/** One part producing or drawing a resource, at the rate the game reports for it. */
export interface LedgerPart {
  flightId: number;
  title: string;
  /** Signed units/s. Negative draws, positive produces. */
  ratePerSecond: number;
}

/** Kerbalism's broker for every change a stock module made outside its own simulation. */
const OTHERS_BROKER = "Others";

/** The suffix Kerbalism puts on an interval rule's averaged broker id. */
const AVERAGED_RULE_SUFFIX = "Avg";

/**
 * Decompose one resource's net rate into the named, located terms it is a sum
 * of. This is the whole point of the exercise: a net rate alone says water is
 * draining slowly, while the ledger says the recycler is already carrying most
 * of the load and the real failure mode is the recycler stopping.
 */
export function buildLedger({
  resource,
  profile,
  lifeSupport,
  crew,
  parts,
}: LedgerInput): Ledger {
  const brokers = lifeSupport?.brokerRates?.[resource];
  const terms = brokers
    ? brokerTerms(brokers, profile, lifeSupport, crew, parts)
    : profileTerms(resource, profile, lifeSupport, crew, parts);

  terms.sort((a, b) => Math.abs(b.ratePerSecond) - Math.abs(a.ratePerSecond));
  const derivedNet = terms.reduce((sum, t) => sum + t.ratePerSecond, 0);
  const reported = lifeSupport?.rates?.[resource];
  const reportedNet = magnitudeOf(reported) ?? undefined;
  return {
    resource,
    terms,
    derivedNet,
    reportedNet,
    residual: reportedNet === undefined ? undefined : reportedNet - derivedNet,
  };
}

/**
 * The terms from Kerbalism's own per-broker rates, which already carry every
 * throttle Kerbalism applied, so they add up to the rate it reports.
 *
 * The "Others" broker is the net change stock modules made, so the parts the
 * game reports a rate for are listed out of it and only what is left is shown
 * as "Others". A part producing the resource is not listed while Kerbalism
 * runs a solar panel broker: Kerbalism then produces the panels' output itself
 * and the stock figure for the same panel is not a second source.
 */
function brokerTerms(
  brokers: readonly KerbalismBrokerRate[],
  profile: KerbalismProfile | undefined,
  lifeSupport: KerbalismLifeSupport | undefined,
  crew: number,
  parts: readonly LedgerPart[] | undefined,
): LedgerTerm[] {
  const processNames = new Set(
    (profile?.processes ?? []).map((p) => p.name).filter(Boolean),
  );
  const ruleNames = new Set(
    (profile?.rules ?? []).map((r) => r.name).filter(Boolean),
  );
  const terms: LedgerTerm[] = [];
  let others: { name: string; rate: number } | undefined;
  let kerbalismSolar = false;

  for (const broker of brokers) {
    const rate = magnitudeOf(broker.ratePerSecond);
    if (rate === null || rate === 0) continue;
    const id = broker.id ?? "";
    const title = broker.title || id || "unknown";
    if (broker.category === "SolarPanel" && rate > 0) kerbalismSolar = true;
    if (id === OTHERS_BROKER) {
      others = { name: title, rate: (others?.rate ?? 0) + rate };
      continue;
    }
    if (broker.category === "Converter" && processNames.has(id)) {
      terms.push({
        name: id,
        kind: "process",
        ratePerSecond: rate,
        scale: runningCapacity(id, profile, lifeSupport),
      });
      continue;
    }
    const ruleName = id.endsWith(AVERAGED_RULE_SUFFIX)
      ? id.slice(0, -AVERAGED_RULE_SUFFIX.length)
      : id;
    if (broker.category === "Kerbal" && ruleNames.has(ruleName)) {
      terms.push({ name: ruleName, kind: "rule", ratePerSecond: rate, scale: crew });
      continue;
    }
    terms.push({ name: title, kind: "system", ratePerSecond: rate, scale: 1 });
  }

  let unlisted = others?.rate ?? 0;
  for (const part of parts ?? []) {
    if (part.ratePerSecond === 0) continue;
    if (part.ratePerSecond > 0 && kerbalismSolar) continue;
    terms.push({
      name: part.title,
      kind: "part",
      flightId: part.flightId,
      ratePerSecond: part.ratePerSecond,
      scale: 1,
    });
    unlisted -= part.ratePerSecond;
  }
  if (Math.abs(unlisted) >= UNLISTED_FLOOR) {
    terms.push({
      name: others?.name ?? OTHERS_BROKER,
      kind: "system",
      ratePerSecond: unlisted,
      scale: 1,
    });
  }
  return terms;
}

/**
 * Below this many units/s, what is left of "Others" after the listed parts is
 * rounding between two readings taken a step apart, not a consumer.
 */
const UNLISTED_FLOOR = 1e-4;

/** Total capacity of the running controllers whose process is `name`. */
function runningCapacity(
  name: string,
  profile: KerbalismProfile | undefined,
  lifeSupport: KerbalismLifeSupport | undefined,
): number {
  const byModifier = processesByModifier(profile);
  let total = 0;
  for (const entry of lifeSupport?.processes ?? []) {
    if (entry.broken === true || entry.running !== true) continue;
    const def = entry.resource ? byModifier.get(entry.resource) : undefined;
    if (def?.name === name) total += magnitudeOr(entry.capacity, 0);
  }
  return total;
}

/**
 * The terms worked out from the profile: each running process's nominal rate
 * times its capacity and live modifier product, each crew rule times head
 * count. Used where Kerbalism sent no broker rates for the resource.
 */
function profileTerms(
  resource: string,
  profile: KerbalismProfile | undefined,
  lifeSupport: KerbalismLifeSupport | undefined,
  crew: number,
  parts: readonly LedgerPart[] | undefined,
): LedgerTerm[] {
  const byModifier = processesByModifier(profile);
  const terms: LedgerTerm[] = [];

  for (const entry of lifeSupport?.processes ?? []) {
    // Broken or switched off contributes nothing, and saying so is more useful
    // than omitting the row: the operator wants to know the recycler is fitted
    // AND idle. Callers that want the fitted-but-idle rows render terms with a
    // zero rate; here they are simply not part of the sum.
    if (entry.broken === true || entry.running !== true) continue;
    const def = entry.resource ? byModifier.get(entry.resource) : undefined;
    if (!def) continue;
    const capacity = magnitudeOr(entry.capacity, 0);
    const perCapacityIn = magnitudeOr(def.inputs?.[resource], Number.NaN);
    const perCapacityOut = magnitudeOr(def.outputs?.[resource], Number.NaN);
    const signed =
      (Number.isNaN(perCapacityOut) ? 0 : perCapacityOut) -
      (Number.isNaN(perCapacityIn) ? 0 : perCapacityIn);
    if (signed === 0) continue;
    // Kerbalism's own live modifier product (pressure/radiation/lamps/...),
    // reflected mod-side and shipped as one double per process instance,
    // capacity join token already excluded. Absent/null (an older mod build,
    // or the reflection target having moved) means "no correction available",
    // which is exactly what k = 1 encodes: falls back to the pre-a' nominal
    // rate rather than zeroing the term.
    const envModifier = magnitudeOr(entry.envModifier, 1);
    terms.push({
      name: def.name || entry.title || entry.resource || "process",
      kind: "process",
      flightId: magnitudeOf(entry.flightId) ?? undefined,
      ratePerSecond: signed * capacity * envModifier,
      scale: capacity,
    });
  }

  for (const rule of profile?.rules ?? []) {
    // ratePerSecond, never `rate`: a Rule with an interval fires once per
    // interval, and the mod already did that division so nobody repeats it.
    const perSecond = magnitudeOr(rule.ratePerSecond, 0);
    if (perSecond === 0) continue;
    const signed =
      rule.input === resource
        ? -perSecond
        : rule.output === resource
          ? perSecond
          : 0;
    if (signed === 0) continue;
    // Same live modifier product as the process terms above, keyed by rule
    // name on kerbalism.lifesupport.ruleEnvModifiers rather than living on the
    // rule definition itself (see KerbalismLifeSupport.RuleEnvModifiers' doc
    // comment: the profile channel's mapper is KSP-free/off-main-thread, so a
    // live Modifiers.Evaluate read can't land there). Missing name -> 1.
    const ruleEnvModifier = magnitudeOr(
      rule.name ? lifeSupport?.ruleEnvModifiers?.[rule.name] : undefined,
      1,
    );
    terms.push({
      name: rule.name || "rule",
      kind: "rule",
      ratePerSecond: signed * crew * ruleEnvModifier,
      scale: crew,
    });
  }

  const processParts = new Set(terms.map((t) => t.flightId));
  for (const part of parts ?? []) {
    if (part.ratePerSecond === 0 || processParts.has(part.flightId)) continue;
    terms.push({
      name: part.title,
      kind: "part",
      flightId: part.flightId,
      ratePerSecond: part.ratePerSecond,
      scale: 1,
    });
  }
  return terms;
}

// ── The graph ───────────────────────────────────────────────────────────────

export interface GraphNode {
  id: string;
  label: string;
  kind: "resource" | "process" | "rule";
}

export interface ResourceGraph {
  nodes: Map<string, GraphNode>;
  /** node id -> node ids it feeds. */
  edges: Map<string, Set<string>>;
}

/**
 * The whole profile as a directed graph: resource -> converter -> resource.
 * Rules are nodes too, because a crew rule is a converter that happens to be
 * scaled by head count rather than part capacity.
 */
export function buildGraph(
  profile: KerbalismProfile | undefined,
): ResourceGraph {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, Set<string>>();
  const node = (id: string, label: string, kind: GraphNode["kind"]) => {
    if (!nodes.has(id)) nodes.set(id, { id, label, kind });
    if (!edges.has(id)) edges.set(id, new Set());
    return id;
  };
  const link = (from: string, to: string) => {
    edges.get(from)?.add(to);
  };
  const res = (name: string) => node(`r:${name}`, name, "resource");

  for (const proc of profile?.processes ?? []) {
    const id = node(`p:${proc.name}`, proc.name || "process", "process");
    for (const name of Object.keys(proc.inputs ?? {})) link(res(name), id);
    for (const name of Object.keys(proc.outputs ?? {})) link(id, res(name));
  }
  for (const rule of profile?.rules ?? []) {
    // A rule with neither end is a pure accumulator (stress, radiation): it
    // models a hazard, moves no resource, and belongs in no graph edge.
    if (!rule.input && !rule.output) continue;
    const id = node(`u:${rule.name}`, rule.name || "rule", "rule");
    if (rule.input) link(res(rule.input), id);
    if (rule.output) link(id, res(rule.output));
  }
  return { nodes, edges };
}

/**
 * Strongly connected components, smallest-first by insertion. A component of
 * more than one node contains a cycle, which for this graph means a closed
 * loop: waste going back round into the thing that produced it.
 *
 * Iterative rather than recursive on purpose. The stock profile's largest
 * component is 35 nodes and RO's is 57, which recursion survives, but a
 * third-party profile is unbounded and a blown stack inside a render is a
 * white screen.
 */
export function stronglyConnected(graph: ResourceGraph): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  let counter = 0;

  for (const root of graph.nodes.keys()) {
    if (index.has(root)) continue;
    // Each frame is a node plus how many of its successors we have consumed.
    const work: { node: string; next: number; succ: string[] }[] = [
      { node: root, next: 0, succ: [...(graph.edges.get(root) ?? [])] },
    ];
    index.set(root, counter);
    low.set(root, counter);
    counter++;
    stack.push(root);
    onStack.add(root);

    while (work.length > 0) {
      const frame = work[work.length - 1];
      if (frame.next < frame.succ.length) {
        const child = frame.succ[frame.next++];
        if (!index.has(child)) {
          index.set(child, counter);
          low.set(child, counter);
          counter++;
          stack.push(child);
          onStack.add(child);
          work.push({
            node: child,
            next: 0,
            succ: [...(graph.edges.get(child) ?? [])],
          });
        } else if (onStack.has(child)) {
          low.set(
            frame.node,
            Math.min(low.get(frame.node) ?? 0, index.get(child) ?? 0),
          );
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) {
        low.set(
          parent.node,
          Math.min(low.get(parent.node) ?? 0, low.get(frame.node) ?? 0),
        );
      }
      if (low.get(frame.node) === index.get(frame.node)) {
        const component: string[] = [];
        for (;;) {
          const popped = stack.pop();
          if (popped === undefined) break;
          onStack.delete(popped);
          component.push(popped);
          if (popped === frame.node) break;
        }
        out.push(component);
      }
    }
  }
  return out;
}

/** Every closed loop in the profile, as resource names, largest first. */
export function closedLoops(profile: KerbalismProfile | undefined): string[][] {
  const graph = buildGraph(profile);
  return stronglyConnected(graph)
    .filter((c) => c.length > 1)
    .map((c) =>
      c
        .filter((id) => id.startsWith("r:"))
        .map((id) => id.slice(2))
        .sort(),
    )
    .filter((c) => c.length > 0)
    .sort((a, b) => b.length - a.length);
}

// ── The diagnosis ───────────────────────────────────────────────────────────

export interface DiagnosisGroup {
  /** Resource names. More than one means they block each other. */
  resources: string[];
  /** True when this group is a mutual block rather than a single resource. */
  cycle: boolean;
  /** A root cause blames nothing outside itself; everything else is downstream. */
  role: "root" | "downstream";
  /** Signed net rate per member, units/s. */
  net: Record<string, number>;
  /** Resources outside this group that it is waiting on. */
  blockedBy: string[];
  /** Groups this one explains, i.e. everything downstream of it. */
  explains: string[];
}

export interface DiagnosisInput {
  profile: KerbalismProfile | undefined;
  lifeSupport: KerbalismLifeSupport | undefined;
  /** Current amount per resource name, from `vessel.resources`. */
  stored: Record<string, number>;
  /** Current capacity per resource name, from `vessel.resources`. */
  capacity?: Record<string, number>;
  /**
   * A producer must be able to cover at least this share of a resource's gap
   * before it is allowed to implicate its own inputs. Without it, everything is
   * downstream of everything and the "root cause" falls out as whichever
   * resource happens to sort last.
   */
  materiality?: number;
}

const DEFAULT_MATERIALITY = 0.05;

/**
 * Why is this vessel short of things, and which shortage is worth acting on.
 *
 * Walks back from each shortage to whichever input is throttling its producers,
 * then condenses: resources that block each other collapse into one finding,
 * because reporting them separately sends an operator chasing three symptoms of
 * one cause. Water short because the recycler is short of power, while the
 * electrolyser that would make the power is short of water, is one problem.
 */
export function diagnose({
  profile,
  lifeSupport,
  stored,
  capacity = {},
  materiality = DEFAULT_MATERIALITY,
}: DiagnosisInput): DiagnosisGroup[] {
  const net: Record<string, number> = {};
  for (const [name, rate] of Object.entries(lifeSupport?.rates ?? {})) {
    // A key present with no usable rate is not a rate of zero, and a diagnosis
    // built on one would state a resource is steady when nobody said so. Left
    // out of the map entirely: undiagnosable is the honest answer.
    const perSecond = magnitudeOf(rate);
    if (perSecond !== null) net[name] = perSecond;
  }
  /*
   * Draining is not short: a full tank used at its normal rate is nominal. A
   * resource is short once it is empty or under the profile's own low
   * threshold, and a resource with no threshold declared only when empty.
   */
  const isShort = (name: string): boolean => {
    if (net[name] >= 0) return false;
    const amount = stored[name] ?? 0;
    if (amount <= 0) return true;
    const low = profile?.resources?.[name]?.lowThreshold;
    const cap = capacity[name] ?? 0;
    if (low === undefined || cap <= 0) return false;
    return amount / cap < magnitudeOr(low, Number.NaN);
  };
  const short = new Set(Object.keys(net).filter(isShort));
  const byModifier = processesByModifier(profile);

  // R -> X when a fitted producer of R is throttled by a starved X.
  const blames = new Map<string, Set<string>>();
  for (const resource of short) {
    const gap = Math.abs(net[resource]);
    const set = new Set<string>();
    for (const entry of lifeSupport?.processes ?? []) {
      if (entry.broken === true || entry.running !== true) continue;
      const def = entry.resource ? byModifier.get(entry.resource) : undefined;
      const produced = def?.outputs?.[resource];
      if (!def || produced === undefined) continue;
      // A producer too small to move the needle may not implicate anything:
      // a 0.05-capacity fuel cell is not the answer to a station water gap.
      if (
        magnitudeOr(produced, 0) * magnitudeOr(entry.capacity, 0) <
        gap * materiality
      )
        continue;
      for (const input of Object.keys(def.inputs ?? {})) {
        if (input === resource) continue;
        if (short.has(input) || (stored[input] ?? 0) <= 0) set.add(input);
      }
    }
    blames.set(resource, set);
  }

  // Condense. Nodes are the short resources plus anything they blame (a blamed
  // resource can be empty without being in deficit).
  const names = [
    ...new Set([...short, ...[...blames.values()].flatMap((s) => [...s])]),
  ];
  const graph: ResourceGraph = {
    nodes: new Map(
      names.map((n) => [n, { id: n, label: n, kind: "resource" as const }]),
    ),
    edges: new Map(names.map((n) => [n, new Set([...(blames.get(n) ?? [])])])),
  };
  const components = stronglyConnected(graph).map((c) => c.sort());
  const owner = new Map<string, number>();
  components.forEach((c, i) => {
    for (const n of c) owner.set(n, i);
  });

  // Component-level blame, then reachability so a root can say what it explains.
  const out = new Map<number, Set<number>>();
  for (const n of names) {
    for (const m of blames.get(n) ?? []) {
      const a = owner.get(n);
      const b = owner.get(m);
      if (a !== undefined && b !== undefined && a !== b) {
        if (!out.has(a)) out.set(a, new Set());
        out.get(a)?.add(b);
      }
    }
  }
  const reachesMe = new Map<number, Set<number>>();
  for (const [a, bs] of out) {
    for (const b of bs) {
      if (!reachesMe.has(b)) reachesMe.set(b, new Set());
      reachesMe.get(b)?.add(a);
    }
  }
  const downstreamOf = (i: number): Set<number> => {
    const seen = new Set<number>();
    const queue = [...(reachesMe.get(i) ?? [])];
    while (queue.length > 0) {
      const next = queue.pop();
      if (next === undefined || seen.has(next)) continue;
      seen.add(next);
      queue.push(...(reachesMe.get(next) ?? []));
    }
    return seen;
  };

  return components
    .map((resources, i) => ({
      resources,
      cycle: resources.length > 1,
      role: (out.get(i)?.size
        ? "downstream"
        : "root") as DiagnosisGroup["role"],
      net: Object.fromEntries(resources.map((r) => [r, net[r] ?? 0])),
      blockedBy: [
        ...new Set(
          resources.flatMap((r) =>
            [...(blames.get(r) ?? [])].filter((m) => owner.get(m) !== i),
          ),
        ),
      ].sort(),
      explains: [...downstreamOf(i)].flatMap((j) => components[j]).sort(),
    }))
    .sort((a, b) => {
      if (a.role !== b.role) return a.role === "root" ? -1 : 1;
      return b.explains.length - a.explains.length;
    });
}

// ── The row model ───────────────────────────────────────────────────────────

/**
 * One resource as a widget row: the live reading, plus the ecosystem facts
 * folded in as metadata rather than held back for a separate panel.
 *
 * This is the shape the whole design turns on. The naive version of a Kerbalism
 * widget is four stacked panels (consumables, loops, deficits, converters); the
 * useful version is one list where "this loop is closed" and "this shortage is
 * the root cause" are per-row state. Both come from the same derivation, so the
 * row carries them and the widget just renders.
 */
export interface ResourceRow {
  name: string;
  displayName: string;
  amount: number;
  capacity: number;
  /** 0..1, or null when the vessel carries no tank for it. */
  fraction: number | null;
  /** Signed units/s from Kerbalism, or null when it reported none. */
  ratePerSecond: number | null;
  /**
   * When the resource model has this level leaving the range it can occupy, or
   * null when it has no crossing to give (no rate, or no anchor to date it
   * from). Null is absence, never "now".
   */
  crossing: RowCrossing | null;
  isSupply: boolean;
  /** See ResourceFacts.pooled: `undefined` is unknown, not "not pooled". */
  pooled: boolean | undefined;
  /**
   * True when this resource sits in a closed loop, i.e. something aboard turns
   * its waste back into it. A badge, not a panel: "Water, recycled" versus
   * "Food, consumable, no source aboard".
   */
  closed: boolean;
  /** The loop it closes through, for the expanded row. Null when open-ended. */
  loop: string[] | null;
  /** From `diagnose`, or null when this resource is not short. */
  role: "root" | "downstream" | null;
  /**
   * Display names of the resources this one is waiting on. Empty unless
   * `role` is "downstream". This row's own resource is the subject: a
   * widget renders these as "<this row's resource> limited by <blockedBy>",
   * never the reverse.
   */
  blockedBy: string[];
  /**
   * Display names of what this root cause explains, i.e. everything
   * downstream of it. Empty unless `role` is "root".
   */
  explains: string[];
  /**
   * Below KERBALISM'S own warning level (`Supply.low_threshold`), not a number
   * we picked. A widget must not invent a threshold for a resource whose mod
   * ships one: stock warns at 15%, another profile may not, and guessing means
   * the readout disagrees with the game's own alarm. `undefined` when the
   * profile declares no threshold.
   */
  belowLowThreshold: boolean | undefined;
}

/**
 * A pseudo-resource being consumed: a wear gauge, not a consumable.
 *
 * Kerbalism models finite service life as a hidden resource a process eats:
 * `_NonRegenScrubber` drains as a single-use scrubber saturates,
 * `_RTG` decays over a 28.8-kerbin-year half-life. They are real KSP resources
 * so they ride `vessel.resources` like any other, but every other surface here
 * filters them out as plumbing, which means a scrubber quietly reaching the end
 * of its life is invisible. It is the one thing in the profile that is
 * genuinely a countdown rather than a rate.
 */
export interface WearRow {
  /** The pseudo-resource name, `_`-prefixed. */
  name: string;
  /** The process it limits, from the profile. */
  process: string;
  amount: number;
  capacity: number;
  fraction: number | null;
  /**
   * What the process draws from this gauge per second, or null when the
   * process capacity or the per-capacity input is unreadable. Null is unknown,
   * never zero: only an observed `0` is a gauge that is not draining.
   */
  drainPerSecond: number | null;
  /**
   * When the resource model has this gauge reach empty, off the declared drain
   * fed to it as a rate. Null when the drain is unknown or zero, so no time is
   * claimed either way.
   */
  crossing: RowCrossing | null;
}

/** Which end of `[0, capacity]` a moving level is heading for. */
export type ResourceBoundary = "floor" | "ceiling";

/** One row's boundary crossing, off the prediction run's first empty or full of the resource, as plain numbers. */
export interface RowCrossing {
  boundary: ResourceBoundary;
  /** The UT the model has the level at that boundary. */
  atUt: number;
}

export interface SummaryInput {
  profile: KerbalismProfile | undefined;
  lifeSupport: KerbalismLifeSupport | undefined;
  /** Current amount per resource name, from `vessel.resources`. */
  stored: Record<string, number>;
  /** Current capacity per resource name, from `vessel.resources`. */
  capacity: Record<string, number>;
  crew: number;
  /**
   * Whether `stored` and `capacity` come from a resource reading at all. False
   * when no levels were ever read, in which case no resource is diagnosed:
   * absent levels are not empty tanks. Defaults to true.
   */
  levelsRead?: boolean;
  /** The model's crossings keyed by resource name; a resource without one has no time. */
  crossings?: Readonly<Record<string, RowCrossing>>;
}

export interface Summary {
  /**
   * Root-cause rows, drawn from both buckets below and repeated there.
   *
   * `supplies` and `other` are each sorted independently, so a root cause that
   * is not itself a Supply would sit buried in the secondary list while the
   * operator reads the symptoms in the primary one. Which resources count as
   * Supplies is the profile's call and it varies: stock declares eight
   * including ElectricCharge, another profile may declare three. A widget must
   * be able to surface the thing to act on without knowing which bucket the
   * profile happened to put it in.
   *
   * Empty when nothing is short.
   */
  causes: ResourceRow[];
  /** Life support, worst first with root causes pinned above what they explain. */
  supplies: ResourceRow[];
  /** Everything else the profile touches: waste, feedstocks, propellant. */
  other: ResourceRow[];
  /** Pseudo-resource wear gauges. See {@link WearRow}. */
  wear: WearRow[];
}

const ROLE_ORDER = { root: 0, downstream: 1 } as const;

const floorUtOf = (r: { crossing: RowCrossing | null }): number =>
  r.crossing?.boundary === "floor" ? r.crossing.atUt : Number.POSITIVE_INFINITY;

/**
 * Root causes first, then the rows they hold up, then the rest; within a role
 * the soonest floor crossing first, and a level with no crossing, or heading
 * for its ceiling, last.
 */
function rowOrder(a: ResourceRow, b: ResourceRow): number {
  const ra = a.role ? ROLE_ORDER[a.role] : 2;
  const rb = b.role ? ROLE_ORDER[b.role] : 2;
  if (ra !== rb) return ra - rb;
  const ta = floorUtOf(a);
  const tb = floorUtOf(b);
  if (ta !== tb) return ta - tb;
  return a.name.localeCompare(b.name);
}

/** The prediction run's crossings as each resource's row crossing, keyed by resource name. A resource that crosses twice keeps its first. */
export function rowCrossingsOf(
  crossings: readonly ResourceCrossing[],
): Record<string, RowCrossing> {
  const out: Record<string, RowCrossing> = {};
  for (const c of crossings) {
    out[c.resource] ??= {
      boundary: c.boundary === "empty" ? "floor" : "ceiling",
      atUt: c.atUt.magnitude,
    };
  }
  return out;
}

/**
 * The summary with each row's crossing set from `crossings`, keyed by resource
 * name, and the rows ordered again by the soonest floor crossing. A row the
 * crossings do not name keeps no time. Used by Ship Systems, which reads the
 * crossings off the prediction run beside the summary its processor derives.
 */
export function withCrossings(
  summary: Summary,
  crossings: Readonly<Record<string, RowCrossing>>,
): Summary {
  const timed = (r: ResourceRow): ResourceRow => ({
    ...r,
    crossing: crossings[r.name] ?? null,
  });
  const wear = summary.wear
    .map((w) => ({ ...w, crossing: crossings[w.name] ?? null }))
    .sort((a, b) => floorUtOf(a) - floorUtOf(b));
  return {
    causes: summary.causes.map(timed).sort(rowOrder),
    supplies: summary.supplies.map(timed).sort(rowOrder),
    other: summary.other.map(timed).sort(rowOrder),
    wear,
  };
}

/**
 * Every resource the loaded profile touches, as rows ready to render.
 *
 * Ordering encodes the diagnosis rather than restating it: a root cause sorts
 * above the shortages it explains even when those are more urgent, because
 * acting on the symptom is wasted effort. Within a role, soonest-empty first.
 */
export function summarise({
  profile,
  lifeSupport,
  stored,
  capacity,
  crew,
  levelsRead = true,
  crossings,
}: SummaryInput): Summary {
  const facts = resourceFacts(profile);
  const groups = levelsRead
    ? diagnose({ profile, lifeSupport, stored, capacity })
    : [];
  const loops = closedLoops(profile);

  const roleOf = new Map<string, DiagnosisGroup>();
  for (const group of groups) {
    for (const name of group.resources) roleOf.set(name, group);
  }
  const loopOf = new Map<string, string[]>();
  for (const loop of loops) {
    for (const name of loop) if (!loopOf.has(name)) loopOf.set(name, loop);
  }
  // `diagnose` works in raw profile keys (ElectricCharge); a row is read by
  // an operator, so blockedBy/explains carry the same displayName every
  // other row field uses, never the bare key a widget would have to
  // re-resolve (or worse, print verbatim).
  const displayNameOf = (name: string): string =>
    facts.get(name)?.displayName ?? name;

  const row = (f: ResourceFacts): ResourceRow => {
    const amount = stored[f.name] ?? 0;
    const cap = capacity[f.name] ?? 0;
    const reported = lifeSupport?.rates?.[f.name];
    const group = roleOf.get(f.name);
    const low = profile?.resources?.[f.name]?.lowThreshold;
    const lowMagnitude =
      low === undefined ? undefined : magnitudeOr(low, Number.NaN);
    return {
      name: f.name,
      displayName: f.displayName,
      amount,
      capacity: cap,
      fraction: cap > 0 ? amount / cap : null,
      ratePerSecond: magnitudeOf(reported),
      crossing: crossings?.[f.name] ?? null,
      isSupply: f.isSupply,
      pooled: f.pooled,
      closed: loopOf.has(f.name),
      loop: loopOf.get(f.name) ?? null,
      role: group?.role ?? null,
      blockedBy:
        group?.role === "downstream" ? group.blockedBy.map(displayNameOf) : [],
      explains: group?.role === "root" ? group.explains.map(displayNameOf) : [],
      belowLowThreshold:
        lowMagnitude === undefined || Number.isNaN(lowMagnitude) || cap <= 0
          ? undefined
          : amount / cap < lowMagnitude,
    };
  };

  const rows = [...facts.values()].map(row);
  return {
    causes: rows.filter((r) => r.role === "root").sort(rowOrder),
    supplies: rows.filter((r) => r.isSupply).sort(rowOrder),
    other: rows.filter((r) => !r.isSupply).sort(rowOrder),
    wear: wearRows({ profile, lifeSupport, stored, capacity, crew, crossings }),
  };
}

/** One pseudo-resource gauge a running process draws from, before the model has dated it. */
interface WearDrain {
  name: string;
  process: string;
  drainPerSecond: number | null;
}

function wearDrains({
  profile,
  lifeSupport,
}: Pick<SummaryInput, "profile" | "lifeSupport">): WearDrain[] {
  const byModifier = processesByModifier(profile);
  const out: WearDrain[] = [];
  for (const entry of lifeSupport?.processes ?? []) {
    if (entry.broken === true || entry.running !== true) continue;
    const def = entry.resource ? byModifier.get(entry.resource) : undefined;
    if (!def) continue;
    for (const [name, perCapacity] of Object.entries(def.inputs ?? {})) {
      // The process's own gate token is an input too and is not wear; only a
      // DIFFERENT pseudo-resource is a life gauge.
      if (!name.startsWith("_") || name === entry.resource) continue;
      const perCapacityIn = magnitudeOf(perCapacity);
      const processCapacity = magnitudeOf(entry.capacity);
      const drain =
        perCapacityIn === null || processCapacity === null
          ? null
          : perCapacityIn * processCapacity;
      out.push({
        name,
        process: def.name || entry.title || name,
        drainPerSecond: drain !== null && Number.isFinite(drain) ? drain : null,
      });
    }
  }
  return out;
}

/**
 * The signed rate, in units per second, each wear gauge is draining at, for the
 * resource model to integrate.
 *
 * Kerbalism's own rates map leaves `_`-prefixed pseudo-resources out, so the
 * profile's declared per-capacity input times the running process capacity is
 * the only rate there is. A gauge with an unknown or zero drain has no entry:
 * the model must not be handed a rate nobody observed.
 */
export function wearRates({
  profile,
  lifeSupport,
}: Pick<SummaryInput, "profile" | "lifeSupport">): Record<string, number> {
  const rates: Record<string, number> = {};
  for (const { name, drainPerSecond } of wearDrains({ profile, lifeSupport })) {
    if (drainPerSecond === null || !(drainPerSecond > 0)) continue;
    rates[name] = (rates[name] ?? 0) - drainPerSecond;
  }
  return rates;
}

/**
 * The wear gauges this vessel is actually burning through. See {@link WearRow}.
 *
 * A pseudo-resource is identified structurally, by the leading underscore
 * Kerbalism uses, never by name: `_RTG` and `_NonRegenScrubber` are stock, but
 * a third-party profile invents its own and they must work identically.
 */
export function wearRows({
  profile,
  lifeSupport,
  stored,
  capacity,
  crossings,
}: SummaryInput): WearRow[] {
  const out: WearRow[] = wearDrains({ profile, lifeSupport }).map(
    ({ name, process, drainPerSecond }) => {
      const amount = stored[name] ?? 0;
      const cap = capacity[name] ?? 0;
      return {
        name,
        process,
        amount,
        capacity: cap,
        fraction: cap > 0 ? amount / cap : null,
        drainPerSecond,
        crossing: crossings?.[name] ?? null,
      };
    },
  );
  const floorUt = (w: WearRow): number =>
    w.crossing?.boundary === "floor" ? w.crossing.atUt : Number.POSITIVE_INFINITY;
  return out.sort((a, b) => floorUt(a) - floorUt(b));
}
