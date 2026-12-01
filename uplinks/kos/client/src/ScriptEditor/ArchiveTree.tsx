import { ChevronDownIcon, ChevronRightIcon, Tooltip } from "@ksp-gonogo/ui-kit";
import type { ReactNode } from "react";
import { styled } from "styled-components";
import type { KosArchiveEntry } from "../dataSource/kosArchive.js";

/** One row of the Archive tree: a file or folder, how deep it sits, and its own name. */
export interface ArchiveTreeRow {
  entry: KosArchiveEntry;
  depth: number;
  name: string;
}

/**
 * The rows of the Archive tree, folders before files at each level, without
 * what sits inside a collapsed folder. With a `query`, only the files whose
 * path holds it (in any case) and the folders above them, every folder open.
 */
export function treeRows(entries: readonly KosArchiveEntry[], collapsed: ReadonlySet<string>, query = ""): ArchiveTreeRow[] {
  const sorted = [...entries].sort((a, b) => {
    const pa = a.path.split("/");
    const pb = b.path.split("/");
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
      const sa = pa[i] ?? "";
      const sb = pb[i] ?? "";
      if (sa === sb) continue;
      const aDir = i < pa.length - 1 || a.isDir;
      const bDir = i < pb.length - 1 || b.isDir;
      if (aDir !== bDir) return aDir ? -1 : 1;
      return sa.localeCompare(sb);
    }
    return pa.length - pb.length;
  });
  const q = query.trim().toLowerCase();
  const shown = (e: KosArchiveEntry) => {
    if (q) {
      if (!e.isDir) return e.path.toLowerCase().includes(q);
      return entries.some((f) => !f.isDir && f.path.startsWith(`${e.path}/`) && f.path.toLowerCase().includes(q));
    }
    const parts = e.path.split("/");
    for (let i = 1; i < parts.length; i++) if (collapsed.has(parts.slice(0, i).join("/"))) return false;
    return true;
  };
  return sorted.filter(shown).map((entry) => {
    const parts = entry.path.split("/");
    return { entry, depth: parts.length - 1, name: parts[parts.length - 1] ?? entry.path };
  });
}

/** Whether the Script Editor can open a file: a .ks, .txt or .json one, as the file commands take them as text. */
export function isEditable(path: string): boolean {
  return /\.(ks|txt|json)$/i.test(path);
}

/**
 * The Archive's files and folders as a tree: a folder opens and closes, a file
 * is picked. `inRow` adds to a row's button and `beside` sits after it, such
 * as the screens a file is open on and the CPUs that hold it. A file
 * `unpickable` gives a reason for is shown muted with that reason as its tip,
 * and picking it does nothing.
 */
export function ArchiveTree({
  rows,
  collapsed,
  active,
  label,
  onToggle,
  onPick,
  inRow,
  beside,
  empty,
  unpickable,
}: {
  rows: readonly ArchiveTreeRow[];
  collapsed: ReadonlySet<string>;
  active?: string | null;
  label?: string;
  onToggle: (folder: string) => void;
  onPick: (entry: KosArchiveEntry) => void;
  inRow?: (entry: KosArchiveEntry) => ReactNode;
  beside?: (entry: KosArchiveEntry) => ReactNode;
  empty?: ReactNode;
  unpickable?: (entry: KosArchiveEntry) => string | null;
}) {
  return (
    <Tree role="tree" aria-label={label}>
      {empty}
      {rows.map(({ entry, depth, name }) => {
        const isCollapsed = collapsed.has(entry.path);
        const refused = entry.isDir ? null : (unpickable?.(entry) ?? null);
        const row = (
          <TreeRowButton
            type="button"
            role="treeitem"
            aria-expanded={entry.isDir ? !isCollapsed : undefined}
            aria-selected={entry.path === active}
            aria-disabled={refused ? true : undefined}
            $depth={depth}
            $active={entry.path === active}
            $muted={refused !== null}
            onClick={() => {
              if (entry.isDir) onToggle(entry.path);
              else if (!refused) onPick(entry);
            }}
          >
            {entry.isDir ? isCollapsed ? <ChevronRightIcon /> : <ChevronDownIcon /> : <Spacer />}
            <RowName>{entry.isDir ? `${name}/` : name}</RowName>
            {inRow?.(entry)}
          </TreeRowButton>
        );
        return (
          <TreeRow key={entry.path}>
            {refused ? <Tooltip text={refused}>{row}</Tooltip> : row}
            {beside?.(entry)}
          </TreeRow>
        );
      })}
    </Tree>
  );
}

const Tree = styled.div`
  overflow: auto;
  min-height: 0;
  flex: 1;
`;

const TreeRow = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  & > button:first-child {
    flex: 1;
    min-width: 0;
  }
`;

const TreeRowButton = styled.button<{ $depth: number; $active: boolean; $muted: boolean }>`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  width: 100%;
  text-align: left;
  font: inherit;
  font-family: var(--font-family-mono);
  color: ${(p) => (p.$muted ? "var(--color-text-muted)" : "var(--color-text-primary)")};
  background: ${(p) => (p.$active ? "var(--color-surface-raised)" : "transparent")};
  border: 0;
  border-radius: 4px;
  padding: 2px 4px 2px ${(p) => 4 + p.$depth * 12}px;
  cursor: ${(p) => (p.$muted ? "default" : "pointer")};
  &:hover {
    background: var(--color-surface-raised);
  }
  &:focus-visible {
    outline: 2px solid #00ff88;
    outline-offset: 2px;
  }
  svg {
    width: 12px;
    height: 12px;
    flex: none;
  }
`;

const Spacer = styled.span`
  width: 12px;
  flex: none;
`;

const RowName = styled.span`
  overflow-wrap: anywhere;
`;
