import {
  collab,
  getSyncedVersion,
  receiveUpdates,
  sendableUpdates,
  type Update,
} from "@codemirror/collab";
import { history, historyField, isolateHistory } from "@codemirror/commands";
import {
  ChangeSet,
  EditorState,
  type Extension,
  Text,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { TelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { createPerfBudget, safeRandomUuid } from "@ksp-gonogo/sitrep-sdk";
import type { KosDocEvent, KosDocPeer } from "../__generated__/contract.js";

export const KOS_DOC_TOPIC = "kos.doc";

/** The prefix of the topic each open editor holds; matches `KosChannels.DocHerePrefix` in the mod. */
export const KOS_DOC_HERE_PREFIX = "kos.doc.here.";

/** The faults a command gets when this screen has no link to the game: a station cut off from the main screen, or a main screen cut off from the game. */
const LINK_DOWN_CODES = new Set(["peerDisconnected", "noClient"]);

/** Milliseconds an open or a save waits for the mod's answer. */
const DEFAULT_TIMEOUT_MS = 10_000;

/** Milliseconds a cursor move waits before it is sent, so a held arrow key sends a few moves rather than one per character. */
const CURSOR_THROTTLE_MS = 100;

/** Milliseconds typing collects before it is pushed, so a burst of keys goes as one push. */
const PUSH_DELAY_MS = 30;

/** Milliseconds between the cursor an open editor sends even when it has not moved, so the mod knows the screen is still there. */
const HEARTBEAT_MS = 5000;

/** Refusals as behind in a row, with no change received between them, after which this copy takes the mod's text again. */
const BEHIND_LIMIT = 3;

/** Milliseconds the push before the last refusal allowed waits, so changes still on their way over a slow link to the game arrive first. */
const BEHIND_WAIT_MS = 500;

/** The `reason` of the notice {@link KosSharedDoc.onPushRefused} hears when typing held over a lost link could not be merged into the shared text. */
export const TYPING_NOT_MERGED = "typingNotMerged";

/** How many received changes are kept to place another screen's cursor that was sent against an older version. */
const KEPT_UPDATES = 500;

/**
 * Soft cap on pushes to a shared text. A push goes out after each burst of
 * typing and again after each refusal, so steady typing by two screens is
 * around 10 a second; 40 means pushes are looping.
 */
const KOS_DOC_PUSH_BUDGET = createPerfBudget({
  name: "kos.doc pushes/sec",
  threshold: 40,
  windowMs: 1000,
  unit: "pushes",
});

/** Another screen in the shared text, with its cursor placed in this screen's current text. */
export interface KosDocPresence {
  clientId: string;
  name: string;
  head: number;
  anchor: number;
}

/** A part of the text an edit made outside Gonogo brought in, placed in this screen's current text. */
export interface KosOutsideMark {
  from: number;
  to: number;
  /** True when the same lines were also typed in Gonogo, so both versions are there, Gonogo's first. */
  clash: boolean;
}

/** The revision a save made. */
export interface KosDocSaveResult {
  rev: number;
  hash: string;
  ut: number | null;
}

interface Waiter {
  resolve: (event: KosDocEvent) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * One screen's copy of an Archive file's shared text: the live text every
 * screen editing that file types into, kept in step through the `kos.doc.*`
 * commands with `@codemirror/collab`. The mod holds the order of changes;
 * this copy applies what other screens typed, rebases its own unconfirmed
 * typing over it, and pushes.
 *
 * It holds an `EditorState` and works with no editor attached, so the same
 * class serves a test and a real `EditorView`: the view sends its
 * transactions to {@link dispatch} and redraws from {@link onTransaction}.
 */
export class KosSharedDoc {
  readonly clientId = safeRandomUuid();
  private stateValue: EditorState | null = null;
  private readonly listeners = new Set<(tr: Transaction) => void>();
  private readonly presenceListeners = new Set<() => void>();
  private readonly waiters = new Map<string, Waiter>();
  private readonly received: { version: number; changes: ChangeSet }[] = [];
  private peerList: KosDocPeer[] = [];
  private marks: KosOutsideMark[] = [];
  private editedByList: string[] = [];
  private savedVersionValue = 0;
  private revValue: number | null = null;
  private pushing = false;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private cursorTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly unsubscribe: () => void;
  private readonly letGo: () => void;
  private readonly linkLostListeners = new Set<() => void>();
  private closed = false;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private rejoining = false;
  /** This copy's first unsent change is text put back after the mod started again, which another screen may be putting back too. */
  private restoring = false;
  /** What the copy this one replaces held, until this one has the text. */
  private carried: Held | null = null;
  /** Pushes refused as behind in a row, and the version this copy was at for them. */
  private behindCount = 0;
  private behindAt = -1;
  private readonly resetListeners = new Set<() => void>();
  private readonly renamedListeners = new Set<(from: string, to: string) => void>();
  private pathValue: string;
  private readonly pushRefusedListeners = new Set<(error: unknown) => void>();
  /** Why the mod refused this screen's typing outright; cleared when it types again. */
  private refusal: unknown = null;
  private readonly onPageHide = () => this.close();

  constructor(
    private readonly client: TelemetryClient,
    path: string,
    private name: string,
    private readonly extensions: Extension = [],
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {
    this.pathValue = path;
    this.unsubscribe = client.subscribe(KOS_DOC_TOPIC, (payload) => this.onEvent(payload));
    /*
     * Held for as long as this editor is open. The mod takes the screen out of the text the moment nobody holds it, which
     * happens when this tab closes or its link to the game drops, with no message that has to get out as the page goes.
     */
    this.letGo = client.subscribe(KOS_DOC_HERE_PREFIX + this.clientId, () => {});
    /*
     * A browser tab closing says so, so the other screens drop this one at once rather than after the mod's timeout.
     * Capture runs it ahead of a station's own pagehide teardown of its link to the main screen, which is set up before
     * any editor opens and would otherwise drop the close unsent.
     */
    globalThis.addEventListener?.("pagehide", this.onPageHide, { capture: true });
  }

  /** The Archive path of the file, which follows the file when it is renamed while open. */
  get path(): string {
    return this.pathValue;
  }

  /** Hears the file renamed while this text is open, after {@link path} has moved to the new name. */
  onRenamed(listener: (from: string, to: string) => void): () => void {
    this.renamedListeners.add(listener);
    return () => this.renamedListeners.delete(listener);
  }

  /** The current text, with this screen's unconfirmed typing in it. Throws before {@link open} has resolved. */
  get state(): EditorState {
    if (!this.stateValue) throw new Error(`${this.path} is not open yet`);
    return this.stateValue;
  }

  /** Whether {@link close} has been called, which also rejects an {@link open} still waiting. */
  get isClosed(): boolean {
    return this.closed;
  }

  /** Whether {@link open} has resolved, so {@link state} holds the text. */
  get isOpen(): boolean {
    return this.stateValue !== null;
  }

  /** The names of the screens that have typed since the last save, in the order they first did. */
  get editedBy(): readonly string[] {
    return this.editedByList;
  }

  /** The Archive revision the text was opened from or last saved as; null for a file never saved. */
  get rev(): number | null {
    return this.revValue;
  }

  /** Whether the text holds anything not yet saved to the Archive, from any screen. */
  get unsaved(): boolean {
    return (
      this.stateValue !== null &&
      (getSyncedVersion(this.stateValue) !== this.savedVersionValue ||
        sendableUpdates(this.stateValue).length > 0)
    );
  }

  /** Whether this screen has typing the mod has not confirmed yet. */
  unsavedLocal(): boolean {
    return this.stateValue !== null && sendableUpdates(this.stateValue).length > 0;
  }

  /**
   * Joins the shared text and resolves once this copy holds it. Given the copy
   * this one replaces, such as one bound to a link to the game that has since
   * been replaced, its typing not yet sent is put back on top when the text did
   * not change. When the mod has started again since, the whole text nobody had
   * saved is put back, unless the file has changed: undo then brings it back.
   */
  async open(carry?: KosSharedDoc): Promise<void> {
    this.carried = carry?.held() ?? null;
    const requestId = safeRandomUuid();
    const snapshot = this.wait(requestId);
    this.client
      .dispatch("kos.doc.open", { requestId, path: this.path, clientId: this.clientId, name: this.name })
      .result.catch((error: unknown) => this.fail(requestId, error));
    const event = await snapshot;
    this.takeSnapshot(event);
    if (this.carried) this.settle(this.carried, event);
    this.carried = null;
    this.emitPresence();
    this.heartbeat = setInterval(() => {
      this.sendCursorNow();
      // Typing held while the link to the game was down goes out once it is back.
      if (this.refusal === null) this.schedulePush();
    }, HEARTBEAT_MS);
  }

  /** Hears the shared text replaced whole, after this screen rejoined it: an editor drawn over {@link state} must take the new state. */
  onReset(listener: () => void): () => void {
    this.resetListeners.add(listener);
    return () => this.resetListeners.delete(listener);
  }

  private takeSnapshot(event: KosDocEvent): void {
    this.stateValue = this.stateOf(event.text ?? "", event.version ?? 0);
    this.restoring = false;
    this.received.length = 0;
    this.savedVersionValue = event.savedVersion ?? 0;
    this.revValue = event.rev ?? null;
    this.editedByList = event.editedBy ?? [];
    this.peerList = event.peers ?? [];
  }

  /** A fresh state on the mod's text at `version`. Undo gives `typing` when there is some, without it being in the text or sent. */
  private stateOf(text: string, version: number, typing?: string): EditorState {
    const extensions = [collab({ startVersion: version, clientID: this.clientId }), this.extensions];
    if (typing === undefined) return EditorState.create({ doc: text, extensions });
    let past = EditorState.create({ doc: text, extensions: history() });
    for (const to of [typing, text]) {
      past = past.update({ changes: difference(past.doc.toString(), to), annotations: isolateHistory.of("full") }).state;
    }
    return EditorState.fromJSON(past.toJSON({ history: historyField }), { extensions }, { history: historyField });
  }

  /** What this copy holds that the mod may not, or what it was given to carry when it has no text of its own yet. */
  private held(): Held | null {
    if (!this.stateValue) return this.carried;
    const { pending, syncedText } = unsent(this.stateValue);
    const full = this.stateValue.doc.toString();
    const rev = this.revValue;
    if (this.restoring && pending[0]) {
      const restored = pending[0].changes.apply(textOf(syncedText)).toString();
      return { pending: pending.slice(1), syncedText: restored, full, rev, unsaved: true, version: Number.POSITIVE_INFINITY };
    }
    const version = getSyncedVersion(this.stateValue);
    return { pending, syncedText, full, rev, unsaved: version !== this.savedVersionValue, version };
  }

  /**
   * Puts what this screen held back over a snapshot. The mod keeps a text with
   * unsaved typing for as long as it runs, so a snapshot older than the text
   * this screen held comes from a mod that started again and lost it.
   */
  private settle(held: Held, event: KosDocEvent): void {
    const text = event.text ?? "";
    const version = event.version ?? 0;
    if (!held.unsaved || version >= held.version || text === held.syncedText) {
      this.putBack(held, event);
      return;
    }
    // The same revision is the same file. A file with no revision is one that is not there.
    const sameFile = held.rev === this.revValue && (held.rev !== null || text === "");
    if (version === 0 && sameFile) {
      this.stateValue = this.state.update({
        changes: difference(text, held.syncedText),
        annotations: Transaction.addToHistory.of(false),
      }).state;
      for (const u of held.pending) this.stateValue = this.state.update({ changes: u.changes }).state;
      this.restoring = true;
      this.schedulePush();
      return;
    }
    this.settleOver(held, text, version);
  }

  /** Keeps `text`, in which another screen or an edit to the file came first, and as much of what this screen held as can be placed in it. */
  private settleOver(held: Held, text: string, version: number): void {
    if (text === held.full) return;
    const added = difference(held.syncedText, text);
    if (added.from === added.to) {
      // Everything held is there with more typed into it, so only this screen's own unsent typing is missing.
      if (held.pending.length === 0) return;
      const over = ChangeSet.of(added, held.syncedText.length);
      this.stateValue = this.state.update({ changes: composed(held.pending).map(over) }).state;
      this.schedulePush();
      return;
    }
    this.stateValue = this.stateOf(text, version, held.full);
    this.notMerged();
  }

  /**
   * Takes another screen's changes that reached the mod before the text this
   * screen is putting back. Rebased over them the text would be there twice, so
   * this screen's own is given up once theirs has made the same text.
   */
  private overtaken(held: Held, updates: readonly Update[], event: KosDocEvent): void {
    let doc = textOf(unsent(this.state).syncedText);
    let version = getSyncedVersion(this.state);
    const rest = [...updates];
    while (rest.length > 0 && doc.toString() !== held.syncedText) {
      doc = rest.shift()!.changes.apply(doc);
      version++;
    }
    this.restoring = false;
    this.received.length = 0;
    this.editedByList = event.editedBy ?? this.editedByList;
    this.savedVersionValue = event.savedVersion ?? this.savedVersionValue;
    const text = doc.toString();
    this.stateValue = this.stateOf(text, version);
    if (text === held.syncedText) {
      for (const u of held.pending) this.stateValue = this.state.update({ changes: u.changes }).state;
      if (rest.length > 0) this.stateValue = receiveUpdates(this.state, rest).state;
    } else this.settleOver(held, text, version);
    for (const listener of this.resetListeners) listener();
    this.emitPresence();
    this.schedulePush();
  }

  /**
   * Takes the mod's text again when this copy is out of step with it: the mod
   * answered that the text is not open, it keeps refusing this copy's typing
   * as behind, or a change from it was missed. Typing not yet sent is put back
   * on top when the text it was made on is the mod's text.
   */
  private async rejoin(): Promise<void> {
    if (this.rejoining || this.closed || !this.stateValue) return;
    this.rejoining = true;
    this.behindCount = 0;
    try {
      const requestId = safeRandomUuid();
      const snapshot = this.wait(requestId);
      this.client
        .dispatch("kos.doc.open", { requestId, path: this.path, clientId: this.clientId, name: this.name })
        .result.catch((error: unknown) => this.fail(requestId, error));
      const event = await snapshot;
      /*
       * Read once the snapshot is in rather than when the rejoin started: the stream is ordered, so every change sent
       * before the snapshot has been received and rebased by now, and the typing is compared against that text.
       */
      const held = this.held();
      this.takeSnapshot(event);
      if (held) this.settle(held, event);
      /*
       * The editor takes the new state before anything else hears of it. A presence redraw sent first is a transaction
       * on the new state that the editor, still on the old one, refuses with a throw, and an editor left on the old
       * state puts the old text back with its next keystroke, so every push after it is refused as behind.
       */
      for (const listener of this.resetListeners) listener();
      this.emitPresence();
      this.schedulePush();
    } catch {
      // The next heartbeat tries again.
    } finally {
      this.rejoining = false;
    }
  }

  /**
   * Puts typing not yet sent back on top of a fresh snapshot, when the
   * snapshot is the text that typing was made on. Typing the snapshot already
   * holds, a push the mod applied whose answer was lost, is left out; any
   * other typing is dropped and the push-refused listeners hear why.
   */
  private putBack(held: Unsent, event: KosDocEvent): void {
    if (held.pending.length === 0) return;
    const changes = composed(held.pending);
    const text = event.text ?? "";
    if (text === held.syncedText) {
      this.stateValue = this.state.update({ changes }).state;
      this.schedulePush();
      return;
    }
    if (changes.apply(textOf(held.syncedText)).toString() === text) return;
    this.notMerged();
  }

  private notMerged(): void {
    const notice = Object.assign(new Error(`${this.path}: typing held over a lost link could not be merged`), {
      reason: TYPING_NOT_MERGED,
    });
    for (const listener of this.pushRefusedListeners) listener(notice);
  }

  /**
   * Applies a change made on this screen and sends it to the others. A
   * transaction made on a state this copy has since replaced is not applied,
   * since it would put that older text back; the reset listeners hear it so an
   * editor drawn over the old state takes the current one.
   */
  dispatch(spec: TransactionSpec | Transaction): void {
    if ("startState" in spec && spec.startState !== this.state) {
      for (const listener of this.resetListeners) listener();
      return;
    }
    const tr = "startState" in spec ? spec : this.state.update(spec);
    this.apply(tr);
    if (tr.docChanged) {
      this.refusal = null;
      this.schedulePush();
    }
    if (tr.selection || tr.docChanged) this.sendCursor();
  }

  /** Hears every transaction applied to this copy, typed here or received. */
  onTransaction(listener: (tr: Transaction) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Hears every change to who is in the text, where their cursors are, or who has edited it. */
  onPresence(listener: () => void): () => void {
    this.presenceListeners.add(listener);
    return () => this.presenceListeners.delete(listener);
  }

  /** The parts of the text the last edits made outside Gonogo brought in, until a save. */
  outsideMarks(): readonly KosOutsideMark[] {
    return this.marks;
  }

  /** The other screens in the text, each cursor placed in this screen's current text. */
  presence(): KosDocPresence[] {
    if (!this.stateValue) return [];
    const synced = getSyncedVersion(this.stateValue);
    const pending = sendableUpdates(this.stateValue);
    return this.peerList
      .filter((p) => p.clientId !== this.clientId)
      .map((p) => {
        let head = p.head;
        let anchor = p.anchor;
        for (const u of this.received) {
          if (u.version < p.version || u.version >= synced) continue;
          head = u.changes.mapPos(head, 1);
          anchor = u.changes.mapPos(anchor, 1);
        }
        for (const u of pending) {
          head = u.changes.mapPos(head, 1);
          anchor = u.changes.mapPos(anchor, 1);
        }
        const length = this.state.doc.length;
        return { clientId: p.clientId, name: p.name, head: Math.min(head, length), anchor: Math.min(anchor, length) };
      });
  }

  /**
   * Saves the shared text to the Archive once this screen's typing has
   * reached the mod, so the save holds it, and resolves with the revision.
   */
  async save(): Promise<KosDocSaveResult> {
    await this.flushed();
    const requestId = safeRandomUuid();
    const saved = this.wait(requestId);
    this.client
      .dispatch("kos.doc.save", { requestId, path: this.path, by: this.name })
      .result.catch((error: unknown) => this.fail(requestId, error));
    const event = await saved;
    return { rev: event.rev ?? 0, hash: event.hash ?? "", ut: secondsOf(event.ut) };
  }

  /** Leaves the shared text. Unsaved typing stays in it for the other screens and the next save. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe();
    if (this.cursorTimer) clearTimeout(this.cursorTimer);
    if (this.pushTimer) clearTimeout(this.pushTimer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    globalThis.removeEventListener?.("pagehide", this.onPageHide, { capture: true });
    for (const [id, w] of this.waiters) {
      clearTimeout(w.timer);
      w.reject(new Error(`${this.path} was closed`));
      this.waiters.delete(id);
    }
    void this.client
      .dispatch("kos.doc.close", { path: this.path, clientId: this.clientId })
      .result.catch(() => {});
    this.letGo();
  }

  /**
   * Hears the mod refuse this screen's typing for a reason trying again will
   * not change, such as the text growing past the size a file may be. The
   * typing stays in this copy, unsent, until the next change made here.
   */
  onPushRefused(listener: (error: unknown) => void): () => void {
    this.pushRefusedListeners.add(listener);
    return () => this.pushRefusedListeners.delete(listener);
  }

  /** Hears that this screen has lost its link to the game, so it no longer knows who else is in the text. */
  onLinkLost(listener: () => void): () => void {
    this.linkLostListeners.add(listener);
    return () => this.linkLostListeners.delete(listener);
  }

  private apply(tr: Transaction): void {
    this.stateValue = tr.state;
    if (tr.docChanged && this.marks.length > 0) {
      this.marks = this.marks
        .map((m) => ({ ...m, from: tr.changes.mapPos(m.from, 1), to: tr.changes.mapPos(m.to, -1) }))
        .filter((m) => m.to >= m.from);
    }
    for (const listener of this.listeners) listener(tr);
  }

  private schedulePush(delayMs = PUSH_DELAY_MS): void {
    if (this.pushTimer || this.closed) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      this.push();
    }, delayMs);
  }

  private push(): void {
    if (this.pushing || this.rejoining || this.closed || !this.stateValue) return;
    const updates = sendableUpdates(this.stateValue);
    if (updates.length === 0) return;
    this.pushing = true;
    KOS_DOC_PUSH_BUDGET.record();
    this.client
      .dispatch("kos.doc.push", {
        path: this.path,
        clientId: this.clientId,
        name: this.name,
        version: getSyncedVersion(this.stateValue),
        changes: updates.map((u) => JSON.stringify(u.changes.toJSON())),
      })
      .result.then(
        () => {
          this.pushing = false;
          this.behindCount = 0;
        },
        (error: unknown) => {
          this.pushing = false;
          const reason = reasonOf(error);
          if (reason === "kos.docNotOpen") {
            void this.rejoin();
            return;
          }
          if (reason === "kos.docBehind") {
            /*
             * The changes it missed may already have arrived while this push was out, so push again from the rebased
             * text rather than waiting for an arrival that has been and gone. Refused again and again with nothing
             * received between, this copy missed changes for good (lost with a dropped link, or the mod started the
             * text again from version 0), so it takes the mod's text instead.
             */
            const at = this.stateValue ? getSyncedVersion(this.stateValue) : -1;
            this.behindCount = at === this.behindAt ? this.behindCount + 1 : 1;
            this.behindAt = at;
            if (this.behindCount >= BEHIND_LIMIT) void this.rejoin();
            else this.schedulePush(this.behindCount === BEHIND_LIMIT - 1 ? BEHIND_WAIT_MS : PUSH_DELAY_MS);
            return;
          }
          if (LINK_DOWN_CODES.has(codeOf(error) ?? "")) {
            this.linkLost();
            return;
          }
          this.refusal = error;
          for (const listener of this.pushRefusedListeners) listener(error);
        },
      );
  }

  /** Changes the name the other screens see on this screen's cursor, and sends it at once. */
  rename(name: string): void {
    if (name === this.name) return;
    this.name = name;
    this.sendCursorNow();
  }

  private sendCursor(): void {
    if (this.cursorTimer || this.closed) return;
    this.cursorTimer = setTimeout(() => {
      this.cursorTimer = null;
      this.sendCursorNow();
    }, CURSOR_THROTTLE_MS);
  }

  /**
   * Sends where this screen's cursor is. Its position is in this screen's
   * text, which holds typing the mod has not confirmed yet, so the version
   * sent is the one that typing will make once it is: a screen that has not
   * had it yet then does not move the cursor through it a second time.
   */
  private sendCursorNow(): void {
    if (this.closed || !this.stateValue) return;
    const { head, anchor } = this.stateValue.selection.main;
    const version = getSyncedVersion(this.stateValue) + sendableUpdates(this.stateValue).length;
    void this.client
      .dispatch("kos.doc.cursor", { path: this.path, clientId: this.clientId, name: this.name, version, head, anchor })
      .result.catch((error: unknown) => {
        if (reasonOf(error) === "kos.docNotOpen") void this.rejoin();
        if (LINK_DOWN_CODES.has(codeOf(error) ?? "")) this.linkLost();
      });
  }

  /** Resolves once nothing typed here is waiting to reach the mod. */
  private flushed(): Promise<void> {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => {
        if (!this.stateValue || sendableUpdates(this.stateValue).length === 0) return resolve();
        if (this.refusal !== null) {
          return reject(this.refusal instanceof Error ? this.refusal : Object.assign(new Error(`${this.path}: typing was refused`), this.refusal));
        }
        if (Date.now() - started > this.timeoutMs) {
          return reject(new Error(`${this.path}: typing did not reach the mod in time to be saved`));
        }
        this.schedulePush();
        setTimeout(check, 20);
      };
      check();
    });
  }

  private onEvent(payload: unknown): void {
    if (typeof payload !== "object" || payload === null) return;
    const event = payload as KosDocEvent;
    if (event.path !== this.path) return;
    if (event.kind === "renamed" && event.newPath) {
      const from = this.pathValue;
      this.pathValue = event.newPath;
      for (const listener of this.renamedListeners) listener(from, event.newPath);
      return;
    }
    if (event.requestId && this.waiters.has(event.requestId)) {
      const w = this.waiters.get(event.requestId)!;
      clearTimeout(w.timer);
      this.waiters.delete(event.requestId);
      w.resolve(event);
    }
    if (!this.stateValue) return;
    switch (event.kind) {
      case "updates":
        this.receive(event);
        break;
      case "presence":
        this.peerList = event.peers ?? [];
        this.emitPresence();
        break;
      case "saved":
        this.savedVersionValue = event.version ?? this.savedVersionValue;
        this.revValue = event.rev ?? this.revValue;
        this.editedByList = [];
        this.marks = [];
        this.emitPresence();
        break;
      case "outside":
        this.outside(event);
        break;
    }
  }

  private receive(event: KosDocEvent): void {
    const state = this.state;
    const synced = getSyncedVersion(state);
    const start = event.version ?? 0;
    const all = (event.changes ?? []).map((c) => ChangeSet.fromJSON(JSON.parse(c)));
    /*
     * A frame wholly before this copy's version was applied already. A frame after it means one was missed: delivery is
     * ordered only within one link to the game, so a frame sent while the link was down is gone and every later one
     * would be skipped. This copy takes the mod's text instead.
     */
    const skip = synced - start;
    if (skip < 0) {
      void this.rejoin();
      return;
    }
    if (skip >= all.length) return;
    const updates: Update[] = all.slice(skip).map((changes) => ({ changes, clientID: event.clientId ?? "" }));
    if (this.restoring) {
      const held = event.clientId === this.clientId ? null : this.held();
      if (held) {
        this.overtaken(held, updates, event);
        return;
      }
      this.restoring = false;
    }
    updates.forEach((u, i) => {
      this.received.push({ version: synced + i, changes: u.changes });
    });
    if (this.received.length > KEPT_UPDATES) this.received.splice(0, this.received.length - KEPT_UPDATES);
    this.editedByList = event.editedBy ?? this.editedByList;
    this.savedVersionValue = event.savedVersion ?? this.savedVersionValue;
    const hadPending = sendableUpdates(state).length > 0;
    this.apply(receiveUpdates(state, updates));
    this.emitPresence();
    if (sendableUpdates(this.state).length > 0) this.schedulePush();
    // This screen's typing is confirmed: send the cursor again at its settled version.
    else if (hadPending) this.sendCursor();
  }

  /**
   * Keeps the marks for an outside edit the mod has merged in. Its regions are
   * in the text at the event's version, so they are carried over this screen's
   * own typing that has not reached the mod yet.
   */
  private outside(event: KosDocEvent): void {
    if (event.version !== getSyncedVersion(this.state)) return;
    this.savedVersionValue = event.savedVersion ?? this.savedVersionValue;
    this.revValue = event.rev ?? this.revValue;
    let marks = (event.regions ?? []).map((r) => ({ from: r.from, to: r.to, clash: r.clash }));
    for (const u of sendableUpdates(this.state)) {
      marks = marks.map((m) => ({ ...m, from: u.changes.mapPos(m.from, 1), to: u.changes.mapPos(m.to, -1) }));
    }
    this.marks = [...this.marks, ...marks.filter((m) => m.to >= m.from)];
    this.emitPresence();
  }

  private linkLost(): void {
    if (this.peerList.length > 0) {
      this.peerList = [];
      this.emitPresence();
    }
    for (const listener of this.linkLostListeners) listener();
  }

  private emitPresence(): void {
    for (const listener of this.presenceListeners) listener();
  }

  private wait(requestId: string): Promise<KosDocEvent> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(requestId);
        reject(new Error(`${this.path}: no answer from the mod within ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      this.waiters.set(requestId, { resolve, reject, timer });
    });
  }

  private fail(requestId: string, error: unknown): void {
    const w = this.waiters.get(requestId);
    if (!w) return;
    clearTimeout(w.timer);
    this.waiters.delete(requestId);
    w.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

interface Unsent {
  pending: readonly Update[];
  /** The text the unsent typing was made on. */
  syncedText: string;
}

/** What a screen's copy held before it took the mod's text again. */
interface Held extends Unsent {
  /** The whole text on this screen, unsent typing included. */
  full: string;
  /** The Archive revision the text was opened from or last saved as. */
  rev: number | null;
  /** Whether the text the mod had confirmed held anything not saved. */
  unsaved: boolean;
  /** The version the mod had confirmed; infinite while the text is being put back, when any snapshot is of another run. */
  version: number;
}

function textOf(text: string): Text {
  return Text.of(text.split("\n"));
}

function composed(updates: readonly Update[]): ChangeSet {
  return updates.slice(1).reduce((all, u) => all.compose(u.changes), updates[0]!.changes);
}

/** The one replacement that turns `from` into `to`, never cutting a surrogate pair in two. */
function difference(from: string, to: string): { from: number; to: number; insert: Text } {
  const shorter = Math.min(from.length, to.length);
  let start = 0;
  while (start < shorter && from[start] === to[start]) start++;
  if (/[\uD800-\uDBFF]/.test(from[start - 1] ?? "")) start--;
  let end = 0;
  while (end < shorter - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end++;
  if (/[\uDC00-\uDFFF]/.test(from[from.length - end] ?? "")) end--;
  return { from: start, to: from.length - end, insert: textOf(to.slice(start, to.length - end)) };
}

function unsent(state: EditorState): Unsent {
  const pending = sendableUpdates(state);
  const syncedText = pending.reduceRight((text, u) => u.changes.invert(text).apply(text), state.doc);
  return { pending, syncedText: syncedText.toString() };
}

/**
 * A game time read off a raw `kos.doc` payload. The contract types it as a
 * `Value`, which is what a hydrated reading holds; a raw subscription delivers
 * the plain number of seconds, so both are accepted.
 */
export function secondsOf(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "object" && value !== null && typeof Reflect.get(value, "magnitude") === "number") {
    return Reflect.get(value, "magnitude") as number;
  }
  return null;
}

/** The refusal code a rejected command carries, such as `kos.docBehind`, or undefined. */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Reflect.get(error, "code");
  return typeof code === "string" ? code : undefined;
}

function reasonOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const reason = Reflect.get(error, "reason");
  return typeof reason === "string" ? reason : undefined;
}
