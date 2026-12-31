import { describe, expect, it } from "vitest";
import { rebaseDraft } from "./model.js";

const base = { name: "Relays", watch: null, members: ["a", "b"] };

describe("rebaseDraft", () => {
  it("takes the newer version where the operator changed nothing", () => {
    const newer = { name: "Relays 2", watch: 7, members: ["a", "c"] };
    expect(rebaseDraft(base, base, newer)).toEqual(newer);
  });

  it("keeps each thing the operator changed", () => {
    const draft = { name: "Mine", watch: 9, members: ["b", "d"] };
    const newer = { name: "Relays 2", watch: 7, members: ["a", "b", "c"] };
    expect(rebaseDraft(draft, base, newer)).toEqual({ name: "Mine", watch: 9, members: ["b", "c", "d"] });
  });
});
