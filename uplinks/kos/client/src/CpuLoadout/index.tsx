import type { TelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { registerAugment, usePlanningPilotEvents, useTelemetryClientOptional, useViewUt } from "@ksp-gonogo/sitrep-sdk";
import { Badge, Button, CloseIcon, EmptyState, IconButton, SearchBox, Tag, TextField } from "@ksp-gonogo/ui-kit";
import { useEffect, useMemo, useRef, useState } from "react";
import { styled } from "styled-components";
import { isPickablePath, isRunnablePath, type KosArchiveEntry, KosArchiveClient } from "../dataSource/kosArchive.js";
import { filesOf, type LoadoutCpu, setLoadoutBoot, setLoadoutFile, setLoadoutTag, useLoadout, useScene } from "../dataSource/kosLoadout.js";
import { ArchiveTree, treeRows } from "../ScriptEditor/ArchiveTree.js";
import { CpuStateList } from "../Planning/CpuStateList.js";
import { cpuStates } from "../Planning/cpuStates.js";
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

/**
 * The bytes the CPU's files take, from the Archive's sizes. `atLeast` is the
 * sum of the sizes known, and `complete` says whether every file had one, so
 * that the sum is the whole.
 */
export function bytesChosen(cpu: LoadoutCpu, sizes: ReadonlyMap<string, number>): { atLeast: number; complete: boolean } {
  let atLeast = 0;
  let complete = true;
  for (const path of filesOf(cpu)) {
    const size = sizes.get(path);
    if (size === undefined) complete = false;
    else atLeast += size;
  }
  return { atLeast, complete };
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
  const loaded = useLoadout(client);
  const scene = useScene(client);
  const cpus = loaded ?? [];
  const entries = useArchiveFiles(client);
  const [error, setError] = useState<string | null>(null);
  const sizes = useMemo(
    () => new Map((entries ?? []).flatMap((e) => (e.size != null ? [[e.path, e.size] as const] : []))),
    [entries],
  );
  const overfull = cpus.some((c) => bytesChosen(c, sizes).atLeast > c.capacity);

  useEffect(() => {
    reportStatus(overfull ? { label: "Files do not fit", tone: "caution" } : undefined);
  }, [overfull, reportStatus]);

  if (!client) return <EmptyState layout="inline">Waiting for the game</EmptyState>;
  if (scene === "Flight") return <EmptyState layout="inline">Shown while the craft is in the VAB or SPH</EmptyState>;
  if (loaded === undefined || scene === undefined) return <EmptyState layout="inline">Waiting for the game</EmptyState>;
  if (cpus.length === 0) return <EmptyState layout="inline">No kOS CPU on the craft</EmptyState>;
  return (
    <List>
      <CpusAtCursor cpus={cpus} />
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

/** What each CPU's script is doing at the Timeline's moment of the predicted flight. Nothing while no script of the flight has run. */
function CpusAtCursor({ cpus }: { cpus: readonly LoadoutCpu[] }) {
  const events = usePlanningPilotEvents();
  const at = useViewUt();
  if (!events || at === undefined) return null;
  if (!events.some((e) => e.runner !== undefined)) return null;
  return <CpuStateList cpus={cpus.map((c) => c.tag ?? "")} states={cpuStates(events, Number(at))} />;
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
  const [tag, setTag] = useState(cpu.tag ?? "");
  /** The name last sent and not yet echoed, so leaving the field after Enter sends nothing further. */
  const sentTag = useRef<string>();
  useEffect(() => {
    sentTag.current = undefined;
    setTag(cpu.tag ?? "");
  }, [cpu.tag]);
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
  const rename = () => {
    const next = tag.trim();
    if (next === (sentTag.current ?? cpu.tag ?? "")) return;
    sentTag.current = next;
    void act(async () => {
      try {
        await setLoadoutTag(client, cpu.partId, next === "" ? null : next);
      } catch (e) {
        if (sentTag.current === next) sentTag.current = undefined;
        throw e;
      }
    });
  };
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
          {used.complete
            ? `${used.atLeast} of ${cpu.capacity} bytes`
            : `Size not known, drive ${cpu.capacity} bytes`}
          {used.atLeast > cpu.capacity && (
            <Badge size="sm" tone="caution">
              does not fit
            </Badge>
          )}
        </span>
      </CpuHead>
      <NameTag
        onSubmit={(e) => {
          e.preventDefault();
          rename();
        }}
        onBlur={rename}
      >
        <TextField label="Name tag" value={tag} onChange={setTag} placeholder="No name tag" />
      </NameTag>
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

/** Whether the Archive entry is one a CPU may be given: a file it can run, by {@link isRunnablePath}, the rule the kOS script step's file picker keeps too. A folder is kept so the tree can open it. */
export function isPickable(entry: KosArchiveEntry): boolean {
  return entry.isDir ? isPickablePath(entry.path) : isRunnablePath(entry.path);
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

/* Enter sends the name tag, as leaving the field does. */
const NameTag = styled.form`
  width: 100%;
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
