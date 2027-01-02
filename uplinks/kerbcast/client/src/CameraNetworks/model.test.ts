import { describe, expect, it } from "vitest";
import { NetworkNameMatch } from "@ksp-gonogo/kerbcast";
import { rebaseDraft, ruleLabel } from "./model.js";

const base = { name: "Relays", watch: null, members: ["a", "b"], rule: null };

describe("rebaseDraft", () => {
  it("takes the newer version where the operator changed nothing", () => {
    const newer = { name: "Relays 2", watch: 7, members: ["a", "c"], rule: null };
    expect(rebaseDraft(base, base, newer)).toEqual(newer);
  });

  it("keeps each thing the operator changed", () => {
    const draft = { name: "Mine", watch: 9, members: ["b", "d"], rule: null };
    const newer = { name: "Relays 2", watch: 7, members: ["a", "b", "c"], rule: null };
    expect(rebaseDraft(draft, base, newer)).toEqual({ name: "Mine", watch: 9, members: ["b", "c", "d"], rule: null });
  });
});

describe("ruleLabel", () => {
  const name = { match: NetworkNameMatch.StartsWith, text: "Duna" };
  it.each([
    [{ relayAntenna: true, name }, 'any craft with a relay antenna, name starts with "Duna"'],
    [{ relayAntenna: false }, "any craft without a relay antenna"],
    [{ name }, 'any craft, name starts with "Duna"'],
    [{ vesselTypes: ["Probe"], name }, 'probes, name starts with "Duna"'],
    [{ vesselTypes: ["Relay", "Probe"], relayAntenna: true }, "relays or probes with a relay antenna"],
    [{ vesselTypes: ["EVA", "SpaceObject", "Unknown"] }, "kerbals, asteroids or craft of unknown type"],
  ])("reads %o as a sentence", (rule, words) => {
    expect(ruleLabel(rule)).toBe(words);
  });
});
