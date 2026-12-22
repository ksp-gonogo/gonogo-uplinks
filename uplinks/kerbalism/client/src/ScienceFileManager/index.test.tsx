import {
  act,
  screen,
  setupStreamFixture,
  stopArriving,
  within,
} from "@ksp-gonogo/sitrep-sdk/testing";
import {
  expectNoA11yViolations,
  renderWithRail as render,
  visibleText,
} from "@ksp-gonogo/ui-kit/testing";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
// Importing the real module runs its module-load registerAugment(...).
import { findButtonDescribedBy } from "../test/describedButton.js";
import { findDriveEntries, ScienceDataAboardRowAugment } from "./index.js";

const SUBJECT_ID = "mysteryGoo@KerbinInSpaceLow";

const renderedTrees: Array<() => void> = [];

function newFixture() {
  return setupStreamFixture({ pinnedUt: 10 });
}

function renderAugment(
  fixture: ReturnType<typeof newFixture>,
  subjectId: string = SUBJECT_ID,
) {
  const result = render(
    <fixture.Provider>
      <ScienceDataAboardRowAugment subjectId={subjectId} />
    </fixture.Provider>,
  );
  renderedTrees.push(result.unmount);
  return result;
}

/** One side of the switch whose visible name is `label`. */
async function findSide(label: string, side: "ON" | "OFF") {
  const group = await screen.findByRole("group", { name: label });
  return within(group).getByRole("button", { name: side });
}

afterEach(() => {
  for (const unmount of renderedTrees) unmount();
  renderedTrees.length = 0;
});

const FILE_ENTRY = {
  partName: "Hard Drive",
  location: "container",
  experimentId: "mysteryGoo",
  subjectId: SUBJECT_ID,
  title: "Mystery Goo Observation in space low over Kerbin",
  situation: "InSpaceLow",
  valueModel: "kerbalism-linear",
  extensions: {
    kerbalism: {
      dataSizeMB: 12.5,
      sciencePerMB: 1.6,
      kind: "file",
      storageCapacityMB: 512,
      storageUsedMB: 90,
      sampleSlotsTotal: 2,
      sampleSlotsUsed: 1,
      transmitRateMBps: 0.004,
      transmitting: true,
      sendFlagged: true,
    },
  },
};

const SAMPLE_ENTRY = {
  partName: "Hard Drive",
  location: "container",
  experimentId: "mysteryGoo",
  subjectId: SUBJECT_ID,
  title: "Mystery Goo Observation in space low over Kerbin",
  situation: "InSpaceLow",
  valueModel: "kerbalism-linear",
  extensions: {
    kerbalism: {
      dataSizeMB: 7.5,
      sciencePerMB: 0.8,
      kind: "sample",
      sampleMass: 0.0125,
      analyze: true,
      storageCapacityMB: 512,
      storageUsedMB: 90,
      sampleSlotsTotal: 2,
      sampleSlotsUsed: 1,
      transmitRateMBps: 0,
      transmitting: false,
    },
  },
};

const LAB = [
  { partName: "Mobile Processing Lab MPL-LG-2", isOperational: true },
];

describe("findDriveEntries", () => {
  it("splits a subject's entries by kind", () => {
    const { file, sample } = findDriveEntries(
      [FILE_ENTRY, SAMPLE_ENTRY],
      SUBJECT_ID,
    );
    expect(file?.kind).toBe("file");
    expect(sample?.kind).toBe("sample");
  });

  it("ignores entries for a different subject", () => {
    const other = { ...FILE_ENTRY, subjectId: "crewReport@KerbinLaunchPad" };
    const { file, sample } = findDriveEntries([other], SUBJECT_ID);
    expect(file).toBeUndefined();
    expect(sample).toBeUndefined();
  });

  it("returns nothing for an undefined or empty array", () => {
    expect(findDriveEntries(undefined, SUBJECT_ID)).toEqual({});
    expect(findDriveEntries([], SUBJECT_ID)).toEqual({});
  });
});

describe("ScienceDataAboardRowAugment", () => {
  it("renders nothing before any science.experiments frame has arrived", () => {
    renderAugment(newFixture());
    expect(
      screen.queryByLabelText("Kerbalism file manager"),
    ).not.toBeInTheDocument();
  });

  it("renders nothing for a subject that backs neither a file nor a sample", () => {
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [
        { ...FILE_ENTRY, subjectId: "crewReport@KerbinLaunchPad" },
      ]);
    });
    expect(
      screen.queryByLabelText("Kerbalism file manager"),
    ).not.toBeInTheDocument();
  });

  it("renders the file enrichment and a Queued to send switch lit from sendFlagged", async () => {
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [FILE_ENTRY]);
    });
    await screen.findByLabelText("Kerbalism file manager");
    expect(visibleText()).toMatch(/12\.5\s*MB/);
    expect(visibleText()).toMatch(/Transmitting/);
    expect(visibleText()).toMatch(/Queued to send/i);
    expect(await findSide("Queued to send", "ON")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await findSide("Queued to send", "OFF")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("names each figure and the drive that stores the file", async () => {
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [FILE_ENTRY]);
    });
    await screen.findByLabelText("Kerbalism file manager");
    const text = visibleText();
    expect(text).toMatch(/File\s*12\.5\s*MB/);
    // 12.5 MB at 1.6 science per MB
    expect(text).toMatch(/Worth\s*20\.0/);
    expect(text).toMatch(/Sending at/);
    expect(text).toMatch(/Stored in Hard Drive/);
    expect(text).toMatch(/files\s*90(\.0+)?\s*MB used of\s*512(\.0+)?\s*MB/);
    expect(text).toMatch(/sample slots\s*1 used of\s*2/);
  });

  it("marks the drive's figures and transmitting state held once the link drops", async () => {
    const fixture = newFixture();
    const { container } = renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [FILE_ENTRY]);
    });
    await screen.findByLabelText("Kerbalism file manager");
    expect(container.querySelectorAll("[data-held]")).toHaveLength(0);
    act(() => {
      stopArriving(fixture);
    });
    expect(await screen.findByText("Transmitting · held")).toBeInTheDocument();
    const marks = [...container.querySelectorAll("[data-held]")];
    expect(marks.length).toBeGreaterThan(0);
    for (const mark of marks) {
      expect(mark.querySelector("[data-unit-currency]")).not.toBeNull();
    }
  });

  it("lights the OFF side when sendFlagged is false", async () => {
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [
        {
          ...FILE_ENTRY,
          extensions: {
            kerbalism: {
              ...FILE_ENTRY.extensions.kerbalism,
              sendFlagged: false,
              transmitting: false,
            },
          },
        },
      ]);
    });
    expect(await findSide("Queued to send", "OFF")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await findSide("Queued to send", "ON")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("dispatches kerbalism.file.send with the desired-state flag, not a bare toggle", async () => {
    const user = userEvent.setup();
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [
        {
          ...FILE_ENTRY,
          extensions: {
            kerbalism: {
              ...FILE_ENTRY.extensions.kerbalism,
              sendFlagged: false,
            },
          },
        },
      ]);
    });
    await user.click(await findSide("Queued to send", "ON"));
    await Promise.resolve();
    const sent = fixture.transport.sentCommands.find(
      (c) => c.command === "kerbalism.file.send",
    );
    expect(sent).toBeDefined();
    expect(sent?.args).toEqual({ subjectId: SUBJECT_ID, flag: true });
  });

  it.each([
    ["Queued to send", FILE_ENTRY, "kerbalism.file.send"],
    ["Flagged for analysis", SAMPLE_ENTRY, "kerbalism.sample.analyze"],
  ] as const)("clears the flag from the OFF side of %s", async (label, entry, command) => {
    const user = userEvent.setup();
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [entry]);
    });
    await user.click(await findSide(label, "OFF"));
    expect(
      fixture.transport.sentCommands.find((c) => c.command === command)?.args,
    ).toEqual({ subjectId: SUBJECT_ID, flag: false });
  });

  it("disables Send and dispatches nothing when sendFlagged could not be read", async () => {
    const user = userEvent.setup();
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [
        {
          ...FILE_ENTRY,
          extensions: {
            kerbalism: {
              ...FILE_ENTRY.extensions.kerbalism,
              sendFlagged: null,
            },
          },
        },
      ]);
    });
    for (const side of ["ON", "OFF"] as const) {
      const button = await findSide("Queued to send", side);
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).not.toHaveAttribute("aria-pressed");
      await user.click(button);
    }
    expect(visibleText()).toMatch(/Unknown/);
    expect(
      fixture.transport.sentCommands.find(
        (c) => c.command === "kerbalism.file.send",
      ),
    ).toBeUndefined();
  });

  it("disables Analyze and dispatches nothing when the analyze flag could not be read", async () => {
    const user = userEvent.setup();
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [
        {
          ...SAMPLE_ENTRY,
          extensions: {
            kerbalism: { ...SAMPLE_ENTRY.extensions.kerbalism, analyze: null },
          },
        },
      ]);
    });
    for (const side of ["ON", "OFF"] as const) {
      const button = await findSide("Flagged for analysis", side);
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).not.toHaveAttribute("aria-pressed");
      await user.click(button);
    }
    expect(visibleText()).toMatch(/Unknown/);
    expect(
      fixture.transport.sentCommands.find(
        (c) => c.command === "kerbalism.sample.analyze",
      ),
    ).toBeUndefined();
  });

  it("says so rather than staying silent when the transmitting flag is unread", async () => {
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [
        {
          ...FILE_ENTRY,
          extensions: {
            kerbalism: {
              ...FILE_ENTRY.extensions.kerbalism,
              transmitting: null,
            },
          },
        },
      ]);
    });
    await screen.findByLabelText("Kerbalism file manager");
    expect(visibleText()).toMatch(/Transmit unknown/);
    expect(visibleText()).not.toMatch(/Transmitting/);
  });

  it("dispatches kerbalism.file.delete only after arm-then-confirm", async () => {
    const user = userEvent.setup();
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [FILE_ENTRY]);
    });
    await user.click(
      await screen.findByRole("button", { name: "Delete file" }),
    );
    expect(
      fixture.transport.sentCommands.find(
        (c) => c.command === "kerbalism.file.delete",
      ),
    ).toBeUndefined();
    await user.click(
      screen.getByRole("button", { name: "Confirm delete file" }),
    );
    const sent = fixture.transport.sentCommands.find(
      (c) => c.command === "kerbalism.file.delete",
    );
    expect(sent).toBeDefined();
    expect(sent?.args).toEqual({ subjectId: SUBJECT_ID });
  });

  it("renders the sample enrichment and a Flagged for analysis switch lit from the analyze flag", async () => {
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [SAMPLE_ENTRY]);
    });
    await screen.findByLabelText("Kerbalism file manager");
    // 0.0125t rungs down to a more legible "12.50 kg" through <Unit>'s own
    // laddering, the same as any other mass quantity in the app.
    expect(visibleText()).toMatch(/12\.5\d?\s*kg/);
    expect(visibleText()).toMatch(/Flagged for analysis/i);
    expect(await findSide("Flagged for analysis", "ON")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("dispatches kerbalism.sample.analyze with the desired-state flag", async () => {
    const user = userEvent.setup();
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [
        {
          ...SAMPLE_ENTRY,
          extensions: {
            kerbalism: { ...SAMPLE_ENTRY.extensions.kerbalism, analyze: false },
          },
        },
      ]);
    });
    await user.click(await findSide("Flagged for analysis", "ON"));
    const sent = fixture.transport.sentCommands.find(
      (c) => c.command === "kerbalism.sample.analyze",
    );
    expect(sent).toBeDefined();
    expect(sent?.args).toEqual({ subjectId: SUBJECT_ID, flag: true });
  });

  it("dispatches kerbalism.sample.dump only after arm-then-confirm", async () => {
    const user = userEvent.setup();
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [SAMPLE_ENTRY]);
    });
    await user.click(
      await screen.findByRole("button", { name: "Dump sample" }),
    );
    expect(
      fixture.transport.sentCommands.find(
        (c) => c.command === "kerbalism.sample.dump",
      ),
    ).toBeUndefined();
    await user.click(
      screen.getByRole("button", { name: "Confirm dump sample" }),
    );
    const sent = fixture.transport.sentCommands.find(
      (c) => c.command === "kerbalism.sample.dump",
    );
    expect(sent).toBeDefined();
    expect(sent?.args).toEqual({ subjectId: SUBJECT_ID });
  });

  it("disables Move to lab when no lab part is aboard", async () => {
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [SAMPLE_ENTRY]);
      fixture.emit("science.lab", []);
    });
    const move = await findButtonDescribedBy(/no lab part aboard this vessel/i);
    expect(move).toHaveAttribute("aria-disabled", "true");
  });

  it("enables and dispatches kerbalism.sample.moveToLab when a lab is aboard", async () => {
    const user = userEvent.setup();
    const fixture = newFixture();
    renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [SAMPLE_ENTRY]);
      fixture.emit("science.lab", LAB);
    });
    const move = await screen.findByRole("button", {
      name: "Move sample to lab",
    });
    expect(move).toBeEnabled();
    await user.click(move);
    const sent = fixture.transport.sentCommands.find(
      (c) => c.command === "kerbalism.sample.moveToLab",
    );
    expect(sent).toBeDefined();
    expect(sent?.args).toEqual({ subjectId: SUBJECT_ID });
  });

  it("renders both file and sample blocks for a subject carrying both", async () => {
    const fixture = newFixture();
    const { container } = renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [FILE_ENTRY, SAMPLE_ENTRY]);
    });
    expect(await findSide("Queued to send", "ON")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await findSide("Flagged for analysis", "ON")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      within(container).getByRole("button", { name: "Delete file" }),
    ).toBeInTheDocument();
    expect(
      within(container).getByRole("button", { name: "Dump sample" }),
    ).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const fixture = newFixture();
    const { container } = renderAugment(fixture);
    act(() => {
      fixture.emit("science.experiments", [FILE_ENTRY, SAMPLE_ENTRY]);
      fixture.emit("science.lab", LAB);
    });
    await findSide("Queued to send", "ON");
    await expectNoA11yViolations(container);
  });
});
