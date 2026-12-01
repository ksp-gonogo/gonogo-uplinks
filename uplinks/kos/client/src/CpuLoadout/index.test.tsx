import { act, render, screen, TelemetryProvider, waitFor, within } from "@ksp-gonogo/sitrep-sdk/testing";
import { expectNoA11yViolations } from "@ksp-gonogo/ui-kit/testing";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import { CpuLoadout } from "./index.js";

const CX = "CX-4181 Scriptable Control System";
const KR = "KR-2042 b Scriptable Control System";

/* The section with a craft of two CPUs in the VAB, one of them with no name tag. */
function renderSection({ archiveRead = true } = {}) {
  const fake = FakeKosUplink.install();
  fake.setCpus([]);
  const { archive } = fake;
  archive.folders.add("boot");
  archive.folders.add("lib");
  archive.disk.set("boot/start.ks", 'RUNPATH("launch.ks").\n');
  archive.disk.set("launch.ks", "PRINT 1.\n");
  archive.disk.set("lib/staging.ks", "PRINT 2.\n");
  archive.disk.set("lib/telemetry.ks", "x".repeat(6000));
  archive.folders.add(".git");
  archive.disk.set(".git/config.txt", "core\n");
  archive.disk.set("launch.ks.ver", "3\n");
  archive.disk.set("flight.log", "T+0 lift-off\n");
  archive.disk.set("lib/.stversions.txt", "x\n");
  fake.setLoadout([
    { partId: "1", part: CX, tag: "flight", bootFile: null, capacity: 10000, files: [] },
    { partId: "2", part: KR, tag: null, bootFile: null, capacity: 5000, files: [] },
  ]);
  const reportStatus = vi.fn();
  const view = render(
    <TelemetryProvider client={fake.client}>
      <CpuLoadout reportStatus={reportStatus} />
    </TelemetryProvider>,
  );
  if (archiveRead) act(() => archive.publishFiles());
  return { fake, reportStatus, ...view };
}

const card = (name: string) => screen.getByRole("region", { name });

afterEach(() => FakeKosUplink.uninstall());

function renderBare(fake: FakeKosUplink) {
  return render(
    <TelemetryProvider client={fake.client}>
      <CpuLoadout reportStatus={vi.fn()} />
    </TelemetryProvider>,
  );
}

describe("kOS CPUs tab before and outside the editor", () => {
  it("waits for the game before the mod has answered", async () => {
    const fake = FakeKosUplink.install();
    renderBare(fake);
    expect(await screen.findByText("Waiting for the game")).toBeTruthy();
    expect(screen.queryByText("No kOS CPU on the craft")).toBeNull();
  });

  it("says there is no CPU only once the editor's craft is heard to have none", async () => {
    const fake = FakeKosUplink.install();
    renderBare(fake);
    act(() => fake.transport.emit("spaceCenter.scene", { scene: "Editor" }));
    act(() => fake.transport.emit("kos.loadout", []));
    expect(await screen.findByText("No kOS CPU on the craft")).toBeTruthy();
  });

  it("lists the CPUs of a craft in the editor", async () => {
    const fake = FakeKosUplink.install();
    renderBare(fake);
    fake.setLoadout([{ partId: "1", part: CX, tag: "flight", bootFile: null, capacity: 10000, files: [] }]);
    expect(await screen.findByRole("region", { name: `flight, ${CX}` })).toBeTruthy();
  });

  it("says the tab is shown in the editor while the craft is in flight", async () => {
    const fake = FakeKosUplink.install();
    renderBare(fake);
    fake.setLoadout([{ partId: "1", part: CX, tag: "flight", bootFile: null, capacity: 10000, files: [], inFlight: true }]);
    expect(await screen.findByText("Shown while the craft is in the VAB or SPH")).toBeTruthy();
    expect(screen.queryByText("No kOS CPU on the craft")).toBeNull();
  });
});

describe("kOS CPUs in the Planning pane", () => {
  it("lists the craft's CPUs by name tag and the game's part name, with their drives", async () => {
    const { container } = renderSection();
    expect(await screen.findByRole("region", { name: `flight, ${CX}` })).toBeTruthy();
    const untagged = card(`No name tag, ${KR}`);
    expect(untagged.textContent).toContain("0 of 5000 bytes");
    expect(untagged.textContent).toContain("No files at launch");
    await expectNoA11yViolations(container);
  });

  it("adds a file from the Archive, found by searching, and lists it under the CPU", async () => {
    const { fake } = renderSection();
    const flight = await screen.findByRole("region", { name: `flight, ${CX}` });
    await userEvent.click(within(flight).getByRole("button", { name: "Add file" }));
    const picker = within(flight).getByRole("group", { name: "Add a file to flight" });
    await userEvent.type(within(picker).getByRole("searchbox", { name: "Search the Archive" }), "stag");

    const tree = within(picker).getByRole("tree", { name: "Archive" });
    expect(
      within(tree)
        .getAllByRole("treeitem")
        .map((t) => t.textContent),
    ).toEqual(["lib/", "staging.ks"]);
    await userEvent.click(within(tree).getByRole("treeitem", { name: "staging.ks" }));

    await waitFor(() => expect(fake.loadout[0]?.files).toEqual(["lib/staging.ks"]));
    const list = await within(flight).findByRole("list", { name: "Files on flight at launch" });
    expect(list.textContent).toContain("lib/staging.ks");
    expect(within(flight).queryByRole("group", { name: "Add a file to flight" })).toBeNull();
  });

  it("offers only the files a CPU can run, as the kOS script step's file picker does", async () => {
    renderSection();
    const flight = await screen.findByRole("region", { name: `flight, ${CX}` });
    await userEvent.click(within(flight).getByRole("button", { name: "Add file" }));
    const picker = within(flight).getByRole("group", { name: "Add a file to flight" });
    const names = within(within(picker).getByRole("tree", { name: "Archive" }))
      .getAllByRole("treeitem")
      .map((t) => t.textContent);
    expect(names).toContain("launch.ks");
    expect(names).not.toContain("launch.ks.ver");
    expect(names).not.toContain("flight.log");
  });

  it("makes one of a CPU's files its boot file, and removing that file clears it", async () => {
    const { fake } = renderSection();
    act(() =>
      fake.setLoadout([
        { partId: "1", part: CX, tag: "flight", bootFile: null, capacity: 10000, files: ["launch.ks", "boot/start.ks"] },
        { partId: "2", part: KR, tag: null, bootFile: null, capacity: 5000, files: [] },
      ]),
    );
    const flight = await screen.findByRole("region", { name: `flight, ${CX}` });
    const rows = () => within(within(flight).getByRole("list")).getAllByRole("listitem");
    await userEvent.click(within(flight).getByRole("button", { name: "Make boot file: boot/start.ks" }));

    await waitFor(() => expect(fake.loadout[0]?.bootFile).toBe("boot/start.ks"));
    await waitFor(() => expect(rows()[0]?.textContent).toContain("boot/start.ksboot file"));
    expect(within(flight).getAllByRole("button", { name: /^Make boot file: / }).map((b) => b.getAttribute("aria-label"))).toEqual([
      "Make boot file: launch.ks",
    ]);

    await userEvent.click(within(flight).getByRole("button", { name: "Remove boot/start.ks from flight" }));
    await waitFor(() => expect(fake.loadout[0]?.bootFile).toBeNull());
    await waitFor(() => expect(fake.loadout[0]?.files).toEqual(["launch.ks"]));
  });

  it("says on the CPU when its files are larger than its drive, and gives the pane the state", async () => {
    const { fake, reportStatus } = renderSection();
    act(() =>
      fake.setLoadout([
        { partId: "1", part: CX, tag: "flight", bootFile: null, capacity: 10000, files: [] },
        { partId: "2", part: KR, tag: null, bootFile: null, capacity: 5000, files: ["lib/telemetry.ks"] },
      ]),
    );
    const untagged = await screen.findByRole("region", { name: `No name tag, ${KR}` });
    await waitFor(() => expect(untagged.textContent).toContain("6000 of 5000 bytesdoes not fit"));
    expect(reportStatus).toHaveBeenLastCalledWith({ label: "Files do not fit", tone: "caution" });
  });

  it("says the bytes are not known, never nought, before the Archive has given the files' sizes", async () => {
    const { fake, reportStatus } = renderSection({ archiveRead: false });
    act(() => fake.setLoadout([{ partId: "1", part: CX, tag: "flight", bootFile: null, capacity: 10000, files: ["launch.ks"] }]));

    const flight = await screen.findByRole("region", { name: `flight, ${CX}` });

    await waitFor(() => expect(flight.textContent).toContain("Size not known, drive 10000 bytes"));
    expect(flight.textContent).not.toContain("0 of 10000 bytes");
    expect(reportStatus).toHaveBeenLastCalledWith(undefined);
  });

  it("still says a drive is too small when the sizes it has already exceed it, with another not known", async () => {
    const { fake, reportStatus } = renderSection();
    act(() =>
      fake.setLoadout([
        { partId: "2", part: KR, tag: null, bootFile: null, capacity: 5000, files: ["lib/telemetry.ks", "gone.ks"] },
      ]),
    );

    const untagged = await screen.findByRole("region", { name: `No name tag, ${KR}` });

    await waitFor(() => expect(untagged.textContent).toContain("Size not known, drive 5000 bytesdoes not fit"));
    expect(reportStatus).toHaveBeenLastCalledWith({ label: "Files do not fit", tone: "caution" });
  });

  it("leaves folders and files whose names start with a dot out of the picker", async () => {
    renderSection();
    const flight = await screen.findByRole("region", { name: `flight, ${CX}` });
    await userEvent.click(within(flight).getByRole("button", { name: "Add file" }));
    const tree = within(flight).getByRole("tree", { name: "Archive" });
    const names = within(tree).getAllByRole("treeitem").map((t) => t.textContent);
    expect(names).not.toContain(".git/");
    expect(names).not.toContain("config.txt");
    expect(names).not.toContain(".stversions.txt");
    expect(names).toContain("lib/");
  });

  it("marks a file the CPU already takes in the picker, and does not add it twice", async () => {
    const { fake } = renderSection();
    act(() =>
      fake.setLoadout([
        { partId: "1", part: CX, tag: "flight", bootFile: null, capacity: 10000, files: ["launch.ks"] },
        { partId: "2", part: KR, tag: null, bootFile: null, capacity: 5000, files: [] },
      ]),
    );
    const flight = await screen.findByRole("region", { name: `flight, ${CX}` });
    await userEvent.click(within(flight).getByRole("button", { name: "Add file" }));
    const item = within(flight).getByRole("treeitem", { name: "launch.ksadded" });
    await userEvent.click(item);
    expect(fake.loadout[0]?.files).toEqual(["launch.ks"]);
  });

  it("names a CPU from its card, sending the name tag on Enter and on leaving the field", async () => {
    const { fake } = renderSection();
    const untagged = await screen.findByRole("region", { name: `No name tag, ${KR}` });
    const field = within(untagged).getByRole("textbox", { name: "Name tag" });
    expect((field as HTMLInputElement).placeholder).toBe("No name tag");

    await userEvent.type(field, "  lander {Enter}");

    await waitFor(() => expect(fake.loadout[1]?.tag).toBe("lander"));
    const lander = await screen.findByRole("region", { name: `lander, ${KR}` });
    const named = within(lander).getByRole("textbox", { name: "Name tag" });
    expect((named as HTMLInputElement).value).toBe("lander");

    await userEvent.clear(named);
    await userEvent.tab();
    await waitFor(() => expect(fake.loadout[1]?.tag).toBeNull());
    expect(fake.transport.sentCommands.filter((c) => c.command === "kos.loadout.tag").map((c) => c.args)).toEqual([
      { partId: "2", tag: "lander" },
      { partId: "2", tag: null },
    ]);
  });

  it("sends a name tag once when Enter is followed by leaving the field before the game has echoed it", async () => {
    const { fake } = renderSection();
    const untagged = await screen.findByRole("region", { name: `No name tag, ${KR}` });
    fake.holdLoadout = true;
    const field = within(untagged).getByRole("textbox", { name: "Name tag" });
    const sent = () => fake.transport.sentCommands.filter((c) => c.command === "kos.loadout.tag").map((c) => c.args);

    await userEvent.type(field, "lander{Enter}");
    await userEvent.tab();
    expect(sent()).toEqual([{ partId: "2", tag: "lander" }]);

    // Emptied again before any echo is a change from the name on its way, so it is sent.
    await userEvent.clear(field);
    await userEvent.tab();
    expect(sent()).toEqual([
      { partId: "2", tag: "lander" },
      { partId: "2", tag: null },
    ]);
  });

  it("sends a refused name tag again when the operator asks again", async () => {
    const { fake } = renderSection();
    const untagged = await screen.findByRole("region", { name: `No name tag, ${KR}` });
    fake.refuseLoadout = true;
    const field = within(untagged).getByRole("textbox", { name: "Name tag" });

    await userEvent.type(field, "lander{Enter}");
    await screen.findByRole("alert");
    await userEvent.type(field, "{Enter}");

    await waitFor(() => expect(fake.transport.sentCommands.filter((c) => c.command === "kos.loadout.tag")).toHaveLength(2));
  });

  it("leaves out the CPUs of a craft in flight, whose files are chosen only in the editor", async () => {
    const { fake } = renderSection();
    await screen.findByRole("region", { name: `flight, ${CX}` });

    act(() => fake.setLoadout([{ partId: "1", part: CX, tag: "flight", bootFile: "boot/start.ks", capacity: 10000, files: [], inFlight: true }]));

    expect(await screen.findByText("Shown while the craft is in the VAB or SPH")).toBeTruthy();
    expect(screen.queryByRole("region", { name: `flight, ${CX}` })).toBeNull();
  });
});
