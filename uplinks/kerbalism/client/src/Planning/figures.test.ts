import { getContributionsForSlot } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import "./figures";

const entriesOf = (slot: "flight-plan.plan-figures" | "flight-plan.step-figures") =>
  getContributionsForSlot(slot)
    .filter((c) => c.id.startsWith("kerbalism"))
    .flatMap((c) => c.compute({}) ?? []);

describe("the supplies figure Kerbalism adds to the Flight Plan", () => {
  it("draws what is left of each supply as a share of what the craft holds, in the Resources tab", () => {
    const [entry] = entriesOf("flight-plan.plan-figures") as {
      category: string;
      subject: string;
      unit: string;
      source: string;
      series: {
        id: string;
        derive: { op: string; inputs: { field: string }[]; scale: number };
      }[];
    }[];
    expect(entry).toMatchObject({
      category: "Resources",
      subject: "supplies",
      unit: "%",
      source: "Kerbalism",
    });
    expect(entry.series.map((s) => s.id)).toEqual(["food", "water", "oxygen"]);
    expect(entry.series[0].derive).toMatchObject({
      op: "ratio",
      scale: 100,
      inputs: [
        { field: "resources.Food.current" },
        { field: "resources.Food.max" },
      ],
    });
  });

  it("adds the same figure to every step, and adds no charge line since core draws one", () => {
    const [entry] = entriesOf("flight-plan.step-figures") as {
      step: string;
      series: { label: string }[];
    }[];
    expect(entry.step).toBe("*");
    expect(entry.series.map((s) => s.label)).not.toContain("ElectricCharge");
  });

  it("names the Kerbalism Domain on both slots, so a craft without Kerbalism draws neither", () => {
    for (const slot of [
      "flight-plan.plan-figures",
      "flight-plan.step-figures",
    ] as const) {
      const mine = getContributionsForSlot(slot).filter((c) =>
        c.id.startsWith("kerbalism"),
      );
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every((c) => c.requires === "kerbalism")).toBe(true);
    }
  });
});
