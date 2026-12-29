import { Terminal } from "@xterm/headless";
import { describe, expect, it } from "vitest";
import { type HistoryScreen, screenWriter } from "./scrollback.js";

const ROWS = 4;

function screen() {
  const term = new Terminal({ cols: 20, rows: ROWS, allowProposedApi: true });
  const write = screenWriter(term as unknown as HistoryScreen);
  /* Writes are parsed asynchronously, and a scrolling frame queues two more. */
  const settled = async () => {
    for (let i = 0; i < 4; i++) await new Promise<void>((done) => term.write("", done));
  };
  const lines = () => {
    const buffer = term.buffer.active;
    return Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i)?.translateToString(true) ?? "");
  };
  return { term, write, settled, lines };
}

/** A whole screen as the mod repaints it: a clear, then each row at its place, then the cursor. */
const repaint = (rows: string[]) =>
  `\x1b[2J\x1b[H${rows.map((row, i) => `\x1b[${i + 1};1H${row}`).join("")}`;

const FULL = repaint(["one", "two", "three", "four"]);

describe("the terminal's scroll back", () => {
  it("keeps the lines the CPU's screen scrolls off", async () => {
    const { write, settled, lines } = screen();
    write(FULL, true);
    write("\x1b[1S\x1b[4;1Hfive");
    write("\x1b[1S\x1b[4;1Hsix");
    await settled();
    expect(lines()).toEqual(["one", "two", "three", "four", "five", "six"]);
  });

  it("leaves the cursor where it was, since text may follow with no move", async () => {
    const { write, settled, lines } = screen();
    write(repaint(["one", "two", "three"]));
    write("\x1b[1S");
    write("!");
    await settled();
    /* The cursor stood after "three", on the third row, and still does. */
    expect(lines().slice(1)).toEqual(["two", "three", "     !", ""]);
  });

  it("does not move a reader who has scrolled up", async () => {
    const { term, write, settled } = screen();
    write(FULL, true);
    write("\x1b[2S\x1b[3;1Hfive\x1b[4;1Hsix");
    await settled();
    term.scrollToTop();
    write("\x1b[1S\x1b[4;1Hseven");
    await settled();
    expect(term.buffer.active.viewportY).toBe(0);
  });

  it("keeps a line that scrolled off on a frame sent as a whole repaint", async () => {
    const { write, settled, lines } = screen();
    write(FULL, true);
    write(repaint(["two", "three", "four", "five"]), true);
    await settled();
    expect(lines()).toEqual(["one", "two", "three", "four", "five"]);
  });

  it("adds nothing for a repaint of the same screen, or of an unrelated one", async () => {
    const { write, settled, lines } = screen();
    write(FULL, true);
    write(FULL, true);
    write(repaint(["boot", "again"]), true);
    await settled();
    expect(lines()).toEqual(["boot", "again", "", ""]);
  });
});
