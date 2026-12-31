import type { CommsDelay } from "@ksp-gonogo/sitrep-sdk";
import { useLatestValue, value } from "@ksp-gonogo/sitrep-sdk";
import { Badge, Button, ChevronDownIcon, Floating, Notice, SignalDelayBadge, Unit } from "@ksp-gonogo/ui-kit";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { styled } from "styled-components";
import type { KosProcessorInfo, KosTraceFrame } from "../__generated__/contract.js";
import { kosSource, type KosFileHash } from "../dataSource/kos.js";
import type { KosArchiveClient, KosArchiveEntry } from "../dataSource/kosArchive.js";
import { isCpuGone } from "../dataSource/kosUplinkExecutor.js";
import { isKosScriptError } from "../shared/KosScriptError.js";
import { messageFor } from "./messages.js";

/** Whether the mod refused to save over a CPU's copy because it is not the one last read. */
function isCopyRefusal(e: unknown): boolean {
  const reason = typeof e === "object" && e !== null ? Reflect.get(e, "reason") : undefined;
  return reason === "kos.fileChanged" || reason === "kos.fileExists";
}

/** A CPU on the craft, as the editor can address it. Only a CPU with a name tag can be sent files or run on. */
export interface VesselCpu {
  coreId: number;
  tag: string | null;
  part: string | null;
  /** The files chosen for this CPU in the VAB or SPH that did not fit on its drive at launch. */
  noRoomAtLaunch: readonly string[];
  /** The files chosen for this CPU in the VAB or SPH that were not in the Archive at launch. */
  missingAtLaunch: readonly string[];
  /** The files chosen for this CPU in the VAB or SPH whose copy raised an error at launch. */
  failedAtLaunch: readonly string[];
}

/** Where a file stands on one CPU. Null is not on it, and nothing on its way. */
export type CpuState =
  | { kind: "loaded" }
  | { kind: "out-of-date"; older: boolean | null }
  | { kind: "sending"; seconds: number }
  | { kind: "removing"; seconds: number }
  /** `held` is a file the CPU lists with nothing to compare, otherwise the CPU has not said what it holds. */
  | { kind: "unknown"; held: boolean }
  | { kind: "no-room" }
  | { kind: "missing" }
  | { kind: "copy-failed" };

interface PendingOp {
  id: number;
  kind: "send" | "remove";
  path: string;
  tag: string;
  arriveAt: number;
}

/** One run of a file on a CPU, from the press to its answer. */
export interface RunRecord {
  id: number;
  path: string;
  tag: string;
  /** The Archive revision that went with the run. */
  rev: number | null;
  arriveAt: number;
  phase: "sent" | "ended" | "failed";
  error?: string;
  trace?: readonly KosTraceFrame[];
}

interface ScreenRun {
  tag: string;
  path: string;
}

/*
 * The runs sent from this screen and not yet answered. Held outside the widget,
 * so a second editor, or this one mounted again, sees them too.
 */
let screenRuns: readonly ScreenRun[] = [];
const screenRunListeners = new Set<() => void>();

function publishScreenRuns(next: readonly ScreenRun[]) {
  screenRuns = next;
  for (const listener of screenRunListeners) listener();
}

function subscribeScreenRuns(listener: () => void) {
  screenRunListeners.add(listener);
  return () => {
    screenRunListeners.delete(listener);
  };
}

/** Marks a run of `path` on `tag` as unfinished and returns what ends the mark. */
function claimRun(tag: string, path: string): () => void {
  const run = { tag, path };
  publishScreenRuns([...screenRuns, run]);
  return () => publishScreenRuns(screenRuns.filter((r) => r !== run));
}

const subscribeKosRuns = (listener: () => void) => kosSource.onRunsChanged(listener);

/** The CPUs on the active craft, from `kos.processors`. Empty with no craft in flight. */
export function useVesselCpus(): VesselCpu[] {
  const [cpus, setCpus] = useState<VesselCpu[]>([]);
  useEffect(
    () =>
      kosSource.onProcessorsChanged((procs: KosProcessorInfo[]) =>
        setCpus(
          procs.map((p) => ({
            coreId: p.coreId,
            tag: p.tag ?? null,
            part: p.partName ?? null,
            noRoomAtLaunch: p.noRoomAtLaunch ?? [],
            missingAtLaunch: p.missingAtLaunch ?? [],
            failedAtLaunch: p.failedAtLaunch ?? [],
          })),
        ),
      ),
    [],
  );
  return cpus;
}

/** The one-way delay to the craft, in seconds, or null when there is no reading. */
export function useOneWaySeconds(): number | null {
  const delay = useLatestValue<CommsDelay>("comms.delay");
  const value = delay?.oneWaySeconds as unknown;
  if (typeof value === "number") return value;
  if (typeof value === "object" && value !== null && typeof Reflect.get(value, "magnitude") === "number") {
    return Reflect.get(value, "magnitude") as number;
  }
  return null;
}

/**
 * The time now, re-rendering every quarter second while `active`, for
 * countdowns. It reads the clock on every render, so the first figure after a
 * quiet spell is as current as the rest.
 */
function useTicking(active: boolean): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((t) => t + 1), 250);
    return () => clearInterval(timer);
  }, [active]);
  return Date.now();
}

/**
 * The craft side of the editor: what each CPU holds, the sends and removes on
 * their way across the delay, and the runs.
 */
export function useVessel(
  archive: KosArchiveClient | undefined,
  name: string,
  /** `refusedRunOn` names the CPU whose copy a Run was refused over. */
  onError: (e: unknown, path: string, refusedRunOn?: string) => void,
  /** A send, run or take of the file went through, so what an earlier one was refused for no longer holds. */
  onDone: (path: string) => void,
) {
  const cpus = useVesselCpus();
  const oneWay = useOneWaySeconds();
  const [copies, setCopies] = useState<Map<string, KosFileHash[]>>(new Map());
  const [olderHashes, setOlderHashes] = useState<Map<string, Set<string>>>(new Map());
  const [pending, setPending] = useState<PendingOp[]>([]);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const nextId = useRef(1);
  useSyncExternalStore(subscribeScreenRuns, () => screenRuns);
  useSyncExternalStore(subscribeKosRuns, () => kosSource.runsVersion);
  const now = useTicking(pending.length > 0 || runs.some((r) => r.phase === "sent"));
  const delayMs = Math.max(0, (oneWay ?? 0) * 1000);

  /** Counts each change of the CPUs on the craft, so a listing asked of an earlier set is dropped. */
  const cpuSet = useRef(0);
  /** The newest listing asked of each CPU, settled once its answer is in {@link known}. */
  const listings = useRef(new Map<string, Promise<void>>());
  /** What `copies` holds, for a command that waits on a listing before it reads a hash. */
  const known = useRef<ReadonlyMap<string, KosFileHash[]>>(new Map());

  const refresh = useCallback((tag: string) => {
    const asked = cpuSet.current;
    const listing = kosSource.fileHashes(tag, "1:").then(
      (files) => {
        if (asked !== cpuSet.current) return;
        const next = new Map(known.current).set(tag, files);
        known.current = next;
        setCopies(next);
      },
      () => {
        // A CPU that cannot answer keeps what was last known of it.
      },
    );
    listings.current.set(tag, listing);
    return listing;
  }, []);

  /*
   * Keyed by each CPU's core as well as its tag: another craft's CPUs can
   * carry the same tags, and their drives hold different files.
   */
  const cores = cpus.flatMap((c) => (c.tag ? [`${c.coreId}\t${c.tag}`] : [])).join("\n");
  const tags = cpus.flatMap((c) => (c.tag ? [c.tag] : [])).join("\n");
  useEffect(() => {
    cpuSet.current++;
    known.current = new Map();
    listings.current = new Map();
    setCopies(new Map());
    for (const tag of tags ? tags.split("\n") : []) void refresh(tag);
  }, [cores, tags, refresh]);

  /** The older revisions' hashes of a file, to tell a copy the Archive moved past from one changed on the craft. */
  const learnOlder = useCallback(
    async (path: string) => {
      if (!archive || olderHashes.has(path)) return;
      try {
        const revisions = await archive.revisions(path);
        setOlderHashes((m) => new Map(m).set(path, new Set(revisions.map((r) => r.hash))));
      } catch {
        // Unknown history leaves the choice between keeping the Archive's and taking the CPU's.
      }
    },
    [archive, olderHashes],
  );

  const stateOf = (entry: KosArchiveEntry, tag: string): CpuState | null => {
    const op = pending.find((p) => p.path === entry.path && p.tag === tag);
    if (op) {
      const seconds = Math.max(0, Math.ceil((op.arriveAt - now) / 1000));
      return op.kind === "send" ? { kind: "sending", seconds } : { kind: "removing", seconds };
    }
    const files = copies.get(tag);
    const copy = files?.find((f) => f.path === entry.path);
    if (!copy) {
      const cpu = cpus.find((c) => c.tag === tag);
      if (cpu?.noRoomAtLaunch.includes(entry.path)) return { kind: "no-room" };
      if (cpu?.missingAtLaunch.includes(entry.path)) return { kind: "missing" };
      if (cpu?.failedAtLaunch.includes(entry.path)) return { kind: "copy-failed" };
      return files ? null : { kind: "unknown", held: false };
    }
    if (copy.hash === null || entry.hash === null) return { kind: "unknown", held: true };
    if (copy.hash === entry.hash) return { kind: "loaded" };
    const older = olderHashes.get(entry.path);
    return { kind: "out-of-date", older: older ? older.has(copy.hash) : null };
  };

  const track = async (kind: "send" | "remove", path: string, tag: string, work: () => Promise<unknown>) => {
    const id = nextId.current++;
    setPending((list) => [...list, { id, kind, path, tag, arriveAt: Date.now() + delayMs }]);
    try {
      await work();
      onDone(path);
    } catch (e) {
      onError(e, path);
    } finally {
      setPending((list) => list.filter((p) => p.id !== id));
      await refresh(tag);
    }
  };

  const copyHash = (path: string, tag: string) => copies.get(tag)?.find((f) => f.path === path)?.hash ?? null;

  /** Puts the Archive's saved text on the CPU, over whatever copy it has. */
  const send = (path: string, tag: string) =>
    track("send", path, tag, async () => {
      if (!archive) return;
      const saved = await archive.read(path);
      await kosSource.writeFile(tag, "1:", path, saved.text, copyHash(path, tag));
    });

  const remove = (path: string, tag: string) =>
    track("remove", path, tag, async () => {
      const hash = copyHash(path, tag);
      if (hash) await kosSource.deleteFile(tag, "1:", path, hash);
    });

  /** Saves the CPU's copy into the Archive as a new revision. */
  const take = async (entry: KosArchiveEntry, tag: string) => {
    if (!archive) return;
    try {
      const copy = await kosSource.readFile(tag, "1:", entry.path);
      await archive.write(entry.path, copy.text, entry.hash, name);
      onDone(entry.path);
    } catch (e) {
      onError(e, entry.path);
    }
  };

  /**
   * Why nothing can be sent to the CPU now, or undefined when it can: a run
   * from this screen is unfinished there, and anything sent would wait behind
   * it and act when it ends.
   */
  const blocked = (tag: string) => {
    const path = screenRuns.find((r) => r.tag === tag)?.path ?? kosSource.runningScript(tag)?.replace(/^1:\//, "");
    return path === undefined ? undefined : `Run sent to ${tag}: ${path}`;
  };

  /**
   * Runs the saved text of `path` on the CPU, carried with the one command.
   * Does nothing while a run from this screen is unfinished on that CPU.
   */
  const run = async (path: string, tag: string, saved: () => Promise<{ text: string; rev: number | null }>) => {
    if (blocked(tag) !== undefined) return;
    const release = claimRun(tag, path);
    let text: string;
    let rev: number | null;
    try {
      ({ text, rev } = await saved());
    } catch (e) {
      release();
      throw e;
    }
    const id = nextId.current++;
    const record: RunRecord = { id, path, tag, rev, arriveAt: Date.now() + delayMs, phase: "sent" };
    setRuns((list) => [record, ...list.filter((r) => r.path !== path)].slice(0, 6));
    const settle = (patch: Partial<RunRecord>) => setRuns((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    try {
      // The run waits behind a listing still on its way in any case, and that listing holds what the last run saved.
      await listings.current.get(tag);
      const copy = known.current.get(tag)?.find((f) => f.path === path)?.hash ?? null;
      await kosSource.runText(tag, `1:/${path}`, text, copy);
      onDone(path);
      settle({ phase: "ended" });
    } catch (e) {
      // Whether a CPU that left the craft finished its script is not known, so its run is not shown as ended or stopped.
      // A refused save ran nothing, so it is answered as a refused send is.
      if (isCpuGone(e) || isCopyRefusal(e)) {
        setRuns((list) => list.filter((r) => r.id !== id));
        onError(e, path, isCopyRefusal(e) ? tag : undefined);
        return;
      }
      settle({
        phase: "failed",
        error: isKosScriptError(e) ? e.message : messageFor(e),
        trace: isKosScriptError(e) ? e.trace : undefined,
      });
    } finally {
      release();
      await refresh(tag);
    }
  };

  const dismissRun = (id: number) => setRuns((list) => list.filter((r) => r.id !== id));

  /** Reads every CPU's drive again: what the craft holds can change without Gonogo, from a script or the kOS terminal. */
  const refreshAll = useCallback(() => {
    for (const tag of tags ? tags.split("\n") : []) void refresh(tag);
  }, [tags, refresh]);

  return { cpus, oneWay, now, stateOf, learnOlder, send, remove, take, run, blocked, runs, dismissRun, refreshAll };
}

export type Vessel = ReturnType<typeof useVessel>;

const STATE_WORDS = {
  loaded: "loaded",
  "out-of-date": "out of date",
  sending: "sending",
  removing: "removing",
  unknown: "not known",
  "no-room": "did not fit at launch",
  missing: "not in the Archive at launch",
  "copy-failed": "copy failed at launch",
} as const;

const STATE_TONE = {
  loaded: "neutral",
  "out-of-date": "caution",
  sending: "info",
  removing: "info",
  unknown: "neutral",
  "no-room": "caution",
  missing: "caution",
  "copy-failed": "caution",
} as const;

function stateWords(state: CpuState): string {
  return state.kind === "sending" || state.kind === "removing"
    ? `${STATE_WORDS[state.kind]}, ${state.seconds} seconds`
    : STATE_WORDS[state.kind];
}

function stateText(state: CpuState): ReactNode {
  return state.kind === "sending" || state.kind === "removing" ? (
    <>
      {STATE_WORDS[state.kind]}, <Unit value={value("s", state.seconds)} />
    </>
  ) : (
    STATE_WORDS[state.kind]
  );
}

/**
 * The CPUs column beside a file: which CPUs hold it, and a list to tick a CPU
 * on (send the file across the delay) or off (remove it), with each copy's
 * state and its choices.
 */
export function CpuColumn({ entry, vessel }: { entry: KosArchiveEntry; vessel: Vessel }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const states = vessel.cpus.map((c) => ({ c, st: c.tag ? vessel.stateOf(entry, c.tag) : null }));
  const shown = states.filter((s) => s.st);
  const held = states.flatMap(({ c, st }) => (st && st.kind !== "unknown" ? [{ c, st }] : []));
  const first = held[0];
  const unknownWords = states.flatMap(({ c, st }) => (st?.kind === "unknown" ? [`${c.tag}: ${stateWords(st)}`] : []));

  const refreshAll = vessel.refreshAll;
  useEffect(() => {
    if (open) refreshAll();
  }, [open, refreshAll]);

  useEffect(() => {
    if (!open) return;
    for (const s of shown) if (s.st?.kind === "out-of-date") void vessel.learnOlder(entry.path);
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  });

  const toggle = () => setOpen((o) => !o);
  const anchor = () => {
    const r = button.current?.getBoundingClientRect();
    return r ? { x: r.left, y: r.bottom + 4 } : null;
  };

  return (
    <>
      <PickButton
        ref={button}
        type="button"
        aria-expanded={open}
        aria-label={`CPUs for ${entry.path}`}
        aria-description={shown.map(({ c, st }) => `${c.tag}: ${stateWords(st!)}`).join(", ") || "on no CPU"}
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}>
        {!first ? (
          <span className="none" title={unknownWords.join(", ") || undefined}>
            {unknownWords.length > 0 ? STATE_WORDS.unknown : "none"}
          </span>
        ) : (
          /*
           * The column is narrow and fixed, so the first CPU shows by name in its
           * state's tone and any others as a count; every CPU and its state is in
           * the button's tip and in the list. Two names do not fit its width.
           */
          <>
            <span title={[`${first.c.tag}: ${stateWords(first.st)}`, ...unknownWords].join(", ")}>
              <Badge size="sm" tone={STATE_TONE[first.st.kind]}>
                {first.c.tag}
              </Badge>
            </span>
            {held.length > 1 && (
              <span className="more" title={held.slice(1).map(({ c, st }) => `${c.tag}: ${stateWords(st)}`).join(", ")}>
                {`+${held.length - 1}`}
              </span>
            )}
          </>
        )}
        <ChevronDownIcon />
      </PickButton>
      {open && (
        <Floating anchor={anchor}>
          <Menu role="group" aria-label={`CPUs for ${entry.path}`}>
            <MenuHead>
              <span>On the vessel</span>
              {vessel.oneWay !== null && <SignalDelayBadge oneWaySeconds={vessel.oneWay} />}
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
                Close
              </Button>
            </MenuHead>
            {states.map(({ c, st }) => {
              const busy = st?.kind === "sending" || st?.kind === "removing";
              const checked = st !== null && (st.kind !== "unknown" || st.held) && st.kind !== "removing" && st.kind !== "no-room" && st.kind !== "missing" && st.kind !== "copy-failed";
              const unlisted = st?.kind === "unknown" && !st.held;
              const uncomparable = st?.kind === "unknown" && st.held;
              const blocked = c.tag ? vessel.blocked(c.tag) : undefined;
              return (
                <MenuRow key={c.coreId}>
                  <label>
                    <input
                      type="checkbox"
                      ref={(box) => {
                        if (box) box.indeterminate = unlisted;
                      }}
                      checked={checked}
                      disabled={busy || uncomparable || !c.tag || entry.hash === null || blocked !== undefined}
                      title={!c.tag ? "Give this CPU a name tag in the game to send files to it" : blocked}
                      onChange={() => {
                        if (!c.tag) return;
                        void (checked ? vessel.remove(entry.path, c.tag) : vessel.send(entry.path, c.tag));
                      }}
                    />
                    <span className="tag">{c.tag ?? "No name tag"}</span>
                    {c.part && <span className="part">{c.part}</span>}
                  </label>
                  <span className="state">
                    {st && (
                      <Badge size="sm" tone={STATE_TONE[st.kind]}>
                        {stateText(st)}
                      </Badge>
                    )}
                    {st?.kind === "out-of-date" && c.tag && st.older !== false && (
                      <Button size="sm" disabled={blocked !== undefined} disabledReason={blocked} onClick={() => void vessel.send(entry.path, c.tag!)}>
                        {st.older ? "Update" : "Keep the Archive's"}
                      </Button>
                    )}
                    {st?.kind === "out-of-date" && c.tag && st.older === false && (
                      <>
                        <Button size="sm" disabled={blocked !== undefined} disabledReason={blocked} onClick={() => void vessel.send(entry.path, c.tag!)}>
                          Keep the Archive's
                        </Button>
                        <Button size="sm" disabled={blocked !== undefined} disabledReason={blocked} onClick={() => void vessel.take(entry, c.tag!)}>
                          {`Take ${c.tag}'s`}
                        </Button>
                      </>
                    )}
                  </span>
                </MenuRow>
              );
            })}
          </Menu>
        </Floating>
      )}
    </>
  );
}

/** The CPUs a file can be run on, as buttons, with the delay a run crosses, opened under the Run control and right-aligned to it. */
export function RunMenu({
  vessel,
  fileName,
  onRun,
  onClose,
  anchor,
}: {
  vessel: Vessel;
  fileName: string;
  onRun: (tag: string) => void;
  onClose: () => void;
  anchor: HTMLElement;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  /*
   * Floating places a layer 12px right of and below the point it is given, so
   * the point is set back by that much and by the menu's own width: the menu's
   * right edge then lines up with the control's and its top sits just under it.
   */
  const place = () => {
    const r = anchor.getBoundingClientRect();
    const width = menu.current?.offsetWidth ?? 0;
    return { x: r.right - width - FLOATING_GAP, y: r.bottom + 4 - FLOATING_GAP };
  };
  return (
    <Floating anchor={place}>
      <Menu ref={menu} role="group" aria-label="Run on a CPU">
        <MenuHead>
          <span>{`Run ${fileName}`}</span>
          {vessel.oneWay !== null && <SignalDelayBadge oneWaySeconds={vessel.oneWay} />}
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </MenuHead>
        {vessel.cpus.map((c) => {
          const blocked = c.tag ? vessel.blocked(c.tag) : undefined;
          return (
            <MenuRow key={c.coreId}>
              <Button
                size="sm"
                disabled={!c.tag || blocked !== undefined}
                disabledReason={blocked ?? "Give this CPU a name tag in the game to run on it"}
                onClick={() => c.tag && onRun(c.tag)}
              >
                {`Run on ${c.tag ?? "this CPU"}`}
              </Button>
              {c.part && <span className="part">{c.part}</span>}
            </MenuRow>
          );
        })}
      </Menu>
    </Floating>
  );
}

/** How far Floating sets a layer from the point it is given, on each axis. */
const FLOATING_GAP = 12;

/** The Archive path of a frame: its own path on the Archive, or, on the CPU's drive, the file this run sent there. */
export function archivePathOfFrame(frame: KosTraceFrame, run: RunRecord): { path: string; rev: number | null } {
  const m = frame.path.match(/^([^:]+):\/?(.*)$/);
  const volume = m?.[1] ?? "";
  const rest = m?.[2] ?? frame.path;
  if (volume === "0" || volume.toLowerCase() === "archive") return { path: rest, rev: frame.rev ?? null };
  return { path: rest, rev: rest === run.path ? run.rev : null };
}

/**
 * One run, as it travels and as it ends: sent with its countdown, ended, or
 * stopped with where. A stopped run leaves the editor as it is; "View error
 * inline" opens the file it stopped in with the line marked, as opening its
 * level does.
 */
export function RunBox({
  run,
  now,
  onOpenFrame,
  onShowAsRun,
  showingAsRun,
  onDismiss,
}: {
  run: RunRecord;
  now: number;
  onOpenFrame: (frame: KosTraceFrame, run: RunRecord) => void;
  onShowAsRun: (frame: KosTraceFrame, run: RunRecord) => void;
  showingAsRun: boolean;
  onDismiss: () => void;
}) {
  const seconds = Math.max(0, Math.ceil((run.arriveAt - now) / 1000));
  const sent = run.rev != null ? `${run.path} rev ${run.rev}` : run.path;
  const frames = run.trace ?? [];
  const stoppedAt = frames[0];
  return (
    <Notice tone={run.phase === "failed" ? "warn" : "info"}>
      <RunPanel>
        <div className="head">
          <span>
            {run.phase === "sent"
              ? seconds > 0
                ? <>{`Run sent to ${run.tag}: ${sent}, arrives in `}<Unit value={value("s", seconds)} /></>
                : `Running on ${run.tag}. Output in the kOS terminal`
              : run.phase === "ended"
                ? `Ended on ${run.tag}: ${sent}`
                : `Stopped on ${run.tag}: ${run.error ?? ""}`}
          </span>
          {stoppedAt && (
            <Button size="sm" onClick={() => onOpenFrame(stoppedAt, run)}>
              View error inline
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        </div>
        {frames.length > 0 && (
          <ol className="trace" aria-label="Where the script stopped">
            {frames.map((f, i) => {
              const { path, rev } = archivePathOfFrame(f, run);
              return (
                <li key={`${f.path}:${f.line}:${i}`}>
                  <span className="where">{i === 0 ? "Stopped in" : "called from"}</span>
                  <Button size="sm" variant="ghost" onClick={() => onOpenFrame(f, run)}>
                    {`${path} line ${f.line}${rev != null ? `, rev ${rev}` : ""}`}
                  </Button>
                  {f.savedDuringRun != null && <span className="during">{`rev ${f.savedDuringRun} was saved during the run`}</span>}
                  {i === 0 && rev != null && (
                    <Button size="sm" variant="ghost" pressed={showingAsRun} onClick={() => onShowAsRun(f, run)}>
                      {showingAsRun ? "Back to the live text" : "Show as run"}
                    </Button>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </RunPanel>
    </Notice>
  );
}

/* A fixed width, so a state that changes its words, such as a send counting down, moves nothing beside it. */
const PickButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  margin-left: auto;
  flex: none;
  width: 9em;
  height: 20px;
  box-sizing: border-box;
  overflow: hidden;
  white-space: nowrap;
  font: inherit;
  font-size: 11px;
  color: var(--color-text-muted);
  background: transparent;
  border: 1px solid var(--color-border-subtle);
  border-radius: 4px;
  padding: 0 4px;
  cursor: pointer;
  & .none {
    color: var(--color-text-faint);
  }
  & .more {
    color: var(--color-text-muted);
  }
  & svg {
    width: 10px;
    height: 10px;
  }
  &:focus-visible {
    outline: 2px solid #00ff88;
    outline-offset: 2px;
  }
`;

const Menu = styled.div`
  min-width: 260px;
  max-width: 420px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  background: var(--color-surface-panel, #12161e);
  border: 1px solid var(--color-border-strong);
  border-radius: 6px;
  box-shadow: 0 8px 22px rgba(0, 0, 0, .5);
  font-size: 12px;
  color: var(--color-text-primary);
`;

const MenuHead = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  & > span:first-child {
    flex: 1;
  }
`;

const MenuRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  & label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: 0 0 auto;
  }
  & .tag {
    font-family: var(--font-family-mono);
  }
  & .part {
    color: var(--color-text-muted);
  }
  & .state {
    display: inline-flex;
    gap: 4px;
    align-items: center;
    margin-left: auto;
  }
`;

const RunPanel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  & .head {
    display: flex;
    align-items: center;
    gap: 8px;
    & > span {
      flex: 1;
    }
  }
  & .trace {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  & li {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  & .where {
    color: var(--color-text-muted);
    width: 6.5em;
  }
  & .during {
    color: var(--color-caution-text);
  }
`;

/** True when the craft has CPUs to show a column for. */
export function useHasVessel(vessel: Vessel): boolean {
  return useMemo(() => vessel.cpus.length > 0, [vessel.cpus.length]);
}
