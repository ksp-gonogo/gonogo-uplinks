import { describe, expect, it } from "vitest";
import {
  answerer,
  apart,
  event,
  fly,
  holding,
  ofWire,
  type Path,
  RELEASED,
  reference,
  type Script,
  type Seen,
  turnOf,
} from "../../test/guessFlight.js";
import { KosRun, SCRIPT_STEP, STEERING_DEGREES, THROTTLE_TOLERANCE } from "./kosRun.js";

const SECONDS = 400;

/** A script that starts, locks and stages at its first tick, then holds what `command` answers until `ends` says it is over. */
function program(command: (s: Seen) => ReturnType<typeof holding>, ends: (s: Seen) => boolean = () => false): Script {
  let tick = 0;
  let over = false;
  return (s) => {
    if (over) return { command: RELEASED, events: [] };
    if (tick++ === 0)
      return {
        command: { ...command(s), stage: 1 },
        events: [event(s.t, "start"), event(s.t, "lock", "steering"), event(s.t, "lock", "throttle"), event(s.t, "stage")],
      };
    if (ends(s)) {
      over = true;
      return { command: RELEASED, events: [event(s.t, "unlock", "steering"), event(s.t, "unlock", "throttle"), event(s.t, "end")] };
    }
    return { command: command(s), events: [] };
  };
}

/** LOCK STEERING TO HEADING(90, MAX(45, 90 - SHIP:VELOCITY:SURFACE:MAG / 12)), at full throttle up to `cutAt` m/s and closed from there to the ground. */
const pitchBySpeed = (cutAt: number) => (): Script => {
  let cut = false;
  return program((s) => {
    cut ||= s.surfaceSpeed > cutAt;
    return holding(cut ? 0 : 1, 90, Math.max(45, 90 - s.surfaceSpeed / 12));
  });
};

/* Each makes a fresh script, since a script keeps what it has done. `most` is the most reviews the run may cost. */
const SCRIPTS: Record<string, { script: () => Script; most: number }> = {
  "a pitch that follows the speed": { script: pitchBySpeed(800), most: 30 },
  "a pitch that follows the speed through a coast": { script: pitchBySpeed(450), most: 40 },
  "a constant heading": { script: () => program(() => holding(1, 90, 60)), most: 13 },
  "a throttle cut at a speed": {
    script: () => {
      let cut = false;
      return program((s) => {
        cut ||= s.surfaceSpeed > 300;
        return holding(cut ? 0 : 1, 90, 70);
      });
    },
    most: 13,
  },
  "a step in heading": { script: () => program((s) => holding(1, s.t < 20 ? 90 : 120, Math.max(50, 90 - s.t))), most: 30 },
  "a heading that turns through north": { script: () => program((s) => holding(1, (340 + 2 * s.t) % 360, 60)), most: 16 },
  "a throttle that closes steadily": { script: () => program((s) => holding(Math.max(0.3, 1 - s.t / 60), 90, 75)), most: 24 },
  "a pitch that turns and then steps back": { script: () => program((s) => holding(1, 90, s.t < 30 ? 90 - s.t : 80)), most: 18 },
  "a wait before it flies": {
    script: () => {
      const flies = pitchBySpeed(800)();
      let told = false;
      return (s) => {
        if (s.t >= 10) return flies(s);
        const events = told ? [] : [event(s.t, "start"), event(s.t, "waits")];
        told = true;
        return { command: RELEASED, events };
      };
    },
    most: 34,
  },
  "an error part way": {
    script: () => {
      const flies = pitchBySpeed(800)();
      let failed = false;
      return (s) => {
        if (s.t < 15) return flies(s);
        const events = failed ? [] : [event(s.t, "error", "Tried to push infinity")];
        failed = true;
        return { command: RELEASED, events };
      };
    },
    most: 18,
  },
  "an end part way": {
    script: () => program((s) => holding(1, 90, Math.max(45, 90 - s.surfaceSpeed / 12)), (s) => s.t >= 25),
    most: 20,
  },
};

async function flown(script: () => Script, rates: boolean) {
  const { link, count } = answerer(script(), rates);
  const run = new KosRun([{ id: "s", kind: SCRIPT_STEP, inputs: { cpu: "flight", file: "fly.ks" } }], link);
  const path = await fly(run, SECONDS, "s");
  return { path, count };
}

/** How far the craft was flown from what `script` answers at the same tick of `path`, at the worst tick: in throttle, and in degrees of heading or pitch. */
function strays(path: Path, script: Script): { throttle: number; degrees: number } {
  let throttle = 0;
  let degrees = 0;
  for (let i = 0; i < path.seen.length; i++) {
    const [want, was] = [ofWire(script(path.seen[i]).command), path.flown[i]];
    expect(was.stage).toBe(want.stage);
    throttle = Math.max(throttle, Math.abs(was.throttle - want.throttle));
    degrees = Math.max(degrees, Math.abs(turnOf(was.heading, want.heading)), Math.abs(was.pitch - want.pitch));
  }
  return { throttle, degrees };
}

describe("the command a predicted run flies between looks at its scripts", () => {
  const rows: Record<string, unknown>[] = [];

  for (const [name, { script, most }] of Object.entries(SCRIPTS))
    it(`follows ${name} in fewer reviews, and no further from the script`, async () => {
      const exact = reference(script(), SECONDS);
      const still = await flown(script, false);
      const moving = await flown(script, true);
      const [was, now, between] = [apart(still.path, exact), apart(moving.path, exact), apart(still.path, moving.path)];
      rows.push({
        script: name,
        reviews: [still.count.reviews, moving.count.reviews],
        wentBack: [still.count.wentBack, moving.count.wentBack],
        position: [was.position, now.position, between.position],
        velocity: [was.velocity, now.velocity, between.velocity],
        landing: [was.landing, now.landing, between.landing],
      });

      expect(moving.count.reviews).toBeLessThanOrEqual(Math.min(most, still.count.reviews));
      expect(now.position).toBeLessThanOrEqual(was.position + 1e-6);
      expect(now.velocity).toBeLessThanOrEqual(was.velocity + 1e-6);
      expect(now.landing).toBeLessThanOrEqual(was.landing + 1e-6);

      /* No tick is flown further from the script than the tolerance, a step, a cut and a release included. */
      for (const path of [still.path, moving.path]) {
        const off = strays(path, script());
        expect(off.throttle).toBeLessThanOrEqual(THROTTLE_TOLERANCE + 1e-9);
        expect(off.degrees).toBeLessThanOrEqual(STEERING_DEGREES + 1e-9);
      }
    });

  it("flies a simulation that reads no rate on the command it last answered", async () => {
    const still = await flown(pitchBySpeed(800), false);
    const moving = await flown(pitchBySpeed(800), true);

    expect(still.count.moving).toBe(0);
    expect(moving.count.moving).toBeGreaterThan(0);
  });

  it("lists what each script cost when asked to", () => {
    if (process.env.KOS_GUESS_TABLE) console.info(JSON.stringify(rows));
  });
});
