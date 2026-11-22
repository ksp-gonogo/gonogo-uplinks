import type { TelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { registerAugment, useTelemetryClientOptional } from "@ksp-gonogo/sitrep-sdk";
import { Badge, Button, CloseIcon, EmptyState, IconButton, SearchBox, Tag } from "@ksp-gonogo/ui-kit";
import { useEffect, useMemo, useState } from "react";
import styled from "styled-components";
import { type KosArchiveEntry, KosArchiveClient } from "../dataSource/kosArchive.js";
import { type LoadoutCpu, setLoadoutBoot, setLoadoutFile, useLoadout } from "../dataSource/kosLoadout.js";
import { ArchiveTree, treeRows } from "../ScriptEditor/ArchiveTree.js";
import { messageFor } from "../ScriptEditor/messages.js";

/*
 * The props a mode's section is given, and its state. The sdk this Uplink
 * builds against does not name the sections slot yet, so the shapes are
 * written out here; they are the sdk's ModeSectionProps and SectionStatus.
 */
export interface SectionStatus {
  label: string;
  tone: "neutral" | "info" | "go" | "caution" | "warn" | "nogo" | "offline";
  detail?: string;
}

export interface ModeSectionProps {
  reportStatus: (status: SectionStatus | undefined) => void;
}

/** The files a CPU takes at launch with its boot file, the boot file first. */
export function filesOf(cpu: LoadoutCpu): string[] {
  const rest = cpu.files.filter((f) => f !== cpu.bootFile);
  return cpu.bootFile ? [cpu.bootFile, ...rest] : rest;
}

/** The bytes the CPU's files take, from the Archive's sizes; a file the Archive has no size for counts as nothing. */
export function bytesChosen(cpu: LoadoutCpu, sizes: ReadonlyMap<string, number>): number {
  return filesOf(cpu).reduce((total, path) => total + (sizes.get(path) ?? 0), 0);
}

const cpuName = (cpu: LoadoutCpu) => cpu.tag ?? "No name tag";

function useArchiveFiles(client: TelemetryClient | undefined): KosArchiveEntry[] | null {
  const [entries, setEntries] = useState<KosArchiveEntry[] | null>(null);
  useEffect(() => {
    if (!client) return;
    const archive = new KosArchiveClient(client);
    const off = archive.onFiles(setEntries);
    return () => {
      off();
      archive.dispose();
    };
  }, [client]);
  return entries;
}

/**
 * The kOS CPUs of the craft being built, each with the Archive files it takes
 * onto its drive at launch and which of them it boots from. The Planning pane's
 * section, shown while the craft is in the VAB or SPH.
 */
export function CpuLoadout({ reportStatus }: ModeSectionProps) {
  const client = useTelemetryClientOptional();
  const cpus = useLoadout(client);
  const entries = useArchiveFiles(client);
  const [error, setError] = useState<string | null>(null);
  const sizes = useMemo(
    () => new Map((entries ?? []).flatMap((e) => (e.size != null ? [[e.path, e.size] as const] : []))),
    [entries],
  );
  const overfull = cpus.some((c) => bytesChosen(c, sizes) > c.capacity);

  useEffect(() => {
    reportStatus(overfull ? { label: "Files do not fit", tone: "caution" } : undefined);
  }, [overfull, reportStatus]);

  if (!client) return <EmptyState layout="inline">Waiting for the game</EmptyState>;
  if (cpus.length === 0) return <EmptyState layout="inline">No kOS CPU on the craft</EmptyState>;
  return (
    <List>
      {error && (
        <ErrorRow role="alert">
          <span>{error}</span>
          <Button size="sm" variant="ghost" onClick={() => setError(null)}>
            Dismiss
          </Button>
        </ErrorRow>
      )}
      {cpus.map((cpu) => (
        <CpuCard
          key={cpu.partId}
          cpu={cpu}
          client={client}
          entries={entries}
          sizes={sizes}
          onError={(e) => setError(messageFor(e))}
        />
      ))}
    </List>
  );
}

function CpuCard({
  cpu,
  client,
  entries,
  sizes,
  onError,
}: {
  cpu: LoadoutCpu;
  client: TelemetryClient;
  entries: KosArchiveEntry[] | null;
  sizes: ReadonlyMap<string, number>;
  onError: (e: unknown) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const files = filesOf(cpu);
  const used = bytesChosen(cpu, sizes);
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  const remove = (path: string) =>
    act(async () => {
      if (cpu.bootFile === path) await setLoadoutBoot(client, cpu.partId, null);
      if (cpu.files.includes(path)) await setLoadoutFile(client, cpu.partId, path, false);
    });
  const makeBoot = (path: string) => act(() => setLoadoutBoot(client, cpu.partId, path));
  const add = (path: string) =>
    act(async () => {
      await setLoadoutFile(client, cpu.partId, path, true);
      setPicking(false);
    });

  return (
    <Card aria-label={`${cpuName(cpu)}, ${cpu.part}`}>
      <CpuHead>
        <span className="tag">{cpuName(cpu)}</span>
        <span className="part">{cpu.part}</span>
        <span className="drive">
          {`${used} of ${cpu.capacity} bytes`}
          {used > cpu.capacity && (
            <Badge size="sm" tone="caution">
              does not fit
            </Badge>
          )}
        </span>
      </CpuHead>
      {files.length === 0 ? (
        <p className="none">No files at launch</p>
      ) : (
        <Files aria-label={`Files on ${cpuName(cpu)} at launch`}>
          {files.map((path) => {
            const boot = cpu.bootFile === path;
            return (
              <li key={path}>
                <span className="path">{path}</span>
                {boot ? (
                  <Tag label="boot file" />
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Make boot file: ${path}`}
                    disabled={busy}
                    onClick={() => void makeBoot(path)}
                  >
                    Make boot file
                  </Button>
                )}
                <IconButton aria-label={`Remove ${path} from ${cpuName(cpu)}`} disabled={busy} onClick={() => void remove(path)}>
                  <CloseIcon />
                </IconButton>
              </li>
            );
          })}
        </Files>
      )}
      {picking ? (
        <FilePicker
          entries={entries}
          taken={new Set(files)}
          cpu={cpuName(cpu)}
          onPick={(path) => void add(path)}
          onClose={() => setPicking(false)}
        />
      ) : (
        <Button size="sm" disabled={busy} onClick={() => setPicking(true)}>
          Add file
        </Button>
      )}
    </Card>
  );
}

/* Folders whose names start with a dot, such as .git, hold tools' files and nothing a CPU is meant to carry. */
export function isPickable(entry: KosArchiveEntry): boolean {
  return !entry.path.split("/").some((segment) => segment.startsWith("."));
}

/** The Archive's files to add one from, searched by any part of its path, in the Script Editor's own tree. */
function FilePicker({
  entries,
  taken,
  cpu,
  onPick,
  onClose,
}: {
  entries: KosArchiveEntry[] | null;
  taken: ReadonlySet<string>;
  cpu: string;
  onPick: (path: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const rows = entries ? treeRows(entries.filter(isPickable), collapsed, query) : [];
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  return (
    <Picker role="group" aria-label={`Add a file to ${cpu}`}>
      <PickerHead>
        <SearchBox value={query} onChange={setQuery} aria-label="Search the Archive" placeholder="Search the Archive" autoFocus />
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </PickerHead>
      <ArchiveTree
        label="Archive"
        rows={rows}
        collapsed={query ? new Set() : collapsed}
        empty={
          entries === null ? (
            <EmptyState layout="inline">Reading the Archive</EmptyState>
          ) : rows.length === 0 ? (
            <EmptyState layout="inline">{query ? "No file matches" : "The Archive is empty"}</EmptyState>
          ) : null
        }
        onToggle={(folder) =>
          setCollapsed((s) => {
            const next = new Set(s);
            if (next.has(folder)) next.delete(folder);
            else next.add(folder);
            return next;
          })
        }
        onPick={(entry) => !taken.has(entry.path) && onPick(entry.path)}
        inRow={(entry) => taken.has(entry.path) && <span className="taken">added</span>}
      />
    </Picker>
  );
}

registerAugment({
  id: "kos.cpu-loadout",
  augments: "mode-sections.planning",
  label: "kOS CPUs",
  component: CpuLoadout,
});

const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
`;

const ErrorRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--color-caution-text);
  & > span {
    flex: 1;
  }
`;

const Card = styled.section`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 8px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 6px;
  & .none {
    margin: 0;
    color: var(--color-text-faint);
  }
`;

const CpuHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 6px;
  width: 100%;
  & .tag {
    font-family: var(--font-family-mono);
    font-weight: 600;
  }
  & .part {
    color: var(--color-text-muted);
  }
  & .drive {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    color: var(--color-text-muted);
  }
`;

const Files = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 2px;
  & li {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 24px;
  }
  & .path {
    flex: 1;
    min-width: 0;
    font-family: var(--font-family-mono);
    overflow-wrap: anywhere;
  }
`;

const Picker = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  max-height: 260px;
  padding: 6px;
  border: 1px solid var(--color-border-strong);
  border-radius: 6px;
  & .taken {
    font-family: var(--font-family-sans, sans-serif);
    color: var(--color-text-faint);
  }
`;

const PickerHead = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  & > :first-child {
    flex: 1;
  }
`;
