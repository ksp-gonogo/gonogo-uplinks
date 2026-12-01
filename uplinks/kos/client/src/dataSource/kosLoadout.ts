import type { TelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useState } from "react";
import type { KosLoadoutCpu } from "../__generated__/contract.js";
import { KosArchiveRefusal } from "./kosArchive.js";

export const KOS_LOADOUT_TOPIC = "kos.loadout";

/** A kOS CPU on the craft being built in the VAB or SPH, with the files it takes at launch. */
export type LoadoutCpu = Pick<KosLoadoutCpu, "partId" | "part" | "capacity" | "files"> & {
  tag: string | null;
  bootFile: string | null;
};

/** The CPUs of the craft being built in a `kos.loadout` payload, leaving out those of a craft in flight. */
export function parseLoadout(payload: unknown): LoadoutCpu[] {
  if (!Array.isArray(payload)) return [];
  const rows: unknown[] = payload;
  return rows.flatMap((row) => {
    if (typeof row !== "object" || row === null) return [];
    const r = row as Record<string, unknown>;
    if (typeof r.partId !== "string" || r.inFlight === true) return [];
    return [
      {
        partId: r.partId,
        part: typeof r.part === "string" ? r.part : "",
        tag: typeof r.tag === "string" && r.tag !== "" ? r.tag : null,
        bootFile: typeof r.bootFile === "string" ? r.bootFile : null,
        capacity: typeof r.capacity === "number" ? r.capacity : 0,
        files: Array.isArray(r.files) ? r.files.filter((f): f is string => typeof f === "string") : [],
      },
    ];
  });
}

/** The files a CPU takes at launch with its boot file, the boot file first. */
export function filesOf(cpu: LoadoutCpu): string[] {
  const rest = cpu.files.filter((f) => f !== cpu.bootFile);
  return cpu.bootFile ? [cpu.bootFile, ...rest] : rest;
}

/** The CPUs of the craft being built, from `kos.loadout`, leaving out those of a craft in flight. Undefined until the mod has answered, or with no stream. */
export function useLoadout(client: TelemetryClient | undefined): LoadoutCpu[] | undefined {
  const [cpus, setCpus] = useState<LoadoutCpu[]>();
  useEffect(() => {
    if (!client) return;
    return client.subscribe(KOS_LOADOUT_TOPIC, (payload) => setCpus(parseLoadout(payload)));
  }, [client]);
  return cpus;
}

/** The game's scene (`spaceCenter.scene`), undefined until it has been heard, or with no stream. */
export function useScene(client: TelemetryClient | undefined): string | undefined {
  const [scene, setScene] = useState<string>();
  useEffect(() => {
    if (!client) return;
    return client.subscribe("spaceCenter.scene", (payload) => {
      const value = typeof payload === "object" && payload !== null ? Reflect.get(payload, "scene") : undefined;
      setScene(typeof value === "string" ? value : undefined);
    });
  }, [client]);
  return scene;
}

/** Sends one `kos.loadout.*` command, rejecting with a {@link KosArchiveRefusal} when the mod refuses it. */
async function send(client: TelemetryClient, command: string, args: Record<string, unknown>): Promise<void> {
  let ack: unknown;
  try {
    ack = await client.dispatch(command, args).result;
  } catch (error) {
    const errorCode = typeof error === "object" && error !== null ? Reflect.get(error, "errorCode") : undefined;
    if (typeof errorCode !== "string") throw error;
    const reason = Reflect.get(error as object, "reason");
    throw new KosArchiveRefusal(command, errorCode, typeof reason === "string" ? reason : undefined);
  }
  if (typeof ack === "object" && ack !== null && Reflect.get(ack, "success") === false) {
    const errorCode = Reflect.get(ack, "errorCode");
    const reason = Reflect.get(ack, "reason");
    throw new KosArchiveRefusal(
      command,
      typeof errorCode === "string" ? errorCode : "unknown",
      typeof reason === "string" ? reason : undefined,
    );
  }
}

/** Gives the CPU `path` at launch, or takes it off. */
export function setLoadoutFile(client: TelemetryClient, partId: string, path: string, on: boolean): Promise<void> {
  return send(client, "kos.loadout.file", { partId, path, on });
}

/** Sets the CPU's name tag, or clears it with null. */
export function setLoadoutTag(client: TelemetryClient, partId: string, tag: string | null): Promise<void> {
  return send(client, "kos.loadout.tag", { partId, tag });
}

/** Makes `path` the CPU's boot file, or clears it with null. */
export function setLoadoutBoot(client: TelemetryClient, partId: string, path: string | null): Promise<void> {
  return send(client, "kos.loadout.boot", { partId, path });
}
