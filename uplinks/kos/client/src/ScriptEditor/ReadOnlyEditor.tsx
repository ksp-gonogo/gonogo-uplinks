import { syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { useEffect, useRef } from "react";
import { setStopLine, sharedDecorations } from "./decorations.js";
import { editorTheme, kerboscript, kerboscriptHighlight } from "./kerboscript.js";

/** A revision's text as it ran, read only, with the line the run stopped on marked. */
export function ReadOnlyEditor({ text, stopLine, label }: { text: string; stopLine: number; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text,
        extensions: [
          lineNumbers(),
          kerboscript,
          syntaxHighlighting(kerboscriptHighlight),
          editorTheme,
          EditorView.lineWrapping,
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          sharedDecorations,
          EditorView.contentAttributes.of({ "aria-label": label }),
        ],
      }),
    });
    if (stopLine >= 1 && stopLine <= view.state.doc.lines) {
      view.dispatch({
        effects: setStopLine.of({ line: stopLine, title: "Stopped here, as it ran" }),
        selection: { anchor: view.state.doc.line(stopLine).from },
        scrollIntoView: true,
      });
    }
    return () => view.destroy();
  }, [text, stopLine, label]);
  return <div ref={host} style={{ height: "100%", minHeight: 0, overflow: "hidden" }} />;
}
