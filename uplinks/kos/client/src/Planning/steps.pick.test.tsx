import { getContributionsForSlot, type PlanStepKind, type PlanStepPickActions } from "@ksp-gonogo/sitrep-sdk";
import { render, screen, waitFor } from "@ksp-gonogo/sitrep-sdk/testing";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import { COPY_AT_LAUNCH, copyQuestion, NOT_NOW } from "./copyAtLaunch.js";
import { SCRIPT_STEP } from "./pilot/kosRun.js";
import { NOT_CARRIED_FAULT } from "./steps.js";

const script = () =>
  getContributionsForSlot("flight-plan.steps")
    .flatMap((c) => (c as unknown as { compute: () => PlanStepKind[] }).compute())
    .find((k) => k.id === SCRIPT_STEP)!;

/* The dialogs a pick opened, as the step's editor would draw them, each with its title and the function that closes it. */
function editorActions() {
  const opened: { title: string; close: () => void; node: ReactNode }[] = [];
  const actions: PlanStepPickActions = {
    openDialog: (content, { title }) => {
      const entry = { title, close: () => {}, node: null as ReactNode };
      entry.close = () => {
        opened.splice(opened.indexOf(entry), 1);
      };
      entry.node = content(entry.close);
      opened.push(entry);
    },
  };
  return { opened, actions };
}

function craft() {
  const fake = FakeKosUplink.install();
  fake.setLoadout([{ partId: "1", part: "KAL9000", tag: "flight", bootFile: null, capacity: 10000, files: ["lib/staging.ks"] }]);
  return fake;
}

afterEach(() => FakeKosUplink.uninstall());

describe("picking a kOS script step's file", () => {
  it("asks to copy a file the CPU does not carry, and confirming adds it so the fault goes", async () => {
    const fake = craft();
    const { opened, actions } = editorActions();
    const file = script().inputs.file!;
    expect(file.faultFor?.({ cpu: "flight", file: "launch.ks" })).toBe(NOT_CARRIED_FAULT);

    file.onPick?.("launch.ks", { cpu: "flight", file: "launch.ks" }, actions);

    expect(opened.map((d) => d.title)).toEqual([copyQuestion("launch.ks", "flight")]);
    render(<>{opened[0]!.node}</>);
    await userEvent.click(screen.getByRole("button", { name: COPY_AT_LAUNCH }));

    await waitFor(() => expect(opened).toEqual([]));
    expect(fake.loadout[0]?.files).toEqual(["lib/staging.ks", "launch.ks"]);
    expect(file.faultFor?.({ cpu: "flight", file: "launch.ks" })).toBeUndefined();
  });

  it("shows the game's refusal in the dialog and keeps it open", async () => {
    const fake = craft();
    const { opened, actions } = editorActions();
    script().inputs.file!.onPick?.("launch.ks", { cpu: "flight", file: "launch.ks" }, actions);
    render(<>{opened[0]!.node}</>);
    fake.setLoadout([{ partId: "2", part: "KAL9000", tag: "flight", bootFile: null, capacity: 10000, files: [] }]);

    await userEvent.click(screen.getByRole("button", { name: COPY_AT_LAUNCH }));

    expect((await screen.findByRole("alert")).textContent).toBe("That CPU is no longer on the craft.");
    expect(opened).toHaveLength(1);
  });

  it("declining keeps the pick and the fault, and copies nothing", async () => {
    const fake = craft();
    const { opened, actions } = editorActions();
    const file = script().inputs.file!;
    file.onPick?.("launch.ks", { cpu: "flight", file: "launch.ks" }, actions);
    render(<>{opened[0]!.node}</>);

    await userEvent.click(screen.getByRole("button", { name: NOT_NOW }));

    expect(opened).toEqual([]);
    expect(fake.loadout[0]?.files).toEqual(["lib/staging.ks"]);
    expect(file.faultFor?.({ cpu: "flight", file: "launch.ks" })).toBe(NOT_CARRIED_FAULT);
  });

  it("asks nothing for a file the CPU carries, or while the CPU is not known", () => {
    const { opened, actions } = editorActions();
    const file = script().inputs.file!;
    file.onPick?.("launch.ks", { cpu: "flight", file: "launch.ks" }, actions);
    expect(opened).toEqual([]);
    expect(file.faultFor?.({ cpu: "flight", file: "launch.ks" })).toBeUndefined();

    craft();
    file.onPick?.("lib/staging.ks", { cpu: "flight", file: "lib/staging.ks" }, actions);
    file.onPick?.("launch.ks", { cpu: "lander", file: "launch.ks" }, actions);
    expect(opened).toEqual([]);
    expect(file.faultFor?.({ cpu: "lander", file: "launch.ks" })).toBeUndefined();
  });
});
