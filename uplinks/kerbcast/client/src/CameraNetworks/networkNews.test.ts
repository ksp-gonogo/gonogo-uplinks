import { value } from "@ksp-gonogo/sitrep-sdk";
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
  networks: [{ cameraId: 7, behindSeconds: value("s", 0), members }],
});
/* What a network drawn `behind` seconds in the past says of itself at `ut`. */
const past = (behind: number, ut: number, ...members: KerbcastNetworkMember[]): NetworksReading => ({
  ut,
  networks: [{ cameraId: 7, behindSeconds: value("s", behind), members }],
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

  describe("of a network drawn in the past", () => {
    /* A viewer at home. */
    const homeHold = (siteKey: string) => (siteKey === "Duna Base" ? 60 : 5);
    const at = (readings: NetworksReading[], nowUt: number) => networkNews(readings, 7, nowUt, homeHold);
    const airing = (readings: NetworksReading[], nowUt: number) =>
      at(readings, nowUt)?.members.find((m) => m.onAir)?.siteKey;

    it("is there as it is read, with no second wait", () => {
      const news = at([past(60, 1000, relay("ok"), base("ok", true))], 1000);

      expect(news?.members.map((m) => m.state)).toEqual(["ok", "ok"]);
      expect(news?.members[1].onAir).toBe(true);
      expect(news?.delaySeconds).toBe(60);
    });

    it("waits only the rest of the way at a centre farther than home", () => {
      const readings = [past(60, 1000, relay("ok"), base("ok", true))];
      const hold = (siteKey: string) => homeHold(siteKey) + 240;

      expect(networkNews(readings, 7, 1239, hold)?.members[1].state).toBeUndefined();
      expect(networkNews(readings, 7, 1240, hold)?.members[1].state).toBe("ok");
    });

    it("waits for what is left of a member farther than the one on air", () => {
      const readings = [past(5, 1000, relay("ok", true), base("ok"))];

      expect(at(readings, 1054)?.members.map((m) => m.state)).toEqual(["ok", undefined]);
      expect(at(readings, 1055)?.members.map((m) => m.state)).toEqual(["ok", "ok"]);
    });

    it("keeps the nearer member's name through the wait for a farther one", () => {
      /* The clock stands at 995 from the cut at 1000 until 1055. */
      const readings = [
        past(5, 900, relay("ok", true), base("ok")),
        past(5, 1000, relay("occluded"), base("ok", true)),
        past(30, 1025, relay("occluded"), base("ok", true)),
        past(60, 1055, relay("occluded"), base("ok", true)),
      ];

      expect(airing(readings.slice(0, 2), 1001)).toBe("vessel:202");
      expect(airing(readings.slice(0, 3), 1030)).toBe("vessel:202");
      expect(airing(readings, 1055)).toBe("Duna Base");
    });

    it("follows a picture started again at an earlier instant, and forgets nothing it has said", () => {
      const readings = [
        past(5, 900, relay("ok", true), base("tooFar")),
        past(5, 1000, relay("occluded"), base("ok", true)),
        past(60, 1001, relay("ok", true), base("tooFar")),
      ];

      expect(airing(readings, 1001)).toBe("vessel:202");
      expect(at(readings, 1001)?.members[0].state).toBe("occluded");
    });

    it("names the nearer member as soon as the picture steps forward to it", () => {
      const readings = [
        past(60, 900, relay("tooFar"), base("ok", true)),
        past(5, 1000, relay("ok", true), base("ok")),
      ];

      expect(airing(readings, 999)).toBe("Duna Base");
      expect(airing(readings, 1000)).toBe("vessel:202");
    });
  });
});
