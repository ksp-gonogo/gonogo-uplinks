import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import type { ScannerRow } from "./scanEnd.js";

type EditorScanners = TopicPayload<"scansat.editor.scanners">;
type VesselScanners = TopicPayload<"scansat.vessel.scanners">;
type Row = EditorScanners["scanners"][number];

/** A scanner as the page holds it: the worker's figures with the part's name and the charge it draws. */
export interface HeldScanner extends ScannerRow {
  partId: string;
  partTitle: string;
  /** The charge it draws a second while switched on, in units, or `undefined` when the part declares none. */
  rate: number | undefined;
  /** Whether the part's scanner is switched on, as the game reports it. `undefined` where the Topic does not say. */
  scanning?: boolean;
  /** Whether the craft is in the light SCANsat checks, as the game reports it for a craft in flight. `undefined` where the Topic does not say, as in the editor. */
  lit?: boolean;
  /** The labels the game gives the scanner's start, stop and toggle actions and its start and stop events, as the part words them for this scanner. Each is absent where the Topic does not give it. */
  labels?: {
    startAction?: string;
    stopAction?: string;
    toggleAction?: string;
    startEvent?: string;
    stopEvent?: string;
  };
}

const number = (v: unknown): number => Number(v);

/** What the page holds of the craft's scanners: each one, and the two figures SCANsat applies to all of them. */
export interface HeldCraft {
  scanners: HeldScanner[];
  /** True while SCANsat's daylight check is on. */
  daylightCheck: boolean;
  /** The home body's radius, in metres. */
  homeRadius: number;
}

/** The labels a row gives, each only where it is a string. */
function labelsOf(r: Row): { labels?: HeldScanner["labels"] } {
  const given = r as unknown as Record<string, unknown>;
  const labels: NonNullable<HeldScanner["labels"]> = {};
  for (const key of [
    "startAction",
    "stopAction",
    "toggleAction",
    "startEvent",
    "stopEvent",
  ] as const)
    if (typeof given[key] === "string") labels[key] = given[key] as string;
  return Object.keys(labels).length > 0 ? { labels } : {};
}

/** One Topic's payload in plain numbers. */
export function heldCraft(payload: EditorScanners | VesselScanners | undefined): HeldCraft | undefined {
  if (!payload) return undefined;
  return {
    daylightCheck: payload.daylightCheck,
    homeRadius: number(payload.homeRadius),
    scanners: payload.scanners.map((r: Row) => ({
      partId: r.partId,
      partTitle: r.partTitle,
      types: r.types,
      fov: number(r.fov),
      minAlt: number(r.minAlt),
      maxAlt: number(r.maxAlt),
      bestAlt: number(r.bestAlt),
      requireLight: r.requireLight,
      rate: r.rate == null ? undefined : number(r.rate),
      ...(typeof (r as { scanning?: unknown }).scanning === "boolean"
        ? { scanning: (r as { scanning: boolean }).scanning }
        : {}),
      ...(typeof (r as { lit?: unknown }).lit === "boolean"
        ? { lit: (r as { lit: boolean }).lit }
        : {}),
      ...labelsOf(r),
    })),
  };
}

/** The scanners of the craft in the editor or of the active vessel, by the scene the game is in. */
export function craftOfScene(topics: {
  "spaceCenter.scene"?: { scene?: unknown } | undefined;
  "scansat.editor.scanners"?: EditorScanners | undefined;
  "scansat.vessel.scanners"?: VesselScanners | undefined;
}): HeldCraft | undefined {
  const scene = topics["spaceCenter.scene"]?.scene;
  if (scene === "Editor") return heldCraft(topics["scansat.editor.scanners"]);
  if (scene === "Flight") return heldCraft(topics["scansat.vessel.scanners"]);
  return undefined;
}

/** The scanners the page last saw, which a step's card reads for the figures under it. */
let latest: readonly HeldScanner[] = [];
export const rememberScanners = (scanners: readonly HeldScanner[]): void => {
  latest = scanners;
};
export const rememberedScanners = (): readonly HeldScanner[] => latest;

/** The craft the page last saw, in full: its scanners and the figures SCANsat applies to all of them. */
let latestCraft: HeldCraft | undefined;
const craftListeners = new Set<() => void>();

/**
 * Notes the craft a prediction was built for, so a component drawing what the plan
 * predicts can read the scanners the planner read, which the game answers only to
 * the planner. Listeners are told only when the craft differs from the one noted.
 */
export function rememberCraft(craft: HeldCraft | undefined): void {
  if (JSON.stringify(craft) === JSON.stringify(latestCraft)) return;
  latestCraft = craft;
  for (const listener of craftListeners) listener();
}

/** The craft the page last saw, or `undefined` before a prediction has been built or when the scene holds none. */
export const rememberedCraft = (): HeldCraft | undefined => latestCraft;

/** Calls `listener` when the craft the page last saw changes; returns how to stop. */
export function onCraftChange(listener: () => void): () => void {
  craftListeners.add(listener);
  return () => craftListeners.delete(listener);
}
