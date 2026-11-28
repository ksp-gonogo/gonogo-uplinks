import { diff } from "@codemirror/merge";
import { ChangeSet, Text } from "@codemirror/state";

/**
 * Where a line of the text a run used is in the text now, and whether that
 * line has been changed since: the edits between the two are found by
 * comparing them, and the line's end is carried through them.
 */
export function mapLineToNow(then: string, now: string, line: number): { line: number; edited: boolean } {
  const before = Text.of(then.split("\n"));
  const after = Text.of(now.split("\n"));
  const at = before.line(Math.min(Math.max(1, line), before.lines));
  const changes = ChangeSet.of(
    diff(then, now).map((c) => ({ from: c.fromA, to: c.toA, insert: now.slice(c.fromB, c.toB) })),
    then.length,
  );
  /*
   * The end, not the start: lines typed at the very start of the line can be
   * found by the comparison as an insert just after its indent, which a start
   * carried through would land on the first typed line. An empty line has no
   * end of its own to follow, so its start is carried instead.
   */
  const pos = at.length > 0 ? changes.mapPos(at.to, -1) : changes.mapPos(at.from, 1);
  const moved = after.lineAt(Math.min(pos, after.length));
  return { line: moved.number, edited: moved.text !== at.text || changes.touchesRange(at.from, at.to) !== false };
}
