import type { ComponentProps, TelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import * as sdk from "@ksp-gonogo/sitrep-sdk";
import { registerComponent, useActionInput, useTelemetryClientOptional } from "@ksp-gonogo/sitrep-sdk";
import * as kit from "@ksp-gonogo/ui-kit";
import {
  Button,
  CloseIcon,
  PlayIcon,
  EmptyState,
  FilterRegion,
  IconButton,
  Notice,
  Panel,
  PlusIcon,
  Section,
  Tabs,
  TextButton,
  useRowFilter,
} from "@ksp-gonogo/ui-kit";
import type { ComponentType, ReactNode } from "react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { styled } from "styled-components";
import type { KosDocEvent, KosDocPeer, KosTraceFrame } from "../__generated__/contract.js";
import { isPickablePath, type KosArchiveEntry, KosArchiveClient } from "../dataSource/kosArchive.js";
import { KOS_DOC_TOPIC, KosSharedDoc } from "../dataSource/kosSharedDoc.js";
import { KOS } from "../uplink.js";
import { isScript } from "./check.js";
import { CodeEditor, editorExtensions } from "./CodeEditor.js";
import { colourFor, setStopLine } from "./decorations.js";
import { importsOf } from "./kerboscript.js";
import { mapLineToNow } from "./mapLine.js";
import { listOfNames, messageFor, NOT_EDITABLE, runRefusedMessage } from "./messages.js";
import { ReadOnlyEditor } from "./ReadOnlyEditor.js";
import { ArchiveTree, isEditable, treeRows } from "./ArchiveTree.js";
import { CpuColumn, RunBox, RunMenu, type RunRecord, archivePathOfFrame, useVessel } from "./vessel.js";

/** The name a screen goes by when it has none of its own, on its cursor and its saves. */
export const UNNAMED_SCREEN = "Unnamed screen";

/*
 * The screen's own name arrives through `useScreenName`, which sdks before it
 * existed do not export. The lookup is made once, when this module loads, so
 * every render calls the same hook or none. The name is built rather than
 * written so a bundler does not warn that an older sdk lacks it.
 */
const SCREEN_NAME_HOOK = ["use", "Screen", "Name"].join("");
const screenNameHook = (sdk as Record<string, unknown>)[SCREEN_NAME_HOOK];
const useScreenNameIfAny: () => string | undefined =
  typeof screenNameHook === "function" ? (screenNameHook as () => string | undefined) : () => undefined;

/*
 * The kit's save and delete icons arrive in a later kit than the one this
 * Uplink builds against. Looked up once by name, as the screen-name hook is:
 * with them the file's controls are icons on the tab line, without them short
 * text buttons in the same place.
 */
const iconFromKit = (name: string): ComponentType | undefined => {
  const found = (kit as Record<string, unknown>)[name];
  return typeof found === "function" || (typeof found === "object" && found !== null) ? (found as ComponentType) : undefined;
};
const SaveIcon = iconFromKit("SaveIcon");
const DeleteIcon = iconFromKit("DeleteIcon");

const scriptEditorActions = [
  {
    id: "save",
    label: "Save the open file",
    accepts: ["button"],
    description: "Saves the file open in the editor to the Archive, with every screen's edits in it.",
  },
] as const;

export type ScriptEditorActions = typeof scriptEditorActions;

/** Who is in each shared text, from the presence every screen hears on `kos.doc`. */
function usePresenceByPath(client: TelemetryClient | undefined) {
  const store = useMemo(() => {
    const byPath = new Map<string, KosDocPeer[]>();
    const listeners = new Set<() => void>();
    let version = 0;
    return {
      byPath,
      apply(event: KosDocEvent) {
        if (event.kind === "presence" || event.kind === "snapshot") {
          byPath.set(event.path, event.peers ?? []);
        } else if (event.kind === "renamed" && event.newPath) {
          byPath.set(event.newPath, byPath.get(event.path) ?? []);
          byPath.delete(event.path);
        } else return;
        version++;
        for (const l of listeners) l();
      },
      clear: () => {
        if (byPath.size === 0) return;
        byPath.clear();
        version++;
        for (const l of listeners) l();
      },
      subscribe(l: () => void) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      get version() {
        return version;
      },
    };
  }, []);
  useEffect(() => client?.subscribe(KOS_DOC_TOPIC, (p) => store.apply(p as KosDocEvent)), [client, store]);
  useSyncExternalStore(store.subscribe, () => store.version);
  return store;
}

/** Below this width, in pixels, the file tree folds behind a "Files" toggle so the editor keeps the tile. */
const NARROW_PX = 620;

function useNarrow(ref: { current: HTMLElement | null }): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setNarrow((entry?.contentRect.width ?? NARROW_PX) < NARROW_PX));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return narrow;
}

/** Re-renders whenever the shared text reports a change to who is in it or what is unsaved. */
function useDocTick(doc: KosSharedDoc | undefined) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!doc) return;
    const bump = () => setTick((n) => n + 1);
    const offPresence = doc.onPresence(bump);
    const offTransaction = doc.onTransaction((tr) => tr.docChanged && bump());
    return () => {
      offPresence();
      offTransaction();
    };
  }, [doc]);
}

/**
 * The Archive client for this widget, made and disposed by one effect, so an
 * effect that runs twice (as React's strict mode does) never keeps a disposed
 * client that has stopped hearing its answers.
 */
function useArchiveClient(client: TelemetryClient | undefined): KosArchiveClient | undefined {
  const [archive, setArchive] = useState<KosArchiveClient>();
  useEffect(() => {
    if (!client) return;
    const made = new KosArchiveClient(client);
    setArchive(made);
    return () => {
      made.dispose();
      setArchive((current) => (current === made ? undefined : current));
    };
  }, [client]);
  return archive;
}

/** Milliseconds before a file that was already open is asked for again, when the game did not give it. */
const REOPEN_WAIT_MS = 2000;

/** Opens `doc`. One that replaces an open copy is asked for until it opens or is closed, and `onRefused` hears the first failure. */
async function openUntilAnswered(doc: KosSharedDoc, carry: KosSharedDoc | undefined, onRefused: (error: unknown) => void): Promise<void> {
  if (!carry) return doc.open();
  for (let asked = 0; ; asked++) {
    try {
      return await doc.open(carry);
    } catch (e) {
      if (doc.isClosed) throw e;
      if (asked === 0) onRefused(e);
      await new Promise((resolve) => setTimeout(resolve, REOPEN_WAIT_MS));
      if (doc.isClosed) throw e;
    }
  }
}

function ScriptEditorComponent(_: ComponentProps<Record<string, never>>) {
  const client = useTelemetryClientOptional();
  const name = useScreenNameIfAny()?.trim() || UNNAMED_SCREEN;
  const archive = useArchiveClient(client);

  const [entries, setEntries] = useState<KosArchiveEntry[] | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  /* The file kOS last failed to check, and why. */
  const [unchecked, setUnchecked] = useState<{ path: string; why: string }>();
  const [docs, setDocs] = useState<Map<string, KosSharedDoc>>(new Map());
  const [notice, setNotice] = useState<{ tone: "info" | "warn"; text: string; path?: string } | null>(null);
  const [creating, setCreating] = useState<"file" | "folder" | null>(null);
  const [draftName, setDraftName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [outsideSeen, setOutsideSeen] = useState<Set<string>>(new Set());
  const shellRef = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(shellRef);
  const presence = usePresenceByPath(client);
  const vessel = useVessel(
    archive,
    name,
    (e, path, refusedRunOn) =>
      setNotice({ tone: "warn", text: refusedRunOn ? runRefusedMessage(path, refusedRunOn) : messageFor(e), path }),
    (path) => setNotice((shown) => (shown?.path === path ? null : shown)),
  );
  const [runAnchor, setRunAnchor] = useState<HTMLElement | null>(null);
  const [asRun, setAsRun] = useState<{ path: string; rev: number; text: string; line: number } | null>(null);
  const docsRef = useRef(docs);
  docsRef.current = docs;

  useEffect(() => archive?.onFiles(setEntries), [archive]);

  useEffect(() => {
    for (const doc of docsRef.current.values()) doc.rename(name);
  }, [name]);

  useEffect(() => () => {
    for (const doc of docsRef.current.values()) doc.close();
  }, []);

  const saveRef = useRef<() => void>(() => {});
  const activeDoc = active ? docs.get(active) : undefined;
  useDocTick(activeDoc);

  /**
   * Joins the shared text of `path` over `link`, carrying over the unsent
   * typing of the copy it replaces. A file that was already open keeps its tab
   * and is asked for until the game answers, since a game still loading may
   * not answer the first time.
   */
  const joinDoc = useCallback(
    async (link: TelemetryClient, path: string, carry?: KosSharedDoc) => {
      const doc = new KosSharedDoc(link, path, name, editorExtensions(saveRef, `${path}, shared with every screen`, isScript(path)));
      doc.onLinkLost(presence.clear);
      doc.onPushRefused((e) => setNotice({ tone: "warn", text: messageFor(e) }));
      doc.onRenamed((from, to) => {
        setDocs((m) => {
          const next = new Map<string, KosSharedDoc>();
          for (const [key, value] of m) next.set(key === from ? to : key, value);
          return next;
        });
        setOpen((list) => list.map((p) => (p === from ? to : p)));
        setActive((current) => (current === from ? to : current));
      });
      setDocs((m) => new Map(m).set(path, doc));
      try {
        let refused: string | undefined;
        await openUntilAnswered(doc, carry, (e) => {
          refused = messageFor(e);
          setNotice({ tone: "warn", text: refused });
        });
        if (refused) setNotice((shown) => (shown?.text === refused ? null : shown));
        setDocs((m) => new Map(m));
      } catch (e) {
        // Closed while opening, as by closing its tab, so nothing failed and the tab list is no longer this copy's to change.
        if (doc.isClosed) return;
        doc.close();
        setDocs((m) => {
          if (m.get(path) !== doc) return m;
          const next = new Map(m);
          next.delete(path);
          return next;
        });
        setOpen((list) => list.filter((p) => p !== path));
        setNotice({ tone: "warn", text: messageFor(e) });
      }
    },
    [name, presence],
  );

  const openFile = useCallback(
    async (path: string) => {
      setActive(path);
      setOpen((list) => (list.includes(path) ? list : [...list, path]));
      if (!client || docsRef.current.has(path)) return;
      await joinDoc(client, path);
    },
    [client, joinDoc],
  );

  /*
   * A new link to the game (a reconnect, or the stream mounted again) leaves
   * every open copy talking to the old one, so each is joined again over the
   * new link, keeping what had not been sent.
   */
  const linkRef = useRef(client);
  useEffect(() => {
    // With no link at all the copies are kept, so their typing is carried to the next one.
    if (!client || linkRef.current === client) return;
    linkRef.current = client;
    const previous = docsRef.current;
    if (previous.size === 0) return;
    setDocs(new Map());
    for (const [path, doc] of previous) {
      doc.close();
      void joinDoc(client, path, doc);
    }
  }, [client, joinDoc]);

  const closeFile = (path: string) => {
    docs.get(path)?.close();
    setDocs((m) => {
      const next = new Map(m);
      next.delete(path);
      return next;
    });
    const rest = open.filter((p) => p !== path);
    setOpen(rest);
    if (active === path) setActive(rest[rest.length - 1] ?? null);
  };

  const save = useCallback(async () => {
    if (!activeDoc) return;
    try {
      await activeDoc.save();
      setNotice(null);
    } catch (e) {
      setNotice({ tone: "warn", text: messageFor(e) });
    }
  }, [activeDoc]);
  saveRef.current = () => void save();

  useActionInput<ScriptEditorActions>({
    save: (payload) => {
      if (payload.kind === "button" && payload.value !== true) return undefined;
      void save();
      return undefined;
    },
  });

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!archive || !creating) return;
    const path = draftName.trim().replace(/^\/+/, "");
    try {
      if (creating === "folder") await archive.mkdir(path, name);
      else {
        const file = /\.[a-z]+$/i.test(path) ? path : `${path}.ks`;
        await archive.write(file, "", null, name);
        void openFile(file);
      }
      setCreating(null);
      setDraftName("");
      setNotice(null);
    } catch (err) {
      setNotice({ tone: "warn", text: messageFor(err) });
    }
  };

  const remove = async () => {
    if (!archive || !active) return;
    try {
      const current = await archive.read(active);
      await archive.delete(active, current.hash, name);
      closeFile(active);
      setConfirmDelete(false);
    } catch (e) {
      setNotice({ tone: "warn", text: messageFor(e) });
    }
  };

  /** Runs the open file's saved text on a CPU, saving unsaved edits first. */
  const runOn = async (tag: string) => {
    setRunAnchor(null);
    if (!activeDoc?.isOpen || !active) return;
    try {
      await vessel.run(active, tag, async () => {
        if (activeDoc.unsaved) await activeDoc.save();
        return { text: activeDoc.state.doc.toString(), rev: activeDoc.rev };
      });
    } catch (e) {
      setNotice({ tone: "warn", text: messageFor(e), path: active });
    }
  };

  /** Opens the file a frame stopped in, with the line carried from the revision that ran to where it is now. */
  const openFrame = async (frame: KosTraceFrame, run: RunRecord) => {
    if (!archive) return;
    const { path, rev } = archivePathOfFrame(frame, run);
    setAsRun(null);
    await openFile(path);
    const doc = docsRef.current.get(path);
    if (!doc) return;
    for (let i = 0; i < 50 && !doc.isOpen; i++) await new Promise((r) => setTimeout(r, 20));
    if (!doc.isOpen) return;
    let line = frame.line;
    let title = `Stopped here`;
    if (rev != null) {
      try {
        const then = await archive.read(path, rev);
        const mapped = mapLineToNow(then.text, doc.state.doc.toString(), frame.line);
        line = mapped.line;
        const since = (await archive.revisions(path)).filter((r) => r.rev > rev).map((r) => r.by ?? "outside Gonogo");
        const editors = [...new Set([...since, ...doc.editedBy])];
        title =
          (mapped.edited || mapped.line !== frame.line) && editors.length > 0
            ? `Stopped here in rev ${rev}, line ${frame.line}. Edited since by ${listOfNames(editors)}`
            : `Stopped here in rev ${rev}, line ${frame.line}`;
      } catch {
        // Without the revision the line stays as kOS named it.
      }
    }
    if (line > doc.state.doc.lines) return;
    const at = doc.state.doc.line(line).from;
    doc.dispatch({ effects: setStopLine.of({ line, title }), selection: { anchor: at }, scrollIntoView: true });
  };

  /** Puts the exact text that ran in place of the live text, read only, or puts the live text back. */
  const toggleAsRun = async (frame: KosTraceFrame, run: RunRecord) => {
    if (asRun) {
      setAsRun(null);
      return;
    }
    const { path, rev } = archivePathOfFrame(frame, run);
    if (!archive || rev == null) return;
    try {
      const then = await archive.read(path, rev);
      await openFile(path);
      setAsRun({ path, rev, text: then.text, line: frame.line });
    } catch (e) {
      setNotice({ tone: "warn", text: messageFor(e) });
    }
  };

  const myClients = new Set([...docs.values()].map((d) => d.clientId));
  const othersIn = (path: string) => (presence.byPath.get(path) ?? []).filter((p) => !myClients.has(p.clientId));

  if (!client) {
    return (
      <EditorPanel>
        <EmptyState layout="fill">Waiting for the game</EmptyState>
      </EditorPanel>
    );
  }

  /* A dot folder such as .git holds tools' files, which are left out of the tree as they are from every picker. */
  const listed = entries?.filter((e) => isPickablePath(e.path)) ?? null;
  const filter = useRowFilter({ label: "Filter files", placeholder: "Filter files..." });
  const rows = listed ? filteredRows(listed, collapsed, filter) : [];
  const ready = activeDoc?.isOpen ? activeDoc : undefined;
  const marks = ready ? ready.outsideMarks() : [];
  const clash = marks.some((m) => m.clash);
  const others = active ? othersIn(active) : [];
  const status = [
    ready && ready.editedBy.length > 0 ? `Unsaved edits by ${listOfNames(ready.editedBy)}` : null,
    others.length > 0 ? `Also here: ${listOfNames(others.map((p) => p.name))}` : null,
  ].filter((x): x is string => x !== null);
  // On a narrow tile the files sit behind a toggle; with nothing open they are the whole tile.
  const filesAsOverlay = narrow && open.length > 0;
  const showFiles = !filesAsOverlay || filesOpen;

  const importEditors = ready
    ? importsOf(ready.state.doc.toString()).flatMap((path) => {
        const editing = othersIn(path);
        return editing.length > 0 ? [{ path, names: editing.map((p) => p.name) }] : [];
      })
    : [];
  const activeTab = () => (
    <TabBody>
      {active && (
        <StatusLine>
          <span className="path" title={active}>
            {active}
          </span>
          <span className="rev">{activeDoc?.rev != null ? `rev ${activeDoc.rev}` : "Not saved yet"}</span>
          {others.length > 0 && <span>Also here: {listOfNames(others.map((p) => p.name))}</span>}
          {importEditors.map(({ path, names }) => (
            <TextButton key={path} onClick={() => void openFile(path)} title={`Open ${path}`}>
              {listOfNames(names)} editing {path}
            </TextButton>
          ))}
          {ready && ready.editedBy.length > 0 && <span className="unsaved">Unsaved edits by {listOfNames(ready.editedBy)}</span>}
          {unchecked && unchecked.path === active && (
            <span className="unsaved" title={unchecked.why}>
              Not checked by kOS
            </span>
          )}
        </StatusLine>
      )}
      <EditorArea>
        {asRun && asRun.path === active ? (
          <ReadOnlyEditor
            key={`${asRun.path}@${asRun.rev}`}
            text={asRun.text}
            stopLine={asRun.line}
            label={`${asRun.path} rev ${asRun.rev}, as it ran`}
          />
        ) : ready ? (
          <CodeEditor
            key={active ?? ""}
            doc={ready}
            onChecked={(why) => setUnchecked(why === undefined ? undefined : { path: ready.path, why })}
          />
        ) : (
          <EmptyState layout="fill">Opening</EmptyState>
        )}
      </EditorArea>
    </TabBody>
  );
  const tabs = open.map((path) => ({
    id: path,
    label: baseName(path),
    content: path === active ? activeTab() : null,
  }));

  return (
    <EditorPanel>
      <Shell ref={shellRef} $narrow={narrow}>
        {showFiles && (
          <Files aria-label="Archive files" $overlay={filesAsOverlay}>
            <FilesHead>
              {creating ? (
                <CreateForm onSubmit={create}>
                  <input
                    aria-label={creating === "file" ? "New file name" : "New folder name"}
                    placeholder={creating === "file" ? "lib/name.ks" : "lib/folder"}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && setCreating(null)}
                    // biome-ignore lint/a11y/noAutofocus: the field opens because the operator asked to name something
                    autoFocus
                  />
                  <Button size="sm" type="submit" disabled={!draftName.trim()}>
                    Create
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setCreating(null)}>
                    Cancel
                  </Button>
                </CreateForm>
              ) : (
                <>
                  <span>Archive</span>
                  <IconButton aria-label="New file" onClick={() => setCreating("file")}>
                    <PlusIcon />
                  </IconButton>
                  <Button size="sm" variant="ghost" onClick={() => setCreating("folder")}>
                    New folder
                  </Button>
                </>
              )}
            </FilesHead>
            <FilterRegion filter={filter} fill>
              <ArchiveTree
                rows={rows}
                collapsed={collapsed}
                active={active}
                empty={
                  <>
                    {entries === null && <EmptyState layout="inline">Reading the Archive</EmptyState>}
                    {listed?.length === 0 && <EmptyState layout="inline">The Archive is empty</EmptyState>}
                    {listed && listed.length > 0 && rows.length === 0 && (
                      <EmptyState layout="inline">No file matches the filter</EmptyState>
                    )}
                  </>
                }
                onToggle={(folder) =>
                  setCollapsed((s) => {
                    const next = new Set(s);
                    if (next.has(folder)) next.delete(folder);
                    else next.add(folder);
                    return next;
                  })
                }
                onPick={(entry) => {
                  setFilesOpen(false);
                  void openFile(entry.path);
                }}
                unpickable={(entry) => (isEditable(entry.path) ? null : NOT_EDITABLE)}
                inRow={(entry) =>
                  (entry.isDir ? [] : othersIn(entry.path)).map((p) => (
                    <Here key={p.clientId} $colour={colourFor(p.name)} title={`${p.name} has this file open`}>
                      {p.name}
                    </Here>
                  ))
                }
                beside={(entry) =>
                  !entry.isDir && vessel.cpus.length > 0 && <CpuColumn entry={entry} vessel={vessel} />
                }
              />
            </FilterRegion>
          </Files>
        )}
        {(open.length > 0 || !narrow) && (
          <Work>
            {open.length === 0 ? (
              <EmptyState layout="fill">Open a file from the Archive</EmptyState>
            ) : (
              <TabRow $left={filesAsOverlay} $right={SaveIcon && DeleteIcon ? ICON_ACTIONS_PX : TEXT_ACTIONS_PX}>
                <Tabs tabs={tabs} activeId={active ?? undefined} onChange={setActive} />
                {filesAsOverlay && (
                  <FilesToggle>
                    <Button size="sm" variant="ghost" pressed={filesOpen} onClick={() => setFilesOpen((o) => !o)}>
                      Files
                    </Button>
                  </FilesToggle>
                )}
                {active && (
                  <FileActions>
                    <IconButton
                      aria-label="Run on a CPU"
                      disabled={vessel.cpus.length === 0}
                      disabledReason="Scripts run only on a craft in flight"
                      onClick={(e) => setRunAnchor(runAnchor ? null : e.currentTarget)}
                    >
                      <PlayIcon />
                    </IconButton>
                    {SaveIcon && DeleteIcon ? (
                      <>
                        <IconButton
                          aria-label="Save"
                          onClick={() => void save()}
                          disabled={!ready?.unsaved}
                          disabledReason="Nothing unsaved"
                        >
                          <SaveIcon />
                        </IconButton>
                        <IconButton aria-label="Close file" onClick={() => closeFile(active)}>
                          <CloseIcon />
                        </IconButton>
                        <IconButton aria-label="Delete file" onClick={() => setConfirmDelete(true)}>
                          <DeleteIcon />
                        </IconButton>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="primary" onClick={() => void save()} disabled={!ready?.unsaved}>
                          Save
                        </Button>
                        <IconButton aria-label="Close file" onClick={() => closeFile(active)}>
                          <CloseIcon />
                        </IconButton>
                        <Button size="sm" variant="ghost" tone="nogo" onClick={() => setConfirmDelete(true)}>
                          Delete
                        </Button>
                      </>
                    )}
                  </FileActions>
                )}
              </TabRow>
            )}
            {runAnchor && active && (
              <RunMenu
                vessel={vessel}
                fileName={baseName(active)}
                anchor={runAnchor}
                onClose={() => setRunAnchor(null)}
                onRun={(tag) => void runOn(tag)}
              />
            )}
            <Messages aria-live="polite">
              {vessel.runs.slice(0, 1).map((r) => (
                <RunBox
                  key={r.id}
                  run={r}
                  now={vessel.now}
                  onOpenFrame={(f, run) => void openFrame(f, run)}
                  onShowAsRun={(f, run) => void toggleAsRun(f, run)}
                  showingAsRun={asRun !== null}
                  onDismiss={() => {
                    vessel.dismissRun(r.id);
                    setAsRun(null);
                  }}
                />
              ))}
              {notice && (
                <Notice tone={notice.tone}>
                  <MessageRow>
                    <span>{notice.text}</span>
                    <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>
                      Dismiss
                    </Button>
                  </MessageRow>
                </Notice>
              )}
              {confirmDelete && active && (
                <Notice tone="warn">
                  <MessageRow>
                    <span>Delete {active}? Its saved versions are kept.</span>
                    <Button size="sm" tone="nogo" onClick={() => void remove()}>
                      Delete
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                      Keep it
                    </Button>
                  </MessageRow>
                </Notice>
              )}
              {ready && marks.length > 0 && !outsideSeen.has(`${active}:${ready.rev}`) && (
                <Notice tone={clash ? "warn" : "info"}>
                  <MessageRow>
                    <span>
                      {clash
                        ? "This file was changed here and outside Gonogo at the same lines. Both versions are kept, Gonogo's first: check the marked lines."
                        : "This file was changed outside Gonogo. The lines it brought in are marked."}
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => setOutsideSeen((s) => new Set(s).add(`${active}:${ready.rev}`))}>
                      Dismiss
                    </Button>
                  </MessageRow>
                </Notice>
              )}
            </Messages>
          </Work>
        )}
      </Shell>
    </EditorPanel>
  );
}

/* The widget's panel: its title row and delay rail, the editor filling the body below. */
function EditorPanel({ children }: { children: ReactNode }) {
  return <Panel panelTitle="kOS SCRIPT EDITOR" sections={<Section fill>{children}</Section>} />;
}

/** The tree's rows, or with the filter narrowing, the files it matches and the folders above them, every folder open. */
function filteredRows(entries: readonly KosArchiveEntry[], collapsed: ReadonlySet<string>, filter: kit.RowFilter) {
  if (!filter.active) return treeRows(entries, collapsed);
  const matching = (e: KosArchiveEntry) => !e.isDir && filter.matches(e.path);
  return treeRows(entries, new Set()).filter(({ entry }) =>
    entry.isDir ? entries.some((f) => f.path.startsWith(`${entry.path}/`) && matching(f)) : matching(entry),
  );
}

/** The last part of an Archive path: "staging.ks" for "lib/staging.ks". */
function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

registerComponent({
  id: "kos-script-editor",
  name: "Script Editor",
  description: "Edit kOS scripts in the Archive together: everyone can edit each file at the same time. Scripts can be simulated in Planning mode.",
  tags: ["kos", "control"],
  defaultSize: { w: 18, h: 16 },
  minSize: { w: 10, h: 10 },
  expandable: true,
  component: ScriptEditorComponent,
  actions: scriptEditorActions,
  owner: KOS,
});

export { ScriptEditorComponent };

const Shell = styled.div<{ $narrow: boolean }>`
  position: relative;
  display: grid;
  grid-template-columns: ${(p) => (p.$narrow ? "1fr" : "minmax(150px, 26%) 1fr")};
  height: 100%;
  min-height: 0;
  gap: var(--gap-related, 8px);
`;

const Files = styled.nav<{ $overlay: boolean }>`
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  padding-right: var(--gap-related, 8px);
  border-right: 1px solid var(--color-border-subtle);
  ${(p) =>
    p.$overlay
      ? `position: absolute; z-index: 2; top: 36px; bottom: 0; left: 0; width: min(260px, 85%);
         background: var(--color-surface-panel, #12161e); padding: 6px; border: 1px solid var(--color-border-strong);
         border-radius: 6px; box-shadow: 0 6px 18px rgba(0, 0, 0, .45);`
      : ""}
`;

const FilesHead = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
  height: 30px;
  flex: none;
  margin-bottom: 4px;
  white-space: nowrap;
  & > span {
    flex: 1;
  }
`;

const CreateForm = styled.form`
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 1;
  min-width: 0;
  input {
    flex: 1;
    min-width: 0;
    font: inherit;
    font-family: var(--font-family-mono);
    background: var(--color-surface-sunken, transparent);
    color: var(--color-text-primary);
    border: 1px solid var(--color-border-strong);
    border-radius: 4px;
    padding: 2px 6px;
  }
  input:focus-visible {
    outline: 2px solid #00ff88;
    outline-offset: 2px;
  }
`;

const Here = styled.span<{ $colour: string }>`
  font-family: var(--font-family-sans, sans-serif);
  font-size: 11px;
  line-height: 1.4;
  padding: 0 5px;
  border-radius: 8px;
  color: #0b0e14;
  background: ${(p) => p.$colour};
  white-space: nowrap;
`;

const Work = styled.section`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  min-width: 0;
`;

/* Messages float over the foot of the editor, so a message appearing or going moves nothing. */
const Messages = styled.div`
  position: absolute;
  z-index: 3;
  left: 8px;
  right: 8px;
  bottom: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  pointer-events: none;
  & > * {
    pointer-events: auto;
    box-shadow: 0 6px 18px rgba(0, 0, 0, .45);
    background: var(--color-surface-panel, #12161e);
  }
`;

const MessageRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  & > span {
    flex: 1;
    min-width: 0;
  }
  & > button {
    flex: none;
    width: auto;
  }
`;

const TabBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  height: 100%;
  min-height: 0;
`;

/** Room the file's controls take at the right of the tab strip, as icons and as text buttons. */
const ICON_ACTIONS_PX = 140;
const TEXT_ACTIONS_PX = 206;

/* The tab strip runs the tile's full width; the Files toggle and the file's controls sit over its ends, so the content below starts at the tile's edge. */
const TabRow = styled.div<{ $left: boolean; $right: number }>`
  position: relative;
  flex: 1;
  min-height: 0;
  & > :first-child {
    height: 100%;
  }
  & [role="tablist"] {
    padding-left: ${(p) => (p.$left ? "64px" : "0")};
    padding-right: ${(p) => p.$right}px;
    box-sizing: border-box;
  }
`;

const FilesToggle = styled.div`
  position: absolute;
  top: 2px;
  left: 2px;
`;

const FileActions = styled.div`
  position: absolute;
  top: 2px;
  right: 2px;
  display: flex;
  align-items: center;
  gap: 4px;
`;

/*
 * One line under the tabs, fixed in height. What changes when a control is
 * pressed is last on the line or in a fixed slot, so a press moves nothing
 * else on it.
 */
const StatusLine = styled.div`
  height: 20px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: var(--color-text-muted);
  white-space: nowrap;
  overflow: hidden;
  & > .path {
    font-family: var(--font-family-mono);
    color: var(--color-text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 0 1 auto;
    min-width: 2em;
  }
  & > .rev {
    flex: none;
    width: 6.5em;
    font-variant-numeric: tabular-nums;
  }
  & > .unsaved {
    color: var(--color-caution-text);
  }
  & > button {
    flex: none;
    font-size: 12px;
  }
`;

const EditorArea = styled.div`
  flex: 1;
  min-height: 0;
  border: 1px solid var(--color-border-subtle);
  border-radius: 4px;
  overflow: hidden;
`;
