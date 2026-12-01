import type { PilotEvent } from "@ksp-gonogo/sitrep-sdk";
import { neverEnds } from "./pilot/kosRun.js";

/** What one CPU's script is doing at a moment of the predicted flight. */
export interface CpuState {
  /** The file the CPU was given to run. */
  file: string;
  state: "Running" | "Waiting" | "Ended" | "Error" | "Not known";
  /** What it waits for, or the line it stopped on. */
  detail?: string;
  /** kOS's own message for the error it stopped on. */
  message?: string;
}

/* The line and message of an error mark, which names the file, the line and what kOS said. */
const STOPPED = /(?:, (line \d+))?: ([\s\S]*)$/;

/*
 * The state one event leaves a CPU in, or the state before it where it changes
 * nothing. A script that says it runs holding nothing, or takes or lets go of a
 * control, may still sit at its wait: only going on from it ends that.
 */
function after(before: CpuState | undefined, e: PilotEvent, file: string): CpuState | undefined {
  if (e.stalls) return before;
  if (e.kind === "error") {
    if (e.unknown) return { file, state: "Not known" };
    const [, line, message] = STOPPED.exec(e.text) ?? [];
    return { file, state: "Error", ...(line ? { detail: line } : {}), ...(message ? { message } : {}) };
  }
  if (e.waits !== undefined) return { file, state: "Waiting", detail: e.waits };
  if (neverEnds(e)) return { file, state: "Waiting", detail: "a condition" };
  if (e.ends) return { file, state: "Ended" };
  /* A note with nothing held is a start, or a script going on from its wait. */
  const goesOn = e.kind === "note" && e.holds === undefined;
  if (before?.state === "Waiting" && before.file === file && !goesOn) return before;
  return { file, state: "Running" };
}

/** What each CPU that has run something is doing at game time `ut`, by its name tag, from the predicted flight's events. */
export function cpuStates(
  events: readonly (PilotEvent & { ut: number })[],
  ut: number,
): ReadonlyMap<string, CpuState> {
  const states = new Map<string, CpuState>();
  for (const e of [...events].sort((a, b) => a.ut - b.ut)) {
    if (e.ut > ut) break;
    if (e.runner === undefined || e.source === undefined) continue;
    const next = after(states.get(e.runner), e, e.source);
    if (next) states.set(e.runner, next);
  }
  return states;
}
