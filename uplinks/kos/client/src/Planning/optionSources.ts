import { getActiveTelemetryClient, type PlanStepOptionSource, type TelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { isRunnablePath, KOS_ARCHIVE_FILES_TOPIC } from "../dataSource/kosArchive.js";
import { filesOf, KOS_LOADOUT_TOPIC, type LoadoutCpu, parseLoadout } from "../dataSource/kosLoadout.js";

type ActiveClient = () => TelemetryClient | undefined;

/*
 * One subscription to the active stream per source, held while anything
 * listens, with the names kept as one array until they change so a reader
 * comparing by reference sees no change where there is none. With `everyPayload`
 * a listener also hears a payload that leaves the names as they were, so a step
 * editor reads its inputs' faults again when what they read changes.
 */
function topicSource(
  topic: string,
  pick: (payload: unknown) => readonly string[] | undefined,
  activeClient: ActiveClient = getActiveTelemetryClient,
  everyPayload = false,
): PlanStepOptionSource {
  let names: readonly string[] | undefined;
  const listeners = new Set<() => void>();
  let held: { client: TelemetryClient; stop: () => void } | undefined;

  const take = (payload: unknown) => {
    const next = payload === undefined ? undefined : pick(payload);
    const same =
      next === names || (next !== undefined && names !== undefined && next.length === names.length && next.every((n, i) => n === names![i]));
    if (same) return false;
    names = next;
    return true;
  };

  return {
    read: () => {
      if (!held) take(activeClient()?.getValue(topic));
      return names;
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      const client = activeClient();
      if (client && held?.client !== client) {
        held?.stop();
        const stop = client.subscribe(topic, (payload) => {
          if (take(payload) || everyPayload) for (const l of listeners) l();
        });
        held = { client, stop };
      }
      return () => {
        listeners.delete(onChange);
        if (listeners.size === 0) {
          held?.stop();
          held = undefined;
        }
      };
    },
  };
}

/** Names, sorted and once each, or undefined for none, so an input with nothing to offer takes any name rather than none. */
function offered(names: Iterable<string>): readonly string[] | undefined {
  const list = [...new Set(names)].sort((a, b) => a.localeCompare(b));
  return list.length > 0 ? list : undefined;
}

/**
 * The name tags of the kOS CPUs on the craft in the VAB or SPH, the names a
 * predicted run finds a CPU by. It calls back on every change to the craft's
 * CPUs, a file added to one included, since the script step's file fault reads
 * which files each CPU carries.
 */
export function cpuTagSource(activeClient?: ActiveClient): PlanStepOptionSource {
  return topicSource(
    KOS_LOADOUT_TOPIC,
    (payload) => offered(parseLoadout(payload).flatMap((c) => (c.tag ? [c.tag] : []))),
    activeClient,
    true,
  );
}

/**
 * Every file on the Archive a CPU can run, a .ks or .ksm one, by its path
 * there, which is the name a CPU's launch files are listed by. Anything inside
 * a folder whose name starts with a dot is left out.
 */
export function archiveFileSource(activeClient?: ActiveClient): PlanStepOptionSource {
  return topicSource(
    KOS_ARCHIVE_FILES_TOPIC,
    (payload) => {
      if (!Array.isArray(payload)) return undefined;
      const rows: unknown[] = payload;
      return offered(
        rows.flatMap((row) => {
          if (typeof row !== "object" || row === null) return [];
          const path = Reflect.get(row, "path");
          return typeof path === "string" && Reflect.get(row, "isDir") !== true && isRunnablePath(path) ? [path] : [];
        }),
      );
    },
    activeClient,
  );
}

/**
 * The CPU on the craft in the VAB or SPH with this name tag, read from the
 * active stream now, or undefined when it is not known: no game connected, no
 * craft in the editor, or no CPU of that name.
 */
export function loadoutCpu(tag: string, activeClient?: ActiveClient): LoadoutCpu | undefined {
  if (tag === "") return undefined;
  return editorLoadout(activeClient)?.find((c) => c.tag === tag);
}

/**
 * Whether the CPU with this name tag takes `file` onto its drive at launch, or
 * undefined when that is not known because the CPU is not.
 */
export function carriesAtLaunch(tag: string, file: string, activeClient?: ActiveClient): boolean | undefined {
  const cpu = loadoutCpu(tag, activeClient);
  return cpu ? filesOf(cpu).includes(file) : undefined;
}

const SCENE_TOPIC = "spaceCenter.scene";

const inEditor = (payload: unknown) =>
  typeof payload === "object" && payload !== null && Reflect.get(payload, "scene") === "Editor";

/**
 * Keeps `kos.loadout` subscribed on `client` while the game is in the VAB or
 * SPH, so a step's card can read the craft's CPUs with nothing else listening.
 * Returns the function that lets go.
 */
export function holdEditorLoadout(client: TelemetryClient): () => void {
  /* The client forgets a Topic's last value when its last listener goes, and only the step editor's pickers listen. */
  let loadout: (() => void) | undefined;
  const stopScene = client.subscribe(SCENE_TOPIC, (payload) => {
    if (inEditor(payload)) loadout ??= client.subscribe(KOS_LOADOUT_TOPIC, () => {});
    else {
      loadout?.();
      loadout = undefined;
    }
  });
  return () => {
    stopScene();
    loadout?.();
    loadout = undefined;
  };
}

let held: { client: TelemetryClient; stop: () => void } | undefined;

/*
 * A client keeps a Topic's value only while something subscribes to it, and a
 * step's card and fault read the craft's CPUs outside any component, from
 * whatever else happens to hold them. So the first read holds them itself, on
 * the active stream, for as long as the page runs: the scene always, and the
 * CPUs while the game is in the VAB or SPH.
 */
function heldRead(activeClient: ActiveClient): TelemetryClient | undefined {
  const client = activeClient();
  if (client && held?.client !== client) {
    held?.stop();
    held = { client, stop: holdEditorLoadout(client) };
  }
  return client;
}

/**
 * The CPUs of the craft in the VAB or SPH, read from the active stream now, or
 * undefined when they are not known: no game connected, another scene, or no
 * word from kOS yet. Empty for a craft with no kOS CPU.
 */
export function editorLoadout(activeClient: ActiveClient = getActiveTelemetryClient): LoadoutCpu[] | undefined {
  const client = heldRead(activeClient);
  if (!client || !inEditor(client.getValue(SCENE_TOPIC))) return undefined;
  const payload = client.getValue(KOS_LOADOUT_TOPIC);
  return payload === undefined ? undefined : parseLoadout(payload);
}

/** True when the craft in the VAB or SPH is known and has no CPU with this name tag; false while that is not known. */
export function cpuMissing(tag: string, activeClient?: ActiveClient): boolean {
  if (tag === "") return false;
  const cpus = editorLoadout(activeClient);
  return cpus !== undefined && !cpus.some((c) => c.tag === tag);
}
