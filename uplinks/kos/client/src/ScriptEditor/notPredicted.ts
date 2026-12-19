import { type EditorState, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, hoverTooltip } from "@codemirror/view";
import { KOS_COVERAGE } from "./kosCoverage.g.js";

/** One read in a script that a Planning run cannot predict: where it sits in the text, and its name as the run's stop names it. */
export interface NotPredictedRead {
  from: number;
  to: number;
  read: string;
}

interface Token {
  text: string;
  upper: string;
  from: number;
  to: number;
  word: boolean;
}

const globals: Readonly<Record<string, string | null>> = KOS_COVERAGE.globals;
const types: Readonly<Record<string, Readonly<Record<string, string | null>>>> = KOS_COVERAGE.types;
const notPredicted = new Set<string>(KOS_COVERAGE.notPredicted);
const settable = new Set<string>(KOS_COVERAGE.settable);
const gameOnlyFunctions = new Set<string>(KOS_COVERAGE.gameOnlyFunctions);
const listKinds = new Set<string>(KOS_COVERAGE.listKinds);

/* Words, and every other character but space, with strings and comments left out. */
function tokens(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === '"') {
      const end = text.indexOf('"', i + 1);
      i = end < 0 ? text.length : end + 1;
    } else if (c === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
    } else if (/[A-Za-z_]/.test(c)) {
      const from = i;
      while (i < text.length && /\w/.test(text[i]!)) i++;
      const word = text.slice(from, i);
      out.push({ text: word, upper: word.toUpperCase(), from, to: i, word: true });
    } else if (/\d/.test(c)) {
      while (i < text.length && /[\d.eE]/.test(text[i]!)) i++;
    } else {
      if (!/\s/.test(c)) out.push({ text: c, upper: c, from: i, to: i + 1, word: false });
      i++;
    }
  }
  return out;
}

/* True where a global stands as what a SET, LOCK, UNLOCK, ON or OFF changes, which reads nothing. */
function isSetHere(t: readonly Token[], i: number): boolean {
  const before = t[i - 1]?.upper;
  const after = t[i + 1]?.upper;
  if ((before === "SET" || before === "LOCK") && after === "TO") return true;
  if (before === "UNLOCK") return true;
  return after === "ON" || after === "OFF";
}

/**
 * The reads in a kerboscript text that the kOS simulation stops a Planning run
 * on: a global, a suffix, a function or a kind of LIST it does not carry. A
 * read is followed only from a global through the suffixes whose structure the
 * simulation knows, so a read through a script's own variable, a list or a
 * suffix called with arguments is never marked.
 */
export function notPredictedReads(text: string): NotPredictedRead[] {
  const t = tokens(text);
  const found: NotPredictedRead[] = [];
  for (let i = 0; i < t.length; i++) {
    const at = t[i]!;
    if (!at.word || t[i - 1]?.text === ":" || t[i - 1]?.text === "@") continue;
    const next = t[i + 1];
    if (at.upper === "LIST" && next?.word && t[i + 2]?.upper === "IN") {
      if (!listKinds.has(next.upper)) found.push({ from: at.from, to: next.to, read: `LIST ${next.upper}` });
      i += 2;
      continue;
    }
    if (next?.text === "(") {
      if (gameOnlyFunctions.has(at.upper)) found.push({ from: at.from, to: at.to, read: `${at.upper}()` });
      continue;
    }
    if (settable.has(at.upper) && isSetHere(t, i)) continue;
    if (notPredicted.has(at.upper)) {
      found.push({ from: at.from, to: at.to, read: at.upper });
      continue;
    }
    let type = globals[at.upper];
    const path = [at.upper];
    let j = i;
    while (type && t[j + 1]?.text === ":" && t[j + 2]?.word) {
      const suffix = t[j + 2]!;
      path.push(suffix.upper);
      const leads = types[type]?.[suffix.upper];
      if (leads === undefined) {
        found.push({ from: at.from, to: suffix.to, read: path.join(":") });
        break;
      }
      type = leads;
      j += 2;
    }
  }
  return found;
}

/** The words a read's hover says. */
export function notPredictedLabel(read: string): string {
  return `${read} is not in the prediction, so a Planning run of this script is predicted up to here`;
}

function marksOf(state: EditorState): DecorationSet {
  const reads = notPredictedReads(state.doc.toString());
  return Decoration.set(reads.map((r) => Decoration.mark({ class: "cm-notPredicted", read: r.read }).range(r.from, r.to)));
}

const notPredictedField = StateField.define<DecorationSet>({
  create: marksOf,
  update: (marks, tr) => (tr.docChanged ? marksOf(tr.state) : marks),
  provide: (f) => EditorView.decorations.from(f),
});

const notPredictedHover = hoverTooltip((view, pos) => {
  let hit: { from: number; to: number; read: string } | undefined;
  view.state.field(notPredictedField).between(pos, pos, (from, to, deco) => {
    hit = { from, to, read: String(deco.spec.read) };
  });
  if (!hit) return null;
  const { from, to, read } = hit;
  return {
    pos: from,
    end: to,
    above: true,
    create: () => {
      const dom = document.createElement("div");
      dom.className = "cm-notPredicted__hover";
      dom.textContent = notPredictedLabel(read);
      return { dom };
    },
  };
});

const notPredictedTheme = EditorView.theme({
  ".cm-notPredicted": {
    textDecoration: "underline dotted var(--color-text-muted, #8a96a8)",
    textDecorationThickness: "1px",
    textUnderlineOffset: "3px",
  },
  ".cm-tooltip.cm-tooltip-hover:has(.cm-notPredicted__hover)": {
    backgroundColor: "var(--color-surface-raised, #1c2430)",
    border: "1px solid var(--color-border-subtle, #2a3442)",
  },
  ".cm-notPredicted__hover": {
    padding: "4px 8px",
    maxWidth: "36ch",
    color: "var(--color-text-muted, #8a96a8)",
    fontFamily: "var(--font-family-sans, sans-serif)",
    fontSize: "0.85em",
  },
});

/** A muted underline on each read a Planning run of the script cannot predict, with a hover naming it. */
export const notPredictedMarks = [notPredictedField, notPredictedHover, notPredictedTheme];
