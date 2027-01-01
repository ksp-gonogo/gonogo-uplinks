import { CameraLifecycle, type CameraState } from "@ksp-gonogo/kerbcast";
import { beforeEach, describe, expect, it } from "vitest";
import { CameraEndGate } from "./cameraEndGate.js";

const camera = (flightId: number, over: Partial<CameraState> = {}) =>
  ({
    flightId,
    cameraName: `Cam ${flightId}`,
    vesselName: "Kerbal X",
    lifecycle: CameraLifecycle.Active,
    ...over,
  }) as CameraState;

const destroyedCamera = (flightId: number) =>
  camera(flightId, { lifecycle: CameraLifecycle.Destroyed });

/** A gate with what it handed Kerbcast's client, parsed, in order. */
function setup() {
  const gate = new CameraEndGate();
  const delivered: Array<{ type: string; content: Record<string, unknown> }> =
    [];
  const feed = (type: string, content: unknown) => {
    const raw = JSON.stringify({ type, content });
    gate.receive({ type, content }, raw, (out) =>
      delivered.push(JSON.parse(out)),
    );
  };
  return {
    gate,
    delivered,
    feed,
    snapshot: (cameras: CameraState[]) => feed("camera-snapshot", { cameras }),
    state: (state: CameraState) => feed("camera-state-changed", { state }),
    /** The cameras the client holds after everything delivered so far. */
    clientCameras: () => {
      const cameras = new Map<number, CameraState>();
      for (const msg of delivered) {
        if (msg.type === "camera-snapshot") {
          cameras.clear();
          for (const c of msg.content.cameras as CameraState[]) {
            cameras.set(c.flightId, c);
          }
        }
        if (msg.type === "camera-state-changed") {
          const c = msg.content.state as CameraState;
          cameras.set(c.flightId, c);
        }
      }
      return [...cameras.values()].sort((a, b) => a.flightId - b.flightId);
    },
  };
}

describe("CameraEndGate", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it("passes every message straight through until it is told to hold", () => {
    t.snapshot([camera(1), camera(2)]);
    t.state(destroyedCamera(1));
    t.snapshot([destroyedCamera(1)]);
    t.feed("scene-state-changed", { inFlight: false });

    expect(t.gate.held()).toEqual([]);
    expect(t.clientCameras()).toEqual([destroyedCamera(1)]);
    expect(t.delivered.at(-1)?.type).toBe("scene-state-changed");
  });

  it("shows a network's new name at once, and still holds its deletion", () => {
    const network = (vesselName: string) =>
      camera(1, {
        vesselName,
        commandCentre: { stationId: "ground:KSC", network: { state: "ok", vantages: [] } },
      } as unknown as Partial<CameraState>);
    t.gate.setHolding(true);
    t.snapshot([network("Relay watch")]);
    t.state(network("Relay eye"));

    expect(t.gate.held()).toEqual([]);
    expect(t.clientCameras()[0].vesselName).toBe("Relay eye");

    t.snapshot([]);
    expect(t.gate.holds(1)).toBe(true);
    expect(t.clientCameras()).toHaveLength(1);
  });

  it("names a destroyed camera's end the part's destruction when nothing is held", () => {
    t.snapshot([camera(1)]);
    t.state(destroyedCamera(1));
    t.snapshot([]);
    expect(t.gate.partDestroyed(1)).toBe(true);
  });

  describe("a camera Kerbcast keeps past its part", () => {
    const kept = (destroyed: boolean | undefined, partEndUt: number | null) =>
      camera(1, { partDestroyed: destroyed, partEndUt } as Partial<CameraState>);

    it("gives the time its part was destroyed, and keeps it after the camera leaves the list", () => {
      t.snapshot([camera(1)]);
      t.state(kept(true, 1200));
      expect(t.gate.partDestroyedAt(1)).toBe(1200);
      t.snapshot([]);
      expect(t.gate.partDestroyedAt(1)).toBe(1200);
    });

    it("gives none for a part that ended another way, as when its craft unloads, or when Kerbcast sends no such flag", () => {
      t.snapshot([kept(false, 1200)]);
      expect(t.gate.partDestroyedAt(1)).toBeNull();
      t.snapshot([kept(undefined, 1200)]);
      expect(t.gate.partDestroyedAt(1)).toBeNull();
      t.snapshot([kept(true, null)]);
      expect(t.gate.partDestroyedAt(1)).toBeNull();
    });

    it("forgets it once the camera is listed with its part there, as when the wreck's live camera takes the id back", () => {
      t.snapshot([kept(true, 1200)]);
      t.state(camera(1));
      expect(t.gate.partDestroyedAt(1)).toBeNull();
    });

    it("tells subscribers when it changes", () => {
      t.snapshot([camera(1)]);
      let calls = 0;
      t.gate.subscribe(() => calls++);
      t.state(kept(true, 1200));
      expect(calls).toBeGreaterThan(0);
    });
  });

  describe("while holding", () => {
    beforeEach(() => {
      t.snapshot([camera(1), camera(2)]);
      t.gate.setHolding(true);
      t.delivered.length = 0;
    });

    it("keeps a destroyed camera listed as it was until its end is revealed", () => {
      t.state(destroyedCamera(1));

      expect(t.delivered).toEqual([]);
      expect(t.gate.held().map((end) => end.flightId)).toEqual([1]);
      expect(t.gate.holds(1)).toBe(true);

      t.gate.reveal(1);
      expect(t.clientCameras()).toEqual([destroyedCamera(1)]);
      expect(t.gate.held()).toEqual([]);
    });

    it("keeps a camera that left the list listed until its end is revealed", () => {
      t.snapshot([camera(2)]);

      expect(t.clientCameras()).toEqual([camera(1), camera(2)]);
      expect(t.gate.held().map((end) => end.flightId)).toEqual([1]);

      t.gate.reveal(1);
      expect(t.clientCameras()).toEqual([camera(2)]);
    });

    it("names a revealed end the part's destruction only when Kerbcast reported the camera destroyed", () => {
      t.state(destroyedCamera(1));
      t.snapshot([camera(2)]);
      expect(t.gate.partDestroyed(1)).toBe(false);
      t.gate.reveal(1);
      expect(t.gate.partDestroyed(1)).toBe(true);
      t.state(destroyedCamera(1));
      expect(t.gate.partDestroyed(1)).toBe(true);

      t.snapshot([]);
      t.gate.reveal(2);
      expect(t.gate.partDestroyed(2)).toBe(false);
    });

    it("forgets a part's destruction once the camera is listed alive again", () => {
      t.state(destroyedCamera(1));
      t.gate.reveal(1);
      t.state(camera(1));
      expect(t.gate.partDestroyed(1)).toBe(false);
    });

    it("holds a camera whose craft took another name, as after a breakup, and still shows its zoom", () => {
      t.state(camera(1, { vesselName: "Kerbal X Debris" }));
      expect(t.clientCameras()[0]).toEqual(camera(1));
      expect(t.gate.holds(1)).toBe(true);

      t.state(camera(1, { vesselName: "Kerbal X Debris", fov: 20 }));
      expect(t.clientCameras()[0]).toEqual(camera(1, { fov: 20 }));

      t.state(camera(1, { vesselName: "Kerbal X Debris" }));
      t.gate.reveal(1);
      expect(t.clientCameras()).toEqual([
        camera(1, { vesselName: "Kerbal X Debris" }),
      ]);
    });

    it("passes a change that tells of no end", () => {
      t.state(camera(1, { fov: 30 } as Partial<CameraState>));

      expect(t.clientCameras()).toEqual([
        camera(1, { fov: 30 } as Partial<CameraState>),
      ]);
      expect(t.gate.held()).toEqual([]);
    });

    it("lets a held camera back as it was shown without ever showing the end", () => {
      t.state(destroyedCamera(1));
      t.state(camera(1));

      expect(t.gate.held()).toEqual([]);
      expect(t.clientCameras()).toEqual([camera(1)]);
      expect(
        t.delivered.some(
          (msg) =>
            (msg.content.state as CameraState | undefined)?.lifecycle ===
            CameraLifecycle.Destroyed,
        ),
      ).toBe(false);
    });

    it("lists a camera first heard of as destroyed as a camera until its end is revealed", () => {
      t.state(destroyedCamera(7));

      expect(t.clientCameras().find((c) => c.flightId === 7)?.lifecycle).toBe(
        CameraLifecycle.Active,
      );
      expect(t.gate.held()).toMatchObject([{ flightId: 7, neverLive: true }]);

      t.gate.reveal(7);
      expect(t.clientCameras().find((c) => c.flightId === 7)?.lifecycle).toBe(
        CameraLifecycle.Destroyed,
      );
    });

    it("assembles a list sent in parts before judging what left it", () => {
      t.feed("camera-snapshot", { cameras: [camera(2)], follows: 1 });
      t.state(camera(3));

      expect(t.clientCameras().map((c) => c.flightId)).toEqual([1, 2, 3]);
      expect(t.gate.held().map((end) => end.flightId)).toEqual([1]);
    });

    it("holds a slot Kerbcast released for a camera still shown, and passes one this screen let go", () => {
      t.feed("slot-map", { mid: "0", flightId: 1 });
      t.feed("slot-map", { mid: "1", flightId: 2 });
      t.delivered.length = 0;

      t.feed("slot-map", { mid: "0", flightId: null });
      expect(t.delivered).toEqual([]);
      expect(t.gate.holds(1)).toBe(true);

      t.gate.sent({ type: "unsubscribe", content: { flightId: 2 } });
      t.feed("slot-map", { mid: "1", flightId: null });
      expect(t.delivered).toEqual([
        { type: "slot-map", content: { mid: "1", flightId: null } },
      ]);

      t.gate.reveal(1);
      expect(t.delivered.at(-1)).toEqual({
        type: "slot-map",
        content: { mid: "0", flightId: null },
      });
    });

    it("holds the game leaving flight, and drops it when the game is back in flight first", () => {
      t.feed("scene-state-changed", { inFlight: false });
      expect(t.delivered).toEqual([]);
      expect(t.gate.heldScene()).not.toBeNull();

      t.feed("scene-state-changed", { inFlight: true });
      expect(t.delivered).toEqual([]);
      expect(t.gate.heldScene()).toBeNull();

      t.feed("scene-state-changed", { inFlight: false });
      t.gate.revealScene();
      expect(t.delivered).toEqual([
        { type: "scene-state-changed", content: { inFlight: false } },
      ]);
    });

    it("keeps what it holds through a new capture epoch, which a far switch raises too", () => {
      t.feed("settings-state", { captureUt: 500, captureEpoch: 1 });
      t.state(destroyedCamera(1));

      t.feed("settings-state", { captureUt: 501, captureEpoch: 2 });

      expect(t.gate.held()).toHaveLength(1);
    });

    it("shows every held end at once when the game is loaded", () => {
      t.gate.followLoads(3);
      t.state(destroyedCamera(1));
      t.feed("scene-state-changed", { inFlight: false });
      t.gate.followLoads(3);
      expect(t.gate.held()).toHaveLength(1);

      t.gate.followLoads(4);

      expect(t.gate.held()).toEqual([]);
      expect(t.gate.heldScene()).toBeNull();
      expect(t.clientCameras()[0]).toEqual(destroyedCamera(1));
    });

    it("keeps what it holds when a load count is first heard", () => {
      t.state(destroyedCamera(1));

      t.gate.followLoads(2);

      expect(t.gate.held()).toHaveLength(1);
    });

    it("shows every held end at once when Kerbcast's clock steps back", () => {
      t.feed("settings-state", { captureUt: 500 });
      t.state(destroyedCamera(1));

      t.feed("settings-state", { captureUt: 20 });

      expect(t.gate.held()).toEqual([]);
    });

    it("dates an end from Kerbcast's clock and only ever later", () => {
      t.feed("settings-state", { captureUt: 500, captureEpoch: 1 });
      t.state(destroyedCamera(1));
      const ut = t.gate.held()[0]?.ut ?? 0;
      expect(ut).toBeGreaterThanOrEqual(500);

      t.gate.date(1, 400);
      expect(t.gate.held()[0]?.ut).toBe(ut);
      t.gate.date(1, 900);
      expect(t.gate.held()[0]?.ut).toBe(900);
    });

    it("reports the cameras as Kerbcast has them to whoever dates events itself", () => {
      const seen: CameraState[][] = [];
      t.gate.onActualCameras((cameras) => seen.push(cameras));

      t.state(destroyedCamera(1));

      expect(seen.at(-1)).toEqual([destroyedCamera(1), camera(2)]);
      expect(t.delivered).toEqual([]);
    });

    it("shows everything held when holding is turned off", () => {
      t.state(destroyedCamera(1));
      t.snapshot([destroyedCamera(1)]);

      t.gate.setHolding(false);

      expect(t.clientCameras()).toEqual([destroyedCamera(1)]);
      expect(t.gate.held()).toEqual([]);
    });
  });
});
