import { act, render, screen, TelemetryProvider, waitFor, within } from "@ksp-gonogo/sitrep-sdk/testing";
import { expectNoA11yViolations } from "@ksp-gonogo/ui-kit/testing";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import { CpuLoadout } from "./index.js";

const CX = "CX-4181 Scriptable Control System";
const KR = "KR-2042 b Scriptable Control System";

/* The section with a craft of two CPUs in the VAB, one of them with no name tag. */
function renderSection() {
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
  act(() => archive.publishFiles());
  return { fake, reportStatus, ...view };
}

const card = (name: string) => screen.getByRole("region", { name });

afterEach(() => FakeKosUplink.uninstall());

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
});
