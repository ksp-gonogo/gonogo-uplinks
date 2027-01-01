import type { NetworkDefinition } from "@ksp-gonogo/kerbcast";
import { describe, expect, it } from "vitest";
import { DeletedNetworks } from "./deletedNetworks.js";

const network = (networkId: string, flightId?: number) =>
  ({ networkId, name: networkId, flightId, vantages: [] }) as NetworkDefinition;

function listed() {
  const networks = new DeletedNetworks();
  networks.note([network("a", 1), network("b", 2)], true, 0);
  return networks;
}

describe("which networks have been deleted", () => {
  it("is the one a later list no longer names", () => {
    const networks = listed();
    networks.note([network("b", 2)], true, 0);
    expect(networks.has(1)).toBe(true);
    expect(networks.has(2)).toBe(false);
  });

  it("is none before a list has arrived", () => {
    const networks = new DeletedNetworks();
    networks.note([], true, 0);
    expect(networks.has(1)).toBe(false);
  });

  it("is none where the list is cut short, or does not say it is whole", () => {
    const networks = listed();
    networks.note([], true, 1);
    networks.note([], null, 0);
    expect(networks.has(1)).toBe(false);
  });

  it("is none across a load or a new connection", () => {
    const loaded = listed();
    loaded.note([], false, 0);
    loaded.note([], true, 0);
    expect(loaded.has(1)).toBe(false);

    const reconnected = listed();
    reconnected.forgetListed();
    reconnected.note([], true, 0);
    expect(reconnected.has(1)).toBe(false);
  });

  it("is not a network that has lost only its camera, or changed its name", () => {
    const networks = listed();
    networks.note([network("a"), { ...network("b", 2), name: "renamed" }], true, 0);
    expect(networks.has(1)).toBe(false);
    expect(networks.has(2)).toBe(false);
  });

  it("stays deleted on a new connection, until it is listed again", () => {
    const networks = listed();
    networks.note([network("b", 2)], true, 0);
    networks.forgetListed();
    networks.note([network("b", 2)], true, 0);
    expect(networks.has(1)).toBe(true);
    networks.note([network("a", 1), network("b", 2)], true, 0);
    expect(networks.has(1)).toBe(false);
  });
});
