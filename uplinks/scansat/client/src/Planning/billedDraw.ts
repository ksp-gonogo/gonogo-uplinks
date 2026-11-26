import { hydrate, isValue } from "@ksp-gonogo/sitrep-sdk";
import { scannerDevice } from "./deviceId.js";

/**
 * The Topics of a mod that charges a scanner's draw itself, having taken it off
 * the SCANsat module: Kerbalism's plan of the craft, which states each draw,
 * and its profile, without which it predicts nothing. They are read by name, as
 * the Uplink that publishes them need not be installed.
 */
export const BILLING_TOPICS = ["kerbalism.editorPlan", "kerbalism.profile"] as const;

interface BillingPlan {
  devices?: readonly {
    partId?: string | null;
    device?: string | null;
    ordinal?: unknown;
    ecRate?: unknown;
  }[] | null;
}

const number = (v: unknown): number | undefined => {
  if (v === null || v === undefined) return undefined;
  const n = isValue(v) ? hydrate(v).magnitude : Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/** Each scanner device whose draw another mod states and charges, by device id, in electric charge a second. A device whose draw it does not state is left out. */
export function billedDraws(
  topics: Readonly<Record<string, unknown>>,
): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  const [planTopic, profileTopic] = BILLING_TOPICS;
  const plan = topics[planTopic] as BillingPlan | undefined;
  if (!plan || !topics[profileTopic]) return out;
  for (const d of plan.devices ?? []) {
    const ordinal = number(d.ordinal);
    const rate = number(d.ecRate);
    if (d.device !== "SCANsat" || !d.partId || ordinal === undefined || rate === undefined) continue;
    out.set(scannerDevice(d.partId, ordinal), rate);
  }
  return out;
}

/** The billed draws the page's prediction last read, which a step's card reads for the figures under it. */
let latest: ReadonlyMap<string, number> = new Map();
export const rememberBilled = (draws: ReadonlyMap<string, number>): void => {
  latest = draws;
};
export const rememberedBilled = (): ReadonlyMap<string, number> => latest;
