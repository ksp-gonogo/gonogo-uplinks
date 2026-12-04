import { HighlightStyle, StreamLanguage } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

const KEYWORDS = new Set(
  (
    "set to if else until for from step do when then wait stage print function return declare local global " +
    "parameter run runpath runoncepath once toggle on off true false not and or break preserve in unlock " +
    "lock at clearscreen edit log switch copypath movepath deletepath createdir rename delete is defined all volume file with"
  ).split(" "),
);

const BUILTINS = new Set(
  (
    "ship altitude apoapsis periapsis eta throttle steering heading up prograde retrograde velocity verticalspeed " +
    "groundspeed airspeed surfacespeed status time mass body kerbin mun minmus vessel target chutes gear brakes sas " +
    "rcs lights radar alt availablethrust maxthrust round min max abs sqrt sin cos tan arctan arctan2 floor ceiling " +
    "mod v r list lexicon queue stack addons core archive"
  ).split(" "),
);

/** Kerboscript, kOS's language, for CodeMirror: keywords, built-in names, strings, numbers, comments, and the suffix after a colon. */
export const kerboscript = StreamLanguage.define<{ afterColon: boolean }>({
  name: "kerboscript",
  startState: () => ({ afterColon: false }),
  token(stream, state) {
    if (stream.eatSpace()) return null;
    if (stream.match("//")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.peek() === '"') {
      stream.next();
      while (!stream.eol() && stream.next() !== '"') {}
      return "string";
    }
    if (stream.match(/^[0-9][0-9_.eE]*/) || stream.match(/^\.[0-9]+/)) return "number";
    if (stream.match(/^[A-Za-z_@][A-Za-z0-9_@]*/)) {
      const word = stream.current().toLowerCase();
      const after = state.afterColon;
      state.afterColon = false;
      if (after) return "propertyName";
      if (KEYWORDS.has(word)) return "keyword";
      if (BUILTINS.has(word)) return "atom";
      return null;
    }
    const c = stream.next();
    state.afterColon = c === ":";
    return "operator";
  },
  languageData: { commentTokens: { line: "//" } },
});

export const kerboscriptHighlight = HighlightStyle.define([
  { tag: t.keyword, color: "var(--color-info-text)", fontWeight: "600" },
  { tag: t.atom, color: "var(--color-go-text)" },
  { tag: t.string, color: "var(--color-caution-text)" },
  { tag: t.number, color: "var(--color-warn-text)" },
  { tag: t.comment, color: "var(--color-text-dim)", fontStyle: "italic" },
  { tag: t.operator, color: "var(--color-text-muted)" },
  { tag: t.propertyName, color: "var(--color-tag-cyan-fg)" },
]);

export const editorTheme = EditorView.theme(
  {
    "&": { color: "var(--color-text-primary)", backgroundColor: "transparent", height: "100%" },
    ".cm-scroller": { fontFamily: "var(--font-family-mono)", lineHeight: "1.5" },
    ".cm-content": { caretColor: "var(--color-text-primary)", padding: "6px 0" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--color-text-primary)" },
    ".cm-gutters": {
      backgroundColor: "var(--color-surface-raised)",
      color: "var(--color-text-faint)",
      borderRight: "1px solid var(--color-border-subtle)",
    },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--color-text-primary)" },
    ".cm-activeLine": { backgroundColor: "rgba(255,255,255,.04)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
      backgroundColor: "rgba(80, 150, 255, .40) !important",
    },
    ".cm-selectionMatch": { backgroundColor: "rgba(80, 150, 255, .18)" },
    ".cm-matchingBracket": { outline: "1px solid var(--color-border-strong)", backgroundColor: "transparent" },
    ".cm-panels": { backgroundColor: "var(--color-surface-raised)", color: "var(--color-text-primary)" },
    ".cm-searchMatch": { backgroundColor: "rgba(255, 200, 80, .25)" },
    ".cm-searchMatch-selected": { backgroundColor: "rgba(255, 200, 80, .5)" },
    "&.cm-focused": { outline: "2px solid #00ff88", outlineOffset: "-2px" },
    ".cm-remoteCaret": { position: "relative", borderLeft: "2px solid", marginLeft: "-1px", marginRight: "-1px" },
    ".cm-remoteCaret__name": {
      position: "absolute",
      bottom: "100%",
      left: "-2px",
      fontSize: "10px",
      lineHeight: "1.3",
      padding: "0 4px",
      borderRadius: "3px 3px 3px 0",
      color: "#0b0e14",
      fontFamily: "var(--font-family-sans, sans-serif)",
      whiteSpace: "nowrap",
      pointerEvents: "none",
    },
    ".cm-remoteCaret__name--below": { bottom: "auto", top: "100%", borderRadius: "0 3px 3px 3px" },
    ".cm-remoteCaret__name--end": { left: "auto", right: "-1px", borderRadius: "3px 3px 0 3px" },
    ".cm-remoteCaret__name--below.cm-remoteCaret__name--end": { borderRadius: "3px 0 3px 3px" },
    ".cm-remoteSelection": { backgroundColor: "rgba(255, 255, 255, .12)" },
    ".cm-outsideLine": { backgroundColor: "rgba(80, 200, 255, .10)", boxShadow: "inset 3px 0 var(--color-info-text)" },
    ".cm-stopLine": { backgroundColor: "rgba(255, 90, 90, .16)", boxShadow: "inset 3px 0 var(--color-nogo-text, #ff6b6b)" },
    ".cm-clashLine": { backgroundColor: "rgba(255, 170, 60, .14)", boxShadow: "inset 3px 0 var(--color-caution-text)" },
  },
  { dark: true },
);

/** The files a script runs from the Archive with `RUNPATH` or `RUNONCEPATH`, as Archive paths. */
export function importsOf(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/RUN(?:ONCE)?PATH\(\s*"(?:0:\/)?([^"]+)"/gi)) {
    const path = m[1]!.replace(/^\/+/, "");
    // A path on another volume, such as the CPU's own drive, is not an Archive file.
    if (path.includes(":")) continue;
    found.add(/\.[a-z]+$/i.test(path) ? path : `${path}.ks`);
  }
  return [...found];
}
