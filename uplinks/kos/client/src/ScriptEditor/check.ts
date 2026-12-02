import { RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { relay } from "../Planning/relay.js";

/** One problem kOS's compiler found in a script: its 1-based line, its 1-based column when kOS names one, and kOS's message. */
export interface KosDiagnostic {
  line: number;
  column: number | null;
  message: string;
}

/** Puts a script's text through kOS's compiler in the game without running it, and answers what it found. */
export type CheckScript = (text: string, path: string) => Promise<readonly KosDiagnostic[]>;

/** Milliseconds after the last keystroke before the text is checked. */
export const CHECK_DELAY_MS = 600;

/** The largest text checked as it is typed, in characters; a longer one is not sent. */
export const CHECK_MAX_CHARS = 64 * 1024;

/** True for a file kOS compiles: a kerboscript `.ks` file. */
export function isScript(path: string): boolean {
  return /\.ks$/i.test(path);
}

function diagnosticsOf(answer: unknown): KosDiagnostic[] {
  const list = typeof answer === "object" && answer !== null ? Reflect.get(answer, "diagnostics") : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((d: unknown) => {
    if (typeof d !== "object" || d === null) return [];
    const line = Reflect.get(d, "line");
    const column = Reflect.get(d, "column");
    const message = Reflect.get(d, "message");
    if (typeof line !== "number" || typeof message !== "string") return [];
    return [{ line, column: typeof column === "number" ? column : null, message }];
  });
}

/** Checks a script over the kOS simulation's `check` request, which needs no craft and runs nothing. */
export const checkInGame: CheckScript = async (text, path) => diagnosticsOf(await relay({ op: "check", path, text }));

/**
 * Checks a text a set time after it last changed, with at most one check in
 * flight. A text that changes while a check is out is checked again once that
 * one answers, and the answer to a text that has since changed is dropped.
 * A check that fails, with no game connected or kOS refusing it, and a text
 * too long to send, report no problems, which clears any drawn before, and
 * report why the text was not checked.
 */
export class ScriptChecker {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight = false;
  private pending: string | undefined;
  private latest: string | undefined;
  private stopped = false;

  constructor(
    private readonly path: string,
    private readonly check: CheckScript,
    private readonly report: (text: string, found: readonly KosDiagnostic[], unchecked?: string) => void,
    private readonly delayMs = CHECK_DELAY_MS,
  ) {}

  /** The text has changed to `text`; it is checked once it has stood still for the delay. */
  changed(text: string): void {
    if (this.stopped) return;
    this.latest = text;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.due(text), this.delayMs);
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private due(text: string): void {
    if (this.inFlight) {
      this.pending = text;
      return;
    }
    void this.send(text);
  }

  private async send(text: string): Promise<void> {
    if (text.length > CHECK_MAX_CHARS) {
      this.report(text, [], "The script is too long to check as it is typed");
      return;
    }
    this.inFlight = true;
    let found: readonly KosDiagnostic[] = [];
    let unchecked: string | undefined;
    try {
      found = await this.check(text, this.path);
    } catch (e) {
      unchecked = e instanceof Error && e.message !== "" ? e.message : "kOS did not check it";
    }
    this.inFlight = false;
    if (this.stopped) return;
    if (text === this.latest) {
      if (unchecked === undefined) this.report(text, found);
      else this.report(text, found, unchecked);
    }
    const next = this.pending;
    this.pending = undefined;
    if (next !== undefined && next === this.latest) void this.send(next);
  }
}

/** Replaces the problems drawn in the editor; an empty list clears them. */
export const setDiagnostics = StateEffect.define<readonly KosDiagnostic[]>();

class DiagnosticNote extends WidgetType {
  constructor(readonly message: string) {
    super();
  }
  eq(other: DiagnosticNote) {
    return other.message === this.message;
  }
  toDOM() {
    const note = document.createElement("span");
    note.className = "cm-kosDiagnostic__note";
    note.textContent = this.message;
    return note;
  }
  ignoreEvent() {
    return true;
  }
}

/** The label a problem is announced and hovered with. */
export function diagnosticLabel(d: KosDiagnostic): string {
  return d.column === null ? `kOS: line ${d.line}: ${d.message}` : `kOS: line ${d.line}, column ${d.column}: ${d.message}`;
}

const diagnosticsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setDiagnostics)) continue;
      const doc = tr.state.doc;
      const builder = new RangeSetBuilder<Decoration>();
      const byLine = new Map<number, KosDiagnostic>();
      for (const d of effect.value) if (d.line >= 1 && d.line <= doc.lines && !byLine.has(d.line)) byLine.set(d.line, d);
      for (const d of [...byLine.values()].sort((a, b) => a.line - b.line)) {
        const line = doc.line(d.line);
        const from = d.column === null ? line.from : Math.min(line.from + d.column - 1, line.to);
        const label = diagnosticLabel(d);
        builder.add(line.from, line.from, Decoration.line({ class: "cm-kosDiagnosticLine", attributes: { title: label } }));
        if (from < line.to) builder.add(from, line.to, Decoration.mark({ class: "cm-kosDiagnostic", attributes: { title: label } }));
        builder.add(line.to, line.to, Decoration.widget({ widget: new DiagnosticNote(d.message), side: 1 }));
      }
      next = builder.finish();
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Draws the problems a check found: the line marked, the rest of it from the column underlined, and kOS's message after it. */
export const diagnosticDecorations = [diagnosticsField];

export const diagnosticTheme = EditorView.theme({
  ".cm-kosDiagnosticLine": { boxShadow: "inset 3px 0 var(--color-nogo-text, #ff6b6b)" },
  ".cm-kosDiagnostic": { textDecoration: "underline wavy var(--color-nogo-text, #ff6b6b)", textUnderlineOffset: "3px" },
  ".cm-kosDiagnostic__note": {
    marginLeft: "2ch",
    color: "var(--color-nogo-text, #ff6b6b)",
    fontFamily: "var(--font-family-sans, sans-serif)",
    fontSize: "0.85em",
  },
});
