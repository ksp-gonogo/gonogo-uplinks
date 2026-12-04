import { RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import type { KosDocPresence, KosOutsideMark } from "../dataSource/kosSharedDoc.js";

/** The colours other screens' cursors take, in the order screens are met. Each reads on the editor's dark background. */
export const CURSOR_COLOURS = ["#7cc4ff", "#ffb86b", "#b8e986", "#f78fb3", "#c3a6ff", "#6ee7d8"];

/** A colour for a screen, the same for its name on every screen and in every file. */
export function colourFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return CURSOR_COLOURS[Math.abs(h) % CURSOR_COLOURS.length]!;
}

class RemoteCaret extends WidgetType {
  constructor(
    readonly name: string,
    readonly colour: string,
  ) {
    super();
  }
  eq(other: RemoteCaret) {
    return other.name === this.name && other.colour === this.colour;
  }
  toDOM() {
    const caret = document.createElement("span");
    caret.className = "cm-remoteCaret";
    caret.style.borderLeftColor = this.colour;
    caret.setAttribute("aria-label", `${this.name}'s cursor`);
    const name = document.createElement("span");
    name.className = "cm-remoteCaret__name";
    name.style.background = this.colour;
    name.textContent = this.name;
    caret.appendChild(name);
    return caret;
  }
  ignoreEvent() {
    return true;
  }
}

/** Replaces the other screens' cursors drawn in the editor. */
export const setPresence = StateEffect.define<readonly KosDocPresence[]>();

/** Replaces the parts of the text marked as brought in by an edit made outside Gonogo. */
export const setOutsideMarks = StateEffect.define<readonly KosOutsideMark[]>();

const presenceField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setPresence)) continue;
      const length = tr.state.doc.length;
      const ranges: { from: number; to: number; deco: Decoration }[] = [];
      for (const p of effect.value) {
        const colour = colourFor(p.name);
        const head = Math.min(p.head, length);
        const anchor = Math.min(p.anchor, length);
        if (head !== anchor) {
          ranges.push({
            from: Math.min(head, anchor),
            to: Math.max(head, anchor),
            deco: Decoration.mark({ class: "cm-remoteSelection" }),
          });
        }
        ranges.push({ from: head, to: head, deco: Decoration.widget({ widget: new RemoteCaret(p.name, colour), side: 1 }) });
      }
      ranges.sort((a, b) => a.from - b.from || a.to - b.to);
      const builder = new RangeSetBuilder<Decoration>();
      for (const r of ranges) builder.add(r.from, r.to, r.deco);
      next = builder.finish();
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const outsideField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setOutsideMarks)) continue;
      const doc = tr.state.doc;
      const lines = new Map<number, boolean>();
      for (const m of effect.value) {
        const from = doc.lineAt(Math.min(m.from, doc.length)).number;
        const to = doc.lineAt(Math.min(Math.max(m.to, m.from), doc.length)).number;
        for (let n = from; n <= to; n++) lines.set(n, (lines.get(n) ?? false) || m.clash);
      }
      const builder = new RangeSetBuilder<Decoration>();
      for (const n of [...lines.keys()].sort((a, b) => a - b)) {
        const clash = lines.get(n)!;
        builder.add(
          doc.line(n).from,
          doc.line(n).from,
          Decoration.line({
            class: clash ? "cm-clashLine" : "cm-outsideLine",
            attributes: { title: clash ? CLASH_TITLE : OUTSIDE_TITLE },
          }),
        );
      }
      next = builder.finish();
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const OUTSIDE_TITLE = "Edited outside Gonogo";
export const CLASH_TITLE = "Edited here and outside Gonogo. Both versions are kept, Gonogo's first";

/** Marks the line a run stopped on, carried to where it is in the text now; null clears it. */
export const setStopLine = StateEffect.define<{ line: number; title: string } | null>();

const stopField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setStopLine)) continue;
      const v = effect.value;
      if (!v || v.line < 1 || v.line > tr.state.doc.lines) {
        next = Decoration.none;
        continue;
      }
      next = Decoration.set([
        Decoration.line({ class: "cm-stopLine", attributes: { title: v.title } }).range(tr.state.doc.line(v.line).from),
      ]);
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

interface TagPlacement {
  tag: HTMLElement;
  below: boolean;
  end: boolean;
}

/**
 * Keeps each screen's name tag whole inside the editor's scrolling area. The tag sits above its
 * cursor and starts at it, so it drops below the cursor on the first visible line and ends at the
 * cursor when it would pass the right edge.
 */
const keepTagsInView = ViewPlugin.fromClass(
  class {
    readonly onScroll = () => this.measure();
    constructor(readonly view: EditorView) {
      view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
      this.measure();
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.geometryChanged || u.transactions.some((t) => t.effects.some((e) => e.is(setPresence)))) {
        this.measure();
      }
    }
    destroy() {
      this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
    }
    measure() {
      this.view.requestMeasure<TagPlacement[]>({
        read: (view) => {
          const edge = view.scrollDOM.getBoundingClientRect();
          return Array.from(view.dom.querySelectorAll<HTMLElement>(".cm-remoteCaret__name")).map((tag) => {
            const caret = tag.parentElement?.getBoundingClientRect() ?? edge;
            return {
              tag,
              below: caret.top - tag.offsetHeight < edge.top,
              end: caret.left - 2 + tag.offsetWidth > edge.right,
            };
          });
        },
        write: (placements) => {
          for (const { tag, below, end } of placements) {
            tag.classList.toggle("cm-remoteCaret__name--below", below);
            tag.classList.toggle("cm-remoteCaret__name--end", end);
          }
        },
      });
    }
  },
);

/** The state fields that draw other screens' cursors, the outside-edit marks and a run's stop line, and what keeps the cursors' name tags in view. */
export const sharedDecorations = [presenceField, outsideField, stopField, keepTagsInView];
