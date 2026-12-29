/** As much of an xterm terminal as keeping its history needs. */
export interface HistoryScreen {
  rows: number;
  cols: number;
  write(data: string, parsed?: () => void): void;
  buffer: {
    active: {
      baseY: number;
      cursorX: number;
      cursorY: number;
      getLine(row: number): { translateToString(trimRight?: boolean): string } | undefined;
    };
  };
}

/* biome-ignore lint/suspicious/noControlCharactersInRegex: the escape that opens a terminal sequence */
const SCROLL_UP = /^(?:\x1b\[\d*S)+/;

const scrolledBy = (sequences: string) =>
  [...sequences.matchAll(/\[(\d*)S/g)].reduce((sum, [, n]) => sum + (Number(n) || 1), 0);

/** Sends the top `lines` rows of the screen into history: a line feed on the bottom row, once for each. */
const feed = (screen: HistoryScreen, lines: number) => `\x1b[${screen.rows};1H${"\n".repeat(Math.min(lines, screen.rows))}`;

const visibleRows = (screen: HistoryScreen) => {
  const buffer = screen.buffer.active;
  return Array.from(
    { length: screen.rows },
    (_, row) => buffer.getLine(buffer.baseY + row)?.translateToString(true) ?? "",
  );
};

/**
 * How many rows `before` moved up to become `after`, or 0 where it did not
 * move or the two are not one screen. A row may have gained text since, and two
 * rows with text have to agree before a move is believed.
 */
function movedUp(before: readonly string[], after: readonly string[]): number {
  for (let by = 0; by < before.length; by++) {
    const kept = before.slice(by);
    if (kept.every((row, i) => after[i].startsWith(row)) && kept.filter(Boolean).length >= 2) return by;
  }
  return 0;
}

/**
 * Writes a CPU's screen frames to the terminal so that what scrolls off the
 * top stays readable above. The frames scroll with a sequence that throws the
 * top line away, and a whole repaint carries no scroll at all, so both are
 * turned into line feeds, which xterm keeps and which leave a reader who has
 * scrolled up where they are.
 */
export function screenWriter(screen: HistoryScreen): (chunk: string, fullRepaint?: boolean) => void {
  /* Frames that arrived while an earlier one is still waiting to know what the screen holds. */
  let queued: [string, boolean][] | null = null;

  const release = () => {
    const frames = queued ?? [];
    queued = null;
    for (const [chunk, fullRepaint] of frames) write(chunk, fullRepaint);
  };

  const whenParsed = (then: () => void) => {
    queued = [];
    screen.write("", then);
  };

  function write(chunk: string, fullRepaint = false) {
    if (queued) {
      queued.push([chunk, fullRepaint]);
      return;
    }
    const scroll = SCROLL_UP.exec(chunk)?.[0];
    if (scroll) {
      whenParsed(() => {
        /* The frame may write on from the cursor with no move, so it goes back where it was. */
        const { cursorX, cursorY } = screen.buffer.active;
        const back = `\x1b[${cursorY + 1};${Math.min(cursorX, screen.cols - 1) + 1}H`;
        screen.write(feed(screen, scrolledBy(scroll)) + back + chunk.slice(scroll.length));
        release();
      });
      return;
    }
    if (!fullRepaint) {
      screen.write(chunk);
      return;
    }
    whenParsed(() => {
      const before = visibleRows(screen);
      screen.write(chunk, () => {
        const by = movedUp(before, visibleRows(screen));
        if (by > 0) {
          const lost = before
            .slice(0, by)
            .map((row, i) => `\x1b[${i + 1};1H${row}`)
            .join("");
          screen.write(`\x1b[2J${lost}${feed(screen, by)}${chunk}`);
        }
        release();
      });
    });
  }

  return write;
}
