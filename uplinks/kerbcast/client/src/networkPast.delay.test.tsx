/**
 * A camera network whose picture Kerbcast draws one signal delay late, through
 * the real data source, delay pipeline and clocks. Each frame is stamped with
 * the instant it shows, which is what the screen releases it by.
 */
import { CameraKind, type CameraState } from "@ksp-gonogo/kerbcast";
import { clearUplinkHandles } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { delayedFeedRig } from "./test/delayedFeedRig.js";

const NEAR = "vessel:1";
const FAR = "vessel:2";
const NEAR_DELAY = 5;
const FAR_DELAY = 30;
/* The rig's pacer draws at the screen's own rate and the game runs far faster here, so not every frame is drawn. */

/* What the mod draws a picture past its delay, and the one-second steps the rig takes. */
const SLACK = 0.2;
const STEP = 1;

afterEach(() => {
  clearUplinkHandles();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** One second of the game: the site on air, how far back it is drawn (0 for the present) and the restart count. */
interface Second {
  site: string;
  behind: number;
  run: number;
}

/** Plays `seconds` and gives each frame drawn: the second it was sent in, and how old its instant was when it came on screen. */
async function play(seconds: Second[], siteDelays: Record<string, number>, before: Second[] = []) {
  const feed = await delayedFeedRig({
    camera: {
      kind: CameraKind.Command,
      cameraName: "Relay watch",
      vesselName: "Relay watch",
      attach: 1,
      commandCentre: { stationId: `ground:${NEAR}`, targets: [], network: { state: "ok", vantages: [] } },
    } as unknown as Partial<CameraState> as never,
    siteDelays,
  });
  /* What another screen was being shown before this one opened the camera: this one hears of it and has no frame of it. */
  for (const [i, { site, behind, run }] of before.entries()) {
    const n = 5000 + i;
    const sentAt = -(before.length - i);
    feed.stamp(n, run, { siteKey: site, utShift: sentAt - n / 25 - behind, ...(behind > 0 ? { fromRecord: true } : {}) });
  }
  feed.mount();
  const drawn: { sent: number; drawnAt: number; age: number; instant: number }[] = [];
  for (const [s, { site, behind, run }] of seconds.entries()) {
    await feed.arrive(s * 25, run, { ...feed.frame(s * 25), label: `${s}` }, {
      siteKey: site,
      ...(behind > 0 ? { fromRecord: true, utShift: -behind } : {}),
    });
    await feed.pass(STEP);
    for (const label of feed.drawn().slice(drawn.length)) {
      const sent = Number(label);
      const instant = 100 + sent - seconds[sent].behind;
      drawn.push({ sent, drawnAt: s, age: feed.ut() - instant, instant });
    }
  }
  return drawn;
}

const stretch = (seconds: number, second: Second): Second[] => Array.from({ length: seconds }, () => second);
const near = (run: number, behind = NEAR_DELAY + SLACK): Second => ({ site: NEAR, behind, run });
const far = (run: number, behind = FAR_DELAY + SLACK): Second => ({ site: FAR, behind, run });
const HOME = { [NEAR]: NEAR_DELAY, [FAR]: FAR_DELAY };

describe("a network drawn one delay late", () => {
  it("is on screen as soon as its first frame arrives, and is held no second time", async () => {
    const drawn = await play(stretch(12, far(1)), HOME);

    expect(drawn[0].drawnAt).toBeLessThanOrEqual(1);
    expect(drawn.length).toBeGreaterThan(2);
    for (const { age } of drawn) expect(age).toBeLessThanOrEqual(FAR_DELAY + SLACK + 2 * STEP);
  });

  it("never shows a frame of the present that was on its way when it was switched to the past", async () => {
    const present = 6;
    const drawn = await play([...stretch(present, near(0, 0)), ...stretch(12, near(1))], HOME);

    const switched = drawn.filter((d) => d.drawnAt >= present);
    expect(switched.length).toBeGreaterThan(2);
    expect(switched.every((d) => d.sent >= present)).toBe(true);
    for (const { age } of drawn) expect(age).toBeGreaterThanOrEqual(NEAR_DELAY);
  });

  /* On a Kerbcast whose clock can name no member the mod stands it on the last moment of the nearer one, so the farther one's frames all show that moment until its light is in. */
  const standing = (seconds: number, run: number, from = NEAR_DELAY + SLACK): Second[] =>
    Array.from({ length: seconds }, (_, i) => far(run, from + i));

  it("keeps the last picture of a nearer member until a farther one's is in, and then runs on with nothing shown twice", async () => {
    const wait = FAR_DELAY - NEAR_DELAY;
    const drawn = await play([...stretch(8, near(1)), ...standing(wait + 1, 1), ...stretch(8, far(1))], HOME);

    const fromFar = drawn.filter((d) => d.sent >= 8);
    expect(fromFar[0].drawnAt).toBeGreaterThanOrEqual(8 + wait - 1);
    expect(fromFar[0].drawnAt).toBeLessThanOrEqual(8 + wait + 2);
    for (const { age } of fromFar) expect(age).toBeGreaterThanOrEqual(FAR_DELAY);
    const shownUts = drawn.map((d) => d.instant);
    expect(shownUts).toEqual([...shownUts].sort((a, b) => a - b));
  });

  it("shows a farther member's view at once, one of its own delays old, where the mod starts again from it", async () => {
    const drawn = await play([...stretch(8, near(1)), ...stretch(12, far(2))], HOME);

    const fromFar = drawn.filter((d) => d.sent >= 8);
    expect(fromFar[0].drawnAt).toBeLessThanOrEqual(9);
    expect(fromFar.length).toBeGreaterThan(2);
    expect(drawn.filter((d) => d.drawnAt > fromFar[0].drawnAt).every((d) => d.sent >= 8)).toBe(true);
    for (const { age } of fromFar) {
      expect(age).toBeGreaterThanOrEqual(FAR_DELAY);
      expect(age).toBeLessThanOrEqual(FAR_DELAY + SLACK + 2 * STEP);
    }
  });

  it("steps forward to a nearer member with no wait", async () => {
    const drawn = await play([...stretch(8, far(1)), ...stretch(8, near(2))], HOME);

    expect(drawn.find((d) => d.sent >= 8)?.drawnAt).toBeLessThanOrEqual(9);
    for (const { sent, age } of drawn) expect(age).toBeGreaterThanOrEqual(sent < 8 ? FAR_DELAY : NEAR_DELAY);
  });

  describe("opened on a screen while another already shows it", () => {
    it.each([
      ["a near member", near(1), stretch(40, near(1))],
      ["a far member", far(1), stretch(40, far(1))],
      ["a member it has just stepped forward to", near(2), [...stretch(20, far(1)), ...stretch(2, near(2))]],
      ["a far member it has waited for", far(1), [...stretch(5, near(1)), ...standing(26, 1), ...stretch(5, far(1))]],
      ["a near member after a time at the present", near(1), [...stretch(5, near(0, 0)), ...stretch(5, near(1))]],
    ])("has the picture of %s at once, one delay old", async (_, now, before) => {
      const drawn = await play(stretch(8, now), HOME, before);

      expect(drawn[0].sent).toBe(0);
      expect(drawn[0].drawnAt).toBeLessThanOrEqual(1);
      const delay = now.site === NEAR ? NEAR_DELAY : FAR_DELAY;
      for (const { age } of drawn) {
        expect(age).toBeGreaterThanOrEqual(delay);
        expect(age).toBeLessThanOrEqual(delay + SLACK + 2 * STEP);
      }
    });

    it("waits only the rest of the way at a centre farther than home", async () => {
      const onward = 6;
      const drawn = await play(stretch(20, near(1)), { [NEAR]: NEAR_DELAY + onward }, stretch(40, near(1)));

      expect(drawn[0].drawnAt).toBeLessThanOrEqual(onward + 1);
      for (const { age } of drawn) expect(age).toBeGreaterThanOrEqual(NEAR_DELAY + onward);
    });

    it("shows nothing of a farther member before its light is in, when opened during the wait for it", async () => {
      const before = [...stretch(5, near(1)), ...standing(15, 1)];
      const drawn = await play([...standing(11, 1, NEAR_DELAY + SLACK + 15), ...stretch(6, far(1))], HOME, before);

      expect(drawn.length).toBeGreaterThan(0);
      for (const { age } of drawn) expect(age).toBeGreaterThanOrEqual(FAR_DELAY);
    });
  });

  it("holds a frame too young for a farther member until it has arrived", async () => {
    /* The far member comes on air before the mod has stepped the clock back. */
    const early = far(1, NEAR_DELAY + SLACK);
    const drawn = await play([...stretch(8, near(1)), early, early, ...stretch(8, far(2))], HOME);

    expect(drawn.some((d) => d.sent === 8 || d.sent === 9)).toBe(false);
  });

  it("is held at a farther centre for the rest of the way, and no longer", async () => {
    const onward = 6;
    const drawn = await play(stretch(20, near(1)), { [NEAR]: NEAR_DELAY + onward });

    expect(drawn.length).toBeGreaterThan(2);
    expect(drawn[0].drawnAt).toBeLessThanOrEqual(onward + 1);
    for (const { age } of drawn) {
      expect(age).toBeGreaterThanOrEqual(NEAR_DELAY + onward);
      expect(age).toBeLessThanOrEqual(NEAR_DELAY + onward + SLACK + 2 * STEP);
    }
  });

  it("goes on from the past of a far member to the present of one at home", async () => {
    const station: Second = { site: "KSC", behind: 0, run: 1 };
    const drawn = await play([...stretch(8, far(1)), ...stretch(8, station)], { ...HOME, KSC: 0 });

    expect(drawn.find((d) => d.sent >= 8)?.drawnAt).toBeLessThanOrEqual(9);
  });
});
