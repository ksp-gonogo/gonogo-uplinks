import { describe, expect, it } from "vitest";
import { mapLineToNow } from "./mapLine.js";

describe("mapLineToNow", () => {
  const then = "a\nb\nc\nd";

  it("follows a line moved down by lines added above it", () => {
    expect(mapLineToNow(then, "x\ny\na\nb\nc\nd", 3)).toEqual({ line: 5, edited: false });
  });

  it("says when the line itself was changed", () => {
    expect(mapLineToNow(then, "a\nb\nC!\nd", 3)).toEqual({ line: 3, edited: true });
  });

  it("keeps a line where it was when a new line is typed at its end", () => {
    expect(mapLineToNow(then, "a\nb\nc\nnew\nd", 3).line).toBe(3);
  });

  it("follows an empty line moved down by lines added above it", () => {
    expect(mapLineToNow("a\n\nc", "x\na\n\nc", 2)).toEqual({ line: 3, edited: false });
  });

  it("keeps a line where it was when nothing changed", () => {
    expect(mapLineToNow(then, then, 2)).toEqual({ line: 2, edited: false });
  });

  describe("with lines typed at the very start of the stopped line", () => {
    const ran = "FUNCTION stage_check {\n  PARAMETER min_fuel.\n  IF STAGE:LIQUIDFUEL < min_fuel { STAGE. }\n}\n";
    const stopped = "  IF STAGE:LIQUIDFUEL < min_fuel { STAGE. }";

    for (const [how, typed] of [
      ["before its indent", "// one\n// two\n"],
      ["after its indent, each new line indented", "// one\n  // two\n  "],
      ["after its indent, taking the indent with them", "// one\n// two\n"],
    ] as const) {
      it(`moves it down rather than landing on the first typed line (${how})`, () => {
        const at = ran.indexOf(stopped) + (how === "before its indent" ? 0 : 2);
        const now = ran.slice(0, at) + typed + ran.slice(at);
        const mapped = mapLineToNow(ran, now, 3);
        expect(now.split("\n")[mapped.line - 1]?.trim()).toBe(stopped.trim());
        expect(mapped.line).toBe(5);
      });
    }
  });
});
