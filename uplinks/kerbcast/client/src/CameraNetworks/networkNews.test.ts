import { describe, expect, it } from "vitest";
import type { KerbcastNetworkMember } from "../__generated__/contract.js";
import { type NetworksReading, networkNews } from "./networkNews.js";

const relay = (state: string, onAir = false): KerbcastNetworkMember => ({
  siteKey: "vessel:202",
  craftId: 202,
  state,
  onAir,
});
const base = (state: string, onAir = false): KerbcastNetworkMember => ({
  siteKey: "Duna Base",
  state,
  onAir,
});
const reading = (ut: number, ...members: KerbcastNetworkMember[]): NetworksReading => ({
  ut,
  networks: [{ cameraId: 7, members }],
});

/* A viewer 240 s from home, with the relay 5 s and the ground station 60 s from home. */
const holdOf = (siteKey: string) => (siteKey === "Duna Base" ? 300 : 245);
const newsAt = (readings: NetworksReading[], nowUt: number, hold = holdOf as typeof holdOf | (() => null)) =>
  networkNews(readings, 7, nowUt, hold);
const states = (readings: NetworksReading[], nowUt: number) =>
  newsAt(readings, nowUt)?.members.map((m) => m.state);

describe("networkNews", () => {
  const cut = [
    reading(0, relay("tooFar"), base("ok", true)),
    reading(1000, relay("ok", true), base("belowHorizon")),
  ];

  it("shows each member's state only once its own news has arrived", () => {
    expect(states(cut, 1244)).toEqual(["tooFar", "ok"]);
    expect(states(cut, 1245)).toEqual(["ok", "ok"]);
    expect(states(cut, 1300)).toEqual(["ok", "belowHorizon"]);
  });

  const onAir = (readings: NetworksReading[], nowUt: number) =>
    newsAt(readings, nowUt)
      ?.members.filter((m) => m.onAir)
      .map((m) => m.siteKey);

  it("keeps a farther member on air until all it sent has been shown", () => {
    expect(onAir(cut, 1299)).toEqual(["Duna Base"]);
    expect(onAir(cut, 1300)).toEqual(["vessel:202"]);
  });

  it("keeps a nearer member on air while its last picture waits for the farther one's first", () => {
    const farther = [
      reading(0, relay("ok", true), base("tooFar")),
      reading(1000, relay("tooFar"), base("ok", true)),
    ];
    expect(onAir(farther, 1299)).toEqual(["vessel:202"]);
    expect(onAir(farther, 1300)).toEqual(["Duna Base"]);
  });

  it("names no member on air before its first picture has arrived", () => {
    expect(onAir([reading(1000, relay("ok", true), base("ok"))], 1244)).toEqual([]);
  });

  it("gives the delay from the viewer to the member on air", () => {
    expect(newsAt(cut, 1299)?.delaySeconds).toBe(300);
    expect(newsAt(cut, 1300)?.delaySeconds).toBe(245);
  });

  it("says a craft never heard from has no path", () => {
    expect(newsAt([reading(0, relay("noPath"))], 10, () => null)?.members[0].state).toBe("noPath");
  });

  it("claims nothing of a member no path is known to", () => {
    const news = newsAt(cut, 5000, () => null);
    expect(news?.members.every((m) => m.state === undefined && !m.onAir)).toBe(true);
    expect(news?.delaySeconds).toBeNull();
  });

  it("knows nothing of a network that is not running", () => {
    expect(networkNews(cut, 8, 5000, holdOf)).toBeUndefined();
  });
});
