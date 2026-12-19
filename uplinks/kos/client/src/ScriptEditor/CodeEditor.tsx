import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import type { Extension } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { useEffect, useRef } from "react";
import type { KosSharedDoc } from "../dataSource/kosSharedDoc.js";
import { type CheckScript, checkInGame, diagnosticDecorations, diagnosticTheme, isScript, ScriptChecker, setDiagnostics } from "./check.js";
import { setOutsideMarks, setPresence, sharedDecorations } from "./decorations.js";
import { editorTheme, kerboscript, kerboscriptHighlight } from "./kerboscript.js";
import { notPredictedMarks } from "./notPredicted.js";

/**
 * The editor's own extensions: kerboscript highlighting, the problems kOS's
 * compiler finds, the default, history and search keymaps, Tab to indent,
 * and Ctrl or Cmd+S to save. A kerboscript file also marks each read a
 * Planning run of it cannot predict.
 * They live in the shared text's state, so `save` is read through a ref the
 * caller keeps current.
 */
export function editorExtensions(save: { current: () => void }, label: string, script = false): Extension {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    history(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search({ top: true }),
    kerboscript,
    syntaxHighlighting(kerboscriptHighlight),
    editorTheme,
    EditorView.lineWrapping,
    sharedDecorations,
    diagnosticDecorations,
    diagnosticTheme,
    script ? notPredictedMarks : [],
    EditorView.contentAttributes.of({ "aria-label": label }),
    keymap.of([
      {
        key: "Mod-s",
        preventDefault: true,
        run: () => {
          save.current();
          return true;
        },
      },
      indentWithTab,
      ...defaultKeymap,
      ...historyKeymap,
      ...searchKeymap,
    ]),
  ];
}

/**
 * One open file's editor, drawn over its shared text: what is typed here goes
 * to the shared text, and everything the shared text takes in, from this
 * screen or another, is drawn here. A `.ks` file is put through kOS's
 * compiler by `check` a moment after its text stops changing, and the
 * problems it finds are drawn on their lines. `onChecked` is told after each
 * check: with nothing when kOS checked the text, and with why when it did not.
 */
export function CodeEditor({
  doc,
  check = checkInGame,
  onChecked,
}: {
  doc: KosSharedDoc;
  check?: CheckScript;
  onChecked?: (unchecked: string | undefined) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const checked = useRef(onChecked);
  checked.current = onChecked;

  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      state: doc.state,
      parent: host.current,
      dispatchTransactions: (trs) => {
        for (const tr of trs) doc.dispatch(tr);
      },
    });
    const showPresence = () =>
      doc.dispatch({ effects: [setPresence.of(doc.presence()), setOutsideMarks.of(doc.outsideMarks())] });
    // A transaction on a state the view is not drawing means the shared text was replaced under it, so it takes the whole state.
    const offTransaction = doc.onTransaction((tr) => (tr.startState === view.state ? view.update([tr]) : view.setState(doc.state)));
    const offPresence = doc.onPresence(showPresence);
    // After the screen rejoined the shared text, the editor draws the new state.
    const offReset = doc.onReset(() => {
      view.setState(doc.state);
      showPresence();
    });
    showPresence();
    const checker = isScript(doc.path)
      ? new ScriptChecker(doc.path, check, (text, found, unchecked) => {
          if (doc.state.doc.toString() !== text) return;
          doc.dispatch({ effects: setDiagnostics.of(found) });
          checked.current?.(unchecked);
        })
      : undefined;
    const offChecks = checker
      ? doc.onTransaction((tr) => {
          if (tr.docChanged) checker.changed(tr.state.doc.toString());
        })
      : () => {};
    const offResetChecks = checker ? doc.onReset(() => checker.changed(doc.state.doc.toString())) : () => {};
    checker?.changed(doc.state.doc.toString());
    return () => {
      checker?.stop();
      offChecks();
      offResetChecks();
      offTransaction();
      offPresence();
      offReset();
      view.destroy();
    };
  }, [doc, check]);

  return <div ref={host} style={{ height: "100%", minHeight: 0, overflow: "hidden" }} />;
}
