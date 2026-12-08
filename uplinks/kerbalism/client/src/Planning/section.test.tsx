import {
  act,
  render,
  screen,
  setPlanningResources,
  setupStreamFixture,
  within,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { expectNoA11yViolations } from "@ksp-gonogo/ui-kit/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  crewLostAt,
  crewMarks,
  SuppliesSection,
  supplyRows,
} from "./section.js";

const sample = (ut: number, food: number, water: number, charge: number) => ({
  ut,
  amounts: {
    ElectricCharge: { current: charge, max: 100 },
    Food: { current: food, max: 10 },
    Water: { current: water, max: 10 },
    _Scrubber: { current: 4, max: 4 },
  },
});

const series = {
  samples: [sample(1000, 10, 10, 100), sample(1100, 8, 10, 60), sample(1200, 6, 10, 20)],
  marks: [
    { ut: 1500, label: "Food has run dry", condition: "out.Food", projected: true },
    { ut: 1300, label: "Out of power, projected", condition: "out.ElectricCharge", projected: true },
  ],
};

const SUPPLIES = new Set(["Food", "Water"]);

const PROFILE = {
  name: "Default",
  resources: {
    Food: { isSupply: true },
    Water: { isSupply: true },
    WasteWater: { isSupply: false },
    WasteAtmosphere: { isSupply: false },
  },
};

/** The section with the profile read, as the pane has it. */
async function mount() {
  const fixture = setupStreamFixture({ pinnedUt: 1000 });
  const view = render(
    <fixture.Provider>
      <SuppliesSection />
    </fixture.Provider>,
  );
  act(() => fixture.emit("kerbalism.profile", PROFILE));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  return view;
}

describe("the Supplies section of the Planning pane", () => {
  afterEach(() => act(() => setPlanningResources(undefined)));

  it("lists the supplies that move in the order the series gives them, with charge among them, leaving out a pseudo-resource and one that holds", () => {
    expect(supplyRows(series, SUPPLIES)).toEqual([
      { resource: "ElectricCharge", end: 20, capacity: 100, projected: false },
      { resource: "Food", end: 6, capacity: 10, runsOutAt: 500, projected: true },
    ]);
  });

  const nitrogen = (amounts: number[], marks: unknown[] = []) =>
    ({
      samples: amounts.map((current, i) => ({
        ut: 1000 + i * 100,
        amounts: { Nitrogen: { current, max: 993.9 } },
      })),
      marks,
    }) as unknown as typeof series;
  const NITROGEN = new Set(["Nitrogen"]);

  it("writes a dash under Viability for a supply that is empty from the start, which never runs out", async () => {
    const never = nitrogen([0, 0, 0]);
    expect(supplyRows(never, NITROGEN)).toEqual([
      { resource: "Nitrogen", end: 0, capacity: 993.9, emptyFromStart: true, projected: false },
    ]);
    const fixture = setupStreamFixture({ pinnedUt: 1000 });
    render(
      <fixture.Provider>
        <SuppliesSection />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kerbalism.profile", { name: "Default", resources: { Nitrogen: { isSupply: true } } }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    act(() => setPlanningResources(never));
    const cells = within(screen.getByRole("rowheader", { name: "Nitrogen" }).closest("tr") as HTMLElement).getAllByRole("cell");
    expect(cells.map((c) => c.textContent)).toEqual(["0 of 993.9 units", "—"]);
  });

  it("gives when a supply runs out where it was filled during the flight and then emptied", () => {
    const filled = nitrogen([0, 50, 0], [
      { ut: 1180, label: "Nitrogen out", condition: "out.Nitrogen", projected: false },
    ]);
    const [row] = supplyRows(filled, NITROGEN);
    expect(row).toMatchObject({ resource: "Nitrogen", end: 0, runsOutAt: 180 });
    expect(row).not.toHaveProperty("emptyFromStart");
  });

  it("says a resource is not known where the models mark it so, rather than giving figures for it", async () => {
    const marked = {
      ...series,
      marks: [
        ...series.marks,
        { ut: 1000, label: "ElectricCharge not known", condition: "unknown.ElectricCharge", tone: "caution" },
      ],
    } as unknown as typeof series;
    expect(supplyRows(marked, SUPPLIES).find((r) => r.resource === "ElectricCharge")).toMatchObject({
      unknown: true,
    });
    await mount();
    act(() => setPlanningResources(marked));
    const row = screen.getByRole("rowheader", { name: "ElectricCharge" }).closest("tr");
    expect(within(row as HTMLElement).getAllByText("Not known")).toHaveLength(2);
    expect(within(row as HTMLElement).queryByText(/EC/)).toBeNull();
  });

  it("gives when charge runs out where it comes before the charge stops being known, and only what is left at the end as not known", async () => {
    const drained = (latestUt: number) =>
      ({
        samples: [
          { ut: 0, amounts: { ElectricCharge: { current: 100, max: 100 } } },
          { ut: 40_000, amounts: { ElectricCharge: { current: 0, max: 100 } } },
        ],
        marks: [
          { ut: 1_916, latestUt, label: "Out of power", condition: "out-of-power", tone: "caution" },
          { ut: 31_883, label: "Electric Charge not known", condition: "unknown.ElectricCharge", tone: "caution" },
        ],
      }) as unknown as typeof series;
    expect(supplyRows(drained(29_934), SUPPLIES)[0]).toEqual({
      resource: "ElectricCharge",
      end: 0,
      capacity: 100,
      unknown: true,
      unknownAfter: 31_883,
      projected: false,
      runsOutAt: 1_916,
      runsOutLatestAt: 29_934,
    });
    /* A range that runs past the moment the charge stops being known keeps only its earliest end. */
    expect(supplyRows(drained(35_000), SUPPLIES)[0]).toMatchObject({
      unknown: true,
      runsOutAt: 1_916,
      orLater: true,
    });
    expect(supplyRows(drained(35_000), SUPPLIES)[0]).not.toHaveProperty("runsOutLatestAt");
    await mount();
    act(() => setPlanningResources(drained(29_934)));
    const row = screen.getByRole("rowheader", { name: "ElectricCharge" }).closest("tr") as HTMLElement;
    expect(within(row).getByText("Not known after 1d 2h")).toBeTruthy();
    expect(within(row).queryByText("Not known")).toBeNull();
    expect(row.textContent).toContain("31min 56s");
    expect(row.textContent).toContain("–");
  });

  it("reads a crew mark only some flights reach at its earliest alone with no word for it, and writes a range whose ends write the same as that one moment", async () => {
    const reached = {
      ...series,
      marks: [
        ...series.marks,
        { ut: 1_400, label: "Crew lost, WasteAtmosphere is too high", consequence: true, tone: "no-go", latestUt: 1_900, possible: true },
        { ut: 1_600, label: "Crew lost, no Oxygen for breathing", consequence: true, tone: "no-go", latestUt: 1_600.57 },
      ],
    } as unknown as typeof series;
    expect(crewLostAt(reached)).toMatchObject({ runsOutAt: 400 });
    expect(crewLostAt(reached)).not.toHaveProperty("runsOutLatestAt");
    expect(crewMarks(reached)[0]).toMatchObject({
      label: "Crew lost, WasteAtmosphere is too high",
      at: 400,
    });
    expect(crewMarks(reached)[0]).not.toHaveProperty("latestAt");
    const { container } = await mount();
    act(() => setPlanningResources(reached));
    const lost = screen.getByRole("rowheader", { name: "Crew lost" }).closest("tr") as HTMLElement;
    expect(lost.textContent).toBe("Crew lost6min\u00a040s");
    const cause = screen
      .getByRole("rowheader", { name: "Crew lost, WasteAtmosphere is too high" })
      .closest("tr") as HTMLElement;
    expect(cause.textContent).toBe("Crew lost, WasteAtmosphere is too high6min\u00a040s");
    const same = screen
      .getByRole("rowheader", { name: "Crew lost, no Oxygen for breathing" })
      .closest("tr") as HTMLElement;
    expect(same.textContent).toBe("Crew lost, no Oxygen for breathing10min");
    expect(container.textContent).not.toMatch(/possible/i);
    await expectNoA11yViolations(container);
  });

  it("keeps when a resource ran out where it only becomes not known afterwards, and still gives no figure for the end", async () => {
    const first = series.samples[0]?.ut ?? 0;
    const ranOutThenUnknown = {
      ...series,
      marks: [
        ...series.marks,
        { ut: first + 1794, latestUt: first + 3822, label: "Out of power", condition: "out-of-power", tone: "no-go" },
        { ut: first + 31657, label: "ElectricCharge not known", condition: "unknown.ElectricCharge", tone: "caution" },
      ],
    } as unknown as typeof series;
    expect(supplyRows(ranOutThenUnknown, SUPPLIES).find((r) => r.resource === "ElectricCharge")).toMatchObject({
      unknown: true,
      runsOutAt: 1794,
      runsOutLatestAt: 3822,
    });
    await mount();
    act(() => setPlanningResources(ranOutThenUnknown));
    const row = screen.getByRole("rowheader", { name: "ElectricCharge" }).closest("tr");
    expect(within(row as HTMLElement).getByText("Not known after 1d 2h")).toBeTruthy();
    expect(within(row as HTMLElement).queryByText("Not known")).toBeNull();
    expect((row as HTMLElement).textContent).toMatch(/29min 54s.*1h 3min/);
  });

  it("gives the earliest a resource can run out as or later where its latest end falls after it stops being known", () => {
    const first = series.samples[0]?.ut ?? 0;
    const straddling = {
      ...series,
      marks: [
        ...series.marks,
        { ut: first + 1794, latestUt: first + 3822, label: "Out of power", condition: "out-of-power", tone: "no-go" },
        { ut: first + 2000, label: "ElectricCharge not known", condition: "unknown.ElectricCharge", tone: "caution" },
      ],
    } as unknown as typeof series;
    const row = supplyRows(straddling, SUPPLIES).find((r) => r.resource === "ElectricCharge");
    expect(row).toMatchObject({ unknown: true, runsOutAt: 1794, orLater: true });
    expect(row?.runsOutLatestAt).toBeUndefined();
  });

  it("stays not known in both columns where a resource stops being known before it runs out", async () => {
    const first = series.samples[0]?.ut ?? 0;
    const unknownFirst = {
      ...series,
      marks: [
        ...series.marks,
        { ut: first + 100, label: "ElectricCharge not known", condition: "unknown.ElectricCharge", tone: "caution" },
        { ut: first + 1794, label: "Out of power", condition: "out-of-power", tone: "no-go" },
      ],
    } as unknown as typeof series;
    const row = supplyRows(unknownFirst, SUPPLIES).find((r) => r.resource === "ElectricCharge");
    expect(row?.unknown).toBe(true);
    expect(row?.unknownAfter).toBe(100);
    expect(row?.runsOutAt).toBeUndefined();
    await mount();
    act(() => setPlanningResources(unknownFirst));
    const drawn = screen.getByRole("rowheader", { name: "ElectricCharge" }).closest("tr") as HTMLElement;
    expect(drawn.textContent).toBe("ElectricChargeNot known after 1min\u00a040sNot known");
  });

  it("gives what is left at the end of the plan, read between the samples either side of it, where the series runs on past the plan", () => {
    expect(supplyRows({ ...series, planEndUt: 1150 }, SUPPLIES)).toEqual([
      { resource: "ElectricCharge", end: 40, capacity: 100, projected: false },
      { resource: "Food", end: 7, capacity: 10, projected: false },
    ]);
    const parted = {
      samples: [
        { ut: 0, amounts: { ElectricCharge: { current: 100, max: 100, low: 100, high: 100 } } },
        { ut: 100, amounts: { ElectricCharge: { current: 60, max: 100, low: 20, high: 60 } } },
      ],
      marks: [],
      planEndUt: 50,
    };
    expect(supplyRows(parted, SUPPLIES)[0]).toMatchObject({ end: 80, endBetween: [60, 80] });
  });

  describe("reads both columns over the plan, where the series runs on past it", () => {
    /* A transfer flown in sun the whole way, then an orbit with shadow after the plan ends, as the Mun transfer is. */
    const transfer = (marks: unknown[]) =>
      ({
        samples: [
          { ut: 0, amounts: { ElectricCharge: { current: 140, max: 150 } } },
          { ut: 80_000, amounts: { ElectricCharge: { current: 150, max: 150 } } },
          { ut: 90_000, amounts: { ElectricCharge: { current: 0, max: 150 } } },
          { ut: 95_000, amounts: { ElectricCharge: { current: 150, max: 150 } } },
        ],
        marks,
        planEndUt: 80_000,
      }) as unknown as typeof series;

    it("gives Stable for charge that holds to the end of the plan and runs out only after it", async () => {
      const after = transfer([
        { ut: 90_000, label: "Out of power", condition: "out-of-power" },
        { ut: 92_000, label: "Power restored", passing: true },
      ]);
      expect(supplyRows(after, SUPPLIES)[0]).toEqual({
        resource: "ElectricCharge",
        end: 150,
        capacity: 150,
        projected: false,
      });
      await mount();
      act(() => setPlanningResources(after));
      const row = screen.getByRole("rowheader", { name: "ElectricCharge" }).closest("tr") as HTMLElement;
      expect(row.textContent).toBe("ElectricCharge150 of 150 ECStable");
    });

    it("gives Stable where charge empties only after the plan and the stock power model marks nothing", () => {
      expect(supplyRows(transfer([]), SUPPLIES)[0]).not.toHaveProperty("runsOutAt");
    });

    it("gives the moment and nothing left where charge runs out inside the plan", async () => {
      const inside = { ...transfer([{ ut: 90_000, label: "Out of power", condition: "out-of-power" }]), planEndUt: 90_000 };
      expect(supplyRows(inside, SUPPLIES)[0]).toMatchObject({ end: 0, runsOutAt: 90_000 });
      await mount();
      act(() => setPlanningResources(inside));
      const row = screen.getByRole("rowheader", { name: "ElectricCharge" }).closest("tr") as HTMLElement;
      expect(row.textContent).toBe("ElectricCharge0 of 150 ECUnstable\u00a0from 4d\u00a01h");
    });

    it("gives Stable for a supply whose run-out mark comes after the plan", () => {
      const food = {
        samples: [
          { ut: 0, amounts: { Food: { current: 10, max: 10 } } },
          { ut: 100, amounts: { Food: { current: 5, max: 10 } } },
        ],
        marks: [{ ut: 200, label: "Food has run dry", condition: "out.Food", projected: true }],
        planEndUt: 100,
      } as unknown as typeof series;
      expect(supplyRows(food, SUPPLIES)).toEqual([{ resource: "Food", end: 5, capacity: 10, projected: false }]);
    });
  });

  /* Charge that empties and refills can finish where it started, which must not read as a resource nothing happened to. */
  it.each([466.5, 900])("reads Unstable from the first time charge runs dry, however much is back (%s left)", async (left) => {
    const dips = {
      samples: [
        { ut: 0, amounts: { ElectricCharge: { current: 900, max: 950 } } },
        { ut: 9_600, amounts: { ElectricCharge: { current: 0, max: 950 } } },
        { ut: 20_000, amounts: { ElectricCharge: { current: left, max: 950 } } },
      ],
      marks: [
        { ut: 9_600, label: "Out of power", condition: "out-of-power" },
        { ut: 12_000, label: "Power restored", passing: true },
      ],
      planEndUt: 20_000,
    } as unknown as typeof series;
    await mount();
    act(() => setPlanningResources(dips));
    const row = screen.getByRole("rowheader", { name: "ElectricCharge" }).closest("tr") as HTMLElement;
    expect(row.textContent).toBe(`ElectricCharge${left} of 950 ECUnstable\u00a0from 2h\u00a040min`);
  });

  it("gives the figure left at the end of the plan where the resource only stops being known after the plan", async () => {
    const after = {
      samples: [
        { ut: 0, amounts: { ElectricCharge: { current: 16_050, max: 16_050 } } },
        { ut: 46_800, amounts: { ElectricCharge: { current: 8_456, max: 16_050 } } },
        { ut: 111_000, amounts: { ElectricCharge: { current: 4_715, max: 16_050 } } },
      ],
      marks: [
        { ut: 58_624, label: "Electric Charge not known", condition: "unknown.ElectricCharge", tone: "caution" },
      ],
      planEndUt: 46_800,
    } as unknown as typeof series;
    expect(supplyRows(after, SUPPLIES)[0]).toMatchObject({ end: 8_456, unknown: true, endKnown: true });
    await mount();
    act(() => setPlanningResources(after));
    const row = screen.getByRole("rowheader", { name: "ElectricCharge" }).closest("tr") as HTMLElement;
    expect(row.textContent).toBe("ElectricCharge8456 of 16050 ECNot known");
    /* Not known from inside the plan, the end of the plan has no figure. */
    act(() => setPlanningResources({ ...after, planEndUt: 60_000 }));
    expect(
      (screen.getByRole("rowheader", { name: "ElectricCharge" }).closest("tr") as HTMLElement).textContent,
    ).toMatch(/^ElectricChargeNot known after /);
  });

  it("reads when charge runs out from the stock power model's mark, exact at each end, over the samples", () => {
    const marked = {
      samples: [
        { ut: 0, amounts: { ElectricCharge: { current: 100, max: 100 } } },
        { ut: 900, amounts: { ElectricCharge: { current: 0.018, max: 100 } } },
        { ut: 960, amounts: { ElectricCharge: { current: 0, max: 100 } } },
      ],
      marks: [
        { ut: 910.1, latestUt: 2666.4, label: "Out of power", condition: "out-of-power" },
      ],
    } as unknown as typeof series;
    expect(supplyRows(marked, SUPPLIES)[0]).toMatchObject({
      resource: "ElectricCharge",
      runsOutAt: 910.1,
      runsOutLatestAt: 2666.4,
    });
  });

  it("reads when charge runs out between the samples either side of it, with the latest it can where the two ends part", () => {
    const drained = {
      samples: [
        { ut: 0, amounts: { ElectricCharge: { current: 100, max: 100, low: 100, high: 100 } } },
        { ut: 60, amounts: { ElectricCharge: { current: 40, max: 100, low: 40, high: 70 } } },
        { ut: 120, amounts: { ElectricCharge: { current: 0, max: 100, low: 0, high: 40 } } },
        { ut: 180, amounts: { ElectricCharge: { current: 0, max: 100, low: 0, high: 0 } } },
      ],
      marks: [],
    } as unknown as typeof series;
    const [row] = supplyRows(drained, SUPPLIES);
    /* 40 left at 60 s and 0 at 120 s at the least end: gone at 120 s. The most end holds 40 at 120 s and 0 at 180 s. */
    expect(row).toMatchObject({
      resource: "ElectricCharge",
      runsOutAt: 120,
      runsOutLatestAt: 180,
    });
    /* Both ends finish at nothing, so what is left is one figure. */
    expect(row.endBetween).toBeUndefined();
    const later = {
      ...drained,
      samples: drained.samples.map((x, i) =>
        i === 3 ? { ...x, amounts: { ElectricCharge: { current: 0, max: 100, low: 0, high: 10 } } } : x,
      ),
    } as typeof series;
    expect(supplyRows(later, SUPPLIES)[0]).toMatchObject({ runsOutAt: 120, orLater: true });
    expect(supplyRows(later, SUPPLIES)[0].runsOutLatestAt).toBeUndefined();
  });

  it("gives a range, not one figure, for what is left and when it runs out where the two ends the models were flown at part", () => {
    const parted = {
      ...series,
      samples: series.samples.map((s, i, all) =>
        i === all.length - 1
          ? {
              ...s,
              amounts: {
                ...s.amounts,
                Food: { current: 6, max: 10, low: 4, high: 8 },
              },
            }
          : s,
      ),
      marks: series.marks.map((m) =>
        m.condition === "out.Food"
          ? { ...m, latestUt: m.ut + 700 }
          : m,
      ),
    } as typeof series;
    expect(supplyRows(parted, SUPPLIES).find((r) => r.resource === "Food")).toMatchObject({
      endBetween: [4, 8],
      runsOutAt: 500,
      runsOutLatestAt: 1_200,
    });
    /* Nothing parted leaves the row as it was, with no range on it. */
    expect(supplyRows(series, SUPPLIES).find((r) => r.resource === "Food")?.endBetween).toBeUndefined();
  });

  it("gives one figure, not a range, where the two ends of what is left print the same", async () => {
    const dust = {
      ...series,
      samples: series.samples.map((s, i, all) =>
        i === all.length - 1
          ? { ...s, amounts: { ...s.amounts, Food: { current: 0, max: 10, low: 0, high: 3.469446951953614e-18 } } }
          : s,
      ),
    } as typeof series;
    await mount();
    act(() => setPlanningResources(dust));
    const row = screen.getByRole("rowheader", { name: "Food" }).closest("tr") as HTMLElement;
    expect(row.textContent).toMatch(/^Food0 of 10 units/);
    expect(row.textContent).not.toMatch(/\d to \d/);
  });

  describe("a range of times, drawn by the Band", () => {
    /** The text of the cell the Crew lost row writes its moment in, for a failure mark whose two ends are `at` and `latest` seconds after the flight starts. */
    const crewLostCell = async (at: number, latest: number) => {
      await mount();
      act(() =>
        setPlanningResources({
          ...series,
          marks: [
            ...series.marks,
            { ut: 1000 + at, latestUt: 1000 + latest, label: "Crew lost, no Food for eating", condition: "out.Food", consequence: true, tone: "no-go" },
          ],
        } as never),
      );
      const row = screen.getByRole("rowheader", { name: "Crew lost" }).closest("tr");
      return (row as HTMLElement).lastElementChild as HTMLElement;
    };

    it("widens the digits until two ends half an hour apart read differently", async () => {
      const cell = await crewLostCell(26_884.6, 28_697.9);
      /* 7 h 28 min and 7 h 58 min on the clock are 1d 1h 28min and 1d 1h 58min on the game's 6 hour day. */
      expect(cell.textContent).toContain("1d 1h 28min");
      expect(cell.textContent).toContain("1d 1h 58min");
      expect(cell.textContent).not.toContain("~");
    });

    it("draws ends a few seconds apart in seconds, and a range that spans a day as it is", async () => {
      const seconds = await crewLostCell(26_884.6, 26_890);
      expect(seconds.textContent).toContain("1d 1h 28min 4s");
      expect(seconds.textContent).toContain("1d 1h 28min 10s");
      expect(seconds.textContent).not.toContain("~");
    });

    it("draws a range that spans days with no minutes", async () => {
      const wide = await crewLostCell(26_884.6, 50_000);
      expect(wide.textContent).toContain("1d 1h");
      expect(wide.textContent).toContain("2d");
      /* The cell also carries each end spelled whole for a screen reader, minutes and all, so only the drawn form is looked at. */
      expect(wide.textContent).not.toMatch(/\dmin/);
    });

    it("hides its dash from a screen reader, which hears the two ends joined by 'to'", async () => {
      const cell = await crewLostCell(26_884.6, 28_697.9);
      /* Found by its text: a kit that draws the first end's figure aria-hidden and speaks it in words puts another hidden element before the dash. */
      const dash = [...cell.querySelectorAll('[aria-hidden="true"]')].find(
        (e) => e.textContent === "–",
      );
      expect(dash).toBeDefined();
      const heard = cell.cloneNode(true) as HTMLElement;
      for (const hidden of heard.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
      const said = (heard.textContent ?? "").replace(/\s+/g, " ").trim();
      expect(said).not.toContain("–");
      expect(said).toContain(" to ");
    });
  });

  it("gives the crew lost row the latest it can arrive as well, where the two ends part", () => {
    const parted = {
      ...series,
      marks: [
        ...series.marks,
        { ut: 1400, label: "Crew lost", consequence: true, tone: "no-go", latestUt: 1700 },
      ],
    } as unknown as typeof series;
    expect(crewLostAt(parted)).toMatchObject({
      runsOutAt: 400,
      runsOutLatestAt: 700,
    });
  });

  it("tabulates the resource, what is left and when it runs out, and says so when there is nothing", async () => {
    const { container } = await mount();
    expect(screen.getByText("No supplies predicted")).toBeTruthy();
    act(() => setPlanningResources({ ...series }));
    expect(screen.getByRole("columnheader", { name: "Viability" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "Food" })).toBeTruthy();
    expect(screen.getByText("6 of 10 units")).toBeTruthy();
    expect(screen.getByText(/projected/)).toBeTruthy();
    expect(screen.queryByRole("rowheader", { name: "Crew lost" })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("ends the table with one row for the earliest moment the crew is lost", async () => {
    await mount();
    act(() =>
      setPlanningResources({
        ...series,
        marks: [
          ...series.marks,
          { ut: 1900, label: "The crew is gone (Oxygen)", condition: "out.Oxygen", consequence: true, tone: "no-go", projected: true },
          { ut: 1700, label: "The crew is gone (Food)", condition: "out.Food", consequence: true, tone: "no-go", projected: true },
        ],
      }),
    );
    expect(screen.getAllByRole("rowheader", { name: "Crew lost" })).toHaveLength(1);
    const supplies = screen.getByRole("table", {
      name: "Supplies through the predicted flight",
    });
    expect(supplies.querySelectorAll("tr")[supplies.querySelectorAll("tr").length - 1].textContent).toContain("11min\u00a040s");
  });

  it("takes the crew lost from the failure marks only, not from a warning on the way or a breakdown that comes sooner", async () => {
    await mount();
    act(() =>
      setPlanningResources({
        ...series,
        marks: [
          ...series.marks,
          { ut: 1100, label: "Crew warning", condition: "out.Food", consequence: true, tone: "caution" },
          { ut: 1200, label: "Stress at its limit", condition: "stress", consequence: true, tone: "caution" },
          { ut: 1700, label: "Crew lost", condition: "out.Food", consequence: true, tone: "no-go" },
        ],
      }),
    );
    const supplies = screen.getByRole("table", {
      name: "Supplies through the predicted flight",
    });
    const rows = supplies.querySelectorAll("tr");
    expect(rows[rows.length - 1].textContent).toContain("11min\u00a040s");
    expect(crewLostAt({ ...series, marks: [] })).toBeUndefined();
  });

  it("reads a supply's moment from the mark's fields, so rewording a label changes nothing", () => {
    const reworded = {
      ...series,
      marks: [
        { ut: 1500, label: "Supply exhausted", condition: "out.Food", projected: false },
      ],
    };
    expect(supplyRows(reworded, SUPPLIES).find((r) => r.resource === "Food")).toMatchObject({ runsOutAt: 500, projected: false });
  });

  describe("a moment after a store that feeds the crew is not known", () => {
    const FEEDERS = new Set(["Food", "ElectricCharge", "WasteAtmosphere"]);
    const crew = (extra: object[]) =>
      ({
        ...series,
        marks: [
          ...series.marks,
          { ut: 1400, label: "Crew warning, no Food for eating", consequence: true, tone: "caution", latestUt: 1500 },
          { ut: 1700, label: "Crew lost, no Food for eating", consequence: true, tone: "no-go" },
          ...extra,
        ],
      }) as unknown as typeof series;
    const unknownAt = (resource: string, ut: number) => ({
      ut,
      label: `${resource} not known`,
      condition: `unknown.${resource}`,
      tone: "caution",
    });

    it("is the latest it can be, on the crew lost row and on each crew row, where any store feeding the crew is not known before it", () => {
      const marked = crew([unknownAt("ElectricCharge", 1000)]);
      expect(crewLostAt(marked, FEEDERS)).toMatchObject({ runsOutAt: 700, atLatest: true });
      expect(crewMarks(marked, FEEDERS).map((m) => m.atLatest)).toEqual([true, true]);
    });

    it("is not given to a mark only some flights reach, which is read at its earliest", () => {
      const marked = {
        ...series,
        marks: [
          ...series.marks,
          unknownAt("ElectricCharge", 1000),
          { ut: 1700, label: "Crew lost, no Food for eating", consequence: true, tone: "no-go", possible: true, latestUt: 1900 },
        ],
      } as unknown as typeof series;
      expect(crewLostAt(marked, FEEDERS)).toMatchObject({ runsOutAt: 700 });
      expect(crewLostAt(marked, FEEDERS)?.atLatest).toBeUndefined();
      expect(crewLostAt(marked, FEEDERS)?.runsOutLatestAt).toBeUndefined();
      expect(crewMarks(marked, FEEDERS)).toEqual([
        { label: "Crew lost, no Food for eating", at: 700 },
      ]);
    });

    it("is a plain figure where the unknown store comes after it, or does not feed the crew", () => {
      const after = crew([unknownAt("ElectricCharge", 1800)]);
      expect(crewLostAt(after, FEEDERS)?.atLatest).toBeUndefined();
      expect(crewMarks(after, FEEDERS).some((m) => m.atLatest)).toBe(false);
      const output = crew([unknownAt("CarbonDioxide", 1000)]);
      expect(crewLostAt(output, FEEDERS)?.atLatest).toBeUndefined();
      expect(crewMarks(output, FEEDERS).some((m) => m.atLatest)).toBe(false);
      expect(crewLostAt(crew([unknownAt("ElectricCharge", 1000)]))?.atLatest).toBeUndefined();
    });

    it("reads 'at the latest' in both tables, and reads a plain figure without the unknown store", async () => {
      const fixture = setupStreamFixture({ pinnedUt: 1000 });
      render(
        <fixture.Provider>
          <SuppliesSection />
        </fixture.Provider>,
      );
      act(() =>
        fixture.emit("kerbalism.profile", {
          ...PROFILE,
          rules: [{ name: "eating", input: "Food" }],
          processes: [{ name: "scrubber", inputs: { ElectricCharge: 0.01, WasteAtmosphere: 0.1 } }],
        }),
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      act(() => setPlanningResources(crew([unknownAt("ElectricCharge", 1000)])));
      expect(screen.getAllByText("11min 40s at the latest").length).toBe(2);
      expect(screen.getByText("8min 20s at the latest")).toBeTruthy();
      act(() => setPlanningResources(crew([])));
      expect(screen.queryByText(/at the latest/)).toBeNull();
      expect(screen.getAllByText("11min 40s").length).toBe(2);
    });
  });

  describe("the crew's marks", () => {
    const crewSeries = {
      ...series,
      marks: [
        ...series.marks,
        { ut: 1400, label: "Crew in danger, no Water for drinking", condition: "out.Water", consequence: true },
        { ut: 1250, label: "Crew warning, no Water for drinking", condition: "out.Water", consequence: true },
        { ut: 1600, label: "Crew lost, no Water for drinking", condition: "out.Water", consequence: true, latestUt: 1640, projected: true },
      ],
    };

    it("lists every consequence mark in time order, seconds after the flight starts, with the latest bound where there is one", () => {
      expect(crewMarks(crewSeries)).toEqual([
        { label: "Crew warning, no Water for drinking", at: 250 },
        { label: "Crew in danger, no Water for drinking", at: 400 },
        { label: "Crew lost, no Water for drinking", at: 600, latestAt: 640 },
      ]);
    });

    it("draws a range as its two ends, and names the crew an average in the editor", async () => {
      const fixture = setupStreamFixture({ pinnedUt: 1000 });
      render(
        <fixture.Provider>
          <SuppliesSection />
        </fixture.Provider>,
      );
      act(() => fixture.emit("kerbalism.profile", PROFILE));
      act(() => setPlanningResources({ ...crewSeries }));
      const table = screen.getByRole("table", {
        name: "Crew through the predicted flight, taken as an average",
      });
      expect(
        within(table).getByRole("columnheader", { name: "Crew (average)" }),
      ).toBeTruthy();
      expect(table.textContent).toContain("Crew warning, no Water for drinking");
      expect(table.textContent).toMatch(/10min.*–.*10min 40s/);
    });

    it("says nothing of an average in flight, where each kerbal has their own", async () => {
      const fixture = setupStreamFixture({ pinnedUt: 1000 });
      render(
        <fixture.Provider>
          <SuppliesSection />
        </fixture.Provider>,
      );
      act(() => fixture.emit("kerbalism.editorPlan", { scene: "flight" }));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      act(() => setPlanningResources({ ...crewSeries }));
      const table = screen.getByRole("table", {
        name: "Crew through the predicted flight",
      });
      expect(
        within(table).getByRole("columnheader", { name: "Crew" }),
      ).toBeTruthy();
      expect(within(table).queryByText("Crew (average)")).toBeNull();
    });
  });

  it("names each resource as the game shows it and gives every amount its unit, charge in EC and the rest in units", async () => {
    const fixture = setupStreamFixture({ pinnedUt: 1000 });
    render(
      <fixture.Provider>
        <SuppliesSection />
      </fixture.Provider>,
    );
    act(() =>
      fixture.emit("kerbalism.profile", {
        name: "Default",
        resources: {
          ...PROFILE.resources,
          ElectricCharge: { displayName: "Electric Charge", isSupply: false },
        },
      }),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    act(() => setPlanningResources({ ...series }));
    expect(screen.getByRole("rowheader", { name: "Electric Charge" })).toBeTruthy();
    expect(screen.queryByRole("rowheader", { name: "ElectricCharge" })).toBeNull();
    expect(screen.getByText("20 of 100 EC")).toBeTruthy();
    expect(screen.getByText("6 of 10 units")).toBeTruthy();
  });

  it("keeps a small nonzero amount visible where it would round to zero", async () => {
    await mount();
    act(() =>
      setPlanningResources({
        samples: [
          { ut: 0, amounts: { Water: { current: 1, max: 1 } } },
          { ut: 10, amounts: { Water: { current: 0.04, max: 1 } } },
        ],
        marks: [],
      }),
    );
    expect(screen.queryByText("0 of 1 units")).toBeNull();
    expect(screen.getByText("0.04 of 1 units")).toBeTruthy();
  });

  it("lists only what the profile declares as a supply, and charge, leaving out a waste the model also changes", async () => {
    const withWaste = {
      ...series,
      samples: series.samples.map((s, i) => ({
        ...s,
        amounts: {
          ...s.amounts,
          WasteWater: { current: i === 0 ? 0 : 5, max: 15 },
        },
      })),
    };
    expect(supplyRows(withWaste, SUPPLIES).map((r) => r.resource)).toEqual([
      "ElectricCharge",
      "Food",
    ]);
    await mount();
    act(() => setPlanningResources(withWaste));
    expect(screen.getByRole("rowheader", { name: "Food" })).toBeTruthy();
    expect(screen.queryByRole("rowheader", { name: "WasteWater" })).toBeNull();
  });

  it("lists no supply until the profile has been read", () => {
    const fixture = setupStreamFixture({ pinnedUt: 1000 });
    render(
      <fixture.Provider>
        <SuppliesSection />
      </fixture.Provider>,
    );
    act(() => setPlanningResources({ ...series }));
    expect(screen.getByText("No supplies predicted")).toBeTruthy();
  });
});
