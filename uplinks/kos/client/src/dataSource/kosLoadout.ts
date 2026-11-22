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

function parse(payload: unknown): LoadoutCpu[] {
  if (!Array.isArray(payload)) return [];
  const rows: unknown[] = payload;
  return rows.flatMap((row) => {
    if (typeof row !== "object" || row === null) return [];
    const r = row as Record<string, unknown>;
    if (typeof r.partId !== "string") return [];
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

/** The CPUs of the craft being built, from `kos.loadout`. Empty outside the VAB and SPH, or with no stream. */
export function useLoadout(client: TelemetryClient | undefined): LoadoutCpu[] {
  const [cpus, setCpus] = useState<LoadoutCpu[]>([]);
  useEffect(() => {
    if (!client) return;
    return client.subscribe(KOS_LOADOUT_TOPIC, (payload) => setCpus(parse(payload)));
  }, [client]);
  return cpus;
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

/** Makes `path` the CPU's boot file, or clears it with null. */
export function setLoadoutBoot(client: TelemetryClient, partId: string, path: string | null): Promise<void> {
  return send(client, "kos.loadout.boot", { partId, path });
}
