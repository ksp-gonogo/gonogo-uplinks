import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { value } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { buildAvionicsModel, RP1_AVIONICS_MODEL } from "./model.js";

type Read = TopicPayload<"rp1.editorAvionics">;
type Unit = NonNullable<Read["units"]>[number];

const unit = (over: Partial<Unit> = {}): Unit => ({
  partId: "100",
  massLimit: value("t", 4.5),
  enabledPower: value("kW", 0.04),
  disabledPower: value("kW", 0.01),
  toggleable: false,
  interplanetary: true,
  allowsAxial: true,
  crewed: false,
  systemEnabled: true,
  dead: false,
  ...over,
});

const read = (over: Partial<Read> = {}): Read => ({
  nearBody: "Earth",
  nearAltitude: value("m", 280_000),
  units: [unit()],
  commandPartIds: [],
  unknownCommandPartIds: [],
  ...over,
});

const model = (r: Read | undefined) =>
  buildAvionicsModel({ "rp1.editorAvionics": r });

describe("RP-1's model of a craft in the editor", () => {
  it("is none before the craft has been read, and for a craft with no avionics and no command part", () => {
    expect(model(undefined)).toBeNull();
    expect(model(read({ units: [], commandPartIds: [] }))).toBeNull();
  });

  it("is the one model under its own id", () => {
    expect(model(read())?.id).toBe(RP1_AVIONICS_MODEL);
  });

  describe("the control rule", () => {
    const rule = (r: Read) => model(r)?.controlRules?.[0];

    it("gives each unit the mass it controls, in tonnes, and whether it keeps forward and reverse", () => {
      expect(rule(read())?.units).toEqual([
        { partId: "100", massLimit: 4.5, allowsAxial: true },
      ]);
      expect(
        rule(read({ units: [unit({ allowsAxial: false })] }))?.units[0],
      ).not.toHaveProperty("allowsAxial");
    });

    it("keeps a unit that is rated interplanetary out of the near range", () => {
      expect(rule(read())?.units[0]).not.toHaveProperty("within");
    });

    it("holds a unit that is not rated interplanetary to the home world below the range", () => {
      expect(
        rule(read({ units: [unit({ interplanetary: false })] }))?.units[0]
          .within,
      ).toEqual({ body: "Earth", altitude: 280_000 });
    });

    it("cannot hold a unit to a range it was not told, and says where it works is not known", () => {
      const r = read({
        units: [unit({ interplanetary: false })],
        nearBody: null,
        nearAltitude: null,
      });
      expect(rule(r)?.units[0]).not.toHaveProperty("within");
      expect(model(r)?.gaps).toContainEqual({
        id: "rp1.avionics.range-not-known",
        label: "Where the avionics stop working is not known, as the home world's range was not read",
      });
    });

    it("says where a unit works is not known when its rating was not read", () => {
      const r = read({ units: [unit({ interplanetary: null })] });
      expect(model(r)?.gaps?.map((g) => g.id)).toEqual([
        "rp1.avionics.range-not-known",
      ]);
      expect(model(read())?.gaps).toBeUndefined();
    });

    it("adds the units on one part, and keeps only the interplanetary ones beyond the near range", () => {
      expect(
        rule(
          read({
            units: [
              unit({ massLimit: value("t", 2) }),
              unit({ massLimit: value("t", 3), interplanetary: false }),
            ],
          }),
        )?.units,
      ).toEqual([
        {
          partId: "100",
          massLimit: 5,
          within: { body: "Earth", altitude: 280_000 },
          allowsAxial: true,
        },
        { partId: "100", massLimit: 2, allowsAxial: true },
      ]);
    });

    it("leaves a dead unit out of the mass its part controls", () => {
      expect(
        rule(
          read({
            units: [
              unit({ massLimit: value("t", 2) }),
              unit({ massLimit: null, dead: true, allowsAxial: false }),
            ],
          }),
        )?.units,
      ).toEqual([{ partId: "100", massLimit: 2, allowsAxial: true }]);
    });

    it("says whether a command part controls is not known when its crew was not read", () => {
      const r = read({ unknownCommandPartIds: ["7"] });
      expect(rule(r)?.unlimitedBy).toBeUndefined();
      expect(model(r)?.gaps?.map((g) => g.id)).toEqual([
        "rp1.avionics.command-not-known",
      ]);
    });

    it("lets the command parts that carry no avionics control at any mass", () => {
      expect(rule(read({ commandPartIds: ["7"] }))?.unlimitedBy).toEqual(["7"]);
      expect(rule(read())?.unlimitedBy).toBeUndefined();
    });

    it("needs charge for a unit to work", () => {
      expect(rule(read())?.needs).toBe("ElectricCharge");
    });

    it("leaves only full and cut for the throttle while the craft is not controlled, as RP-1's lock does, and says so in the band", () => {
      expect(rule(read())?.fullOrCutThrottle).toBe(true);
      expect(rule(read())?.words.fullOrCut).toBe("throttle full or cut only");
    });

    it("leaves a unit with no rating out of the mass it controls rather than reading it as none", () => {
      expect(
        rule(read({ units: [unit({ massLimit: null })] }))?.units[0],
      ).toEqual({ partId: "100", allowsAxial: true });
    });

    it("names no body when the game's was not read, and has no mark to show", () => {
      const words = rule(
        read({ nearBody: null, nearAltitude: null }),
      )?.words;
      expect(words?.outOfRange).toBe("avionics only work near the home world");
      expect(words).not.toHaveProperty("leavesRange");
    });

    it("names the body the range is about in the words for it", () => {
      expect(rule(read({ nearBody: "Kerbin" }))?.words).toMatchObject({
        outOfRange: "avionics only work near Kerbin",
        leavesRange: "Leaves the near-Kerbin avionics range",
      });
    });
  });

  describe("the draw", () => {
    const rates = (r: Read) => model(r)?.resources ?? [];

    it("takes each unit's enabled power from electric charge, a second, at every step", () => {
      expect(rates(read())).toEqual([
        { partId: "100", resource: "ElectricCharge", perSecond: -0.04 },
      ]);
    });

    it("draws a switchable unit with no crew at its enabled power off rails and its disabled power on rails", () => {
      expect(rates(read({ units: [unit({ toggleable: true })] }))).toEqual([
        {
          partId: "100",
          resource: "ElectricCharge",
          perSecond: -0.04,
          when: { kind: "off-rails" },
        },
        {
          partId: "100",
          resource: "ElectricCharge",
          perSecond: -0.01,
          when: { kind: "on-rails" },
        },
      ]);
    });

    it("keeps a crewed unit at its enabled power on rails too", () => {
      expect(
        rates(read({ units: [unit({ toggleable: true, crewed: true })] })),
      ).toEqual([
        { partId: "100", resource: "ElectricCharge", perSecond: -0.04 },
      ]);
    });

    it("keeps a unit that cannot be switched off at its enabled power on rails", () => {
      expect(
        rates(read({ units: [unit({ toggleable: false })] })),
      ).toHaveLength(1);
    });

    it("does not take an unread disabled power as free", () => {
      expect(
        rates(
          read({ units: [unit({ toggleable: true, disabledPower: null })] }),
        ),
      ).toEqual([
        { partId: "100", resource: "ElectricCharge", perSecond: -0.04 },
      ]);
    });

    it("draws a switched-off unit with no crew at its disabled power throughout", () => {
      expect(
        rates(read({ units: [unit({ systemEnabled: false })] })),
      ).toEqual([
        { partId: "100", resource: "ElectricCharge", perSecond: -0.01 },
      ]);
    });

    it("keeps a switched-off unit at its enabled power while its part is crewed", () => {
      expect(
        rates(read({ units: [unit({ systemEnabled: false, crewed: true })] })),
      ).toEqual([
        { partId: "100", resource: "ElectricCharge", perSecond: -0.04 },
      ]);
    });

    it("draws nothing for a dead unit", () => {
      expect(rates(read({ units: [unit({ dead: true })] }))).toEqual([]);
    });

    it("takes the enabled draw on rails and names the gap when the crew was not read", () => {
      const r = read({ units: [unit({ toggleable: true, crewed: null })] });
      expect(rates(r)).toEqual([
        { partId: "100", resource: "ElectricCharge", perSecond: -0.04 },
      ]);
      expect(model(r)?.gaps?.map((g) => g.id)).toEqual([
        "rp1.avionics.draw-not-known",
      ]);
    });

    it("draws nothing for a unit that asks nothing", () => {
      expect(
        rates(read({ units: [unit({ enabledPower: value("kW", 0) })] })),
      ).toEqual([]);
    });
  });
});
