/**
 * What a Camera Feed says in the first seconds after another craft is flown,
 * while the news of its link is still settling. The real data source, Kerbcast
 * client and widget run against the mock sidecar, in steps short enough to see
 * words that are up for a moment.
 */
import { MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { CatalogContact, registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearActionHandlers,
  clearUplinkHandles,
  setupStreamFixture,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { renderWidget, visibleText } from "@ksp-gonogo/ui-kit/testing";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./CameraFeed/index.js";
import { CameraEndKeeper } from "./CameraEndKeeper.js";
import { noteFrameReceived, resetUnheardCameras } from "./CameraFeed/unheardCameras.js";
import { KerbcastDataSource } from "./KerbcastDataSource.js";

const DELAY = 36;
const START = 5000;
const STEP = 0.25;
const OLD_CAMERA = 42;
const NEW_CAMERA = 77;

const cleanups: Array<() => void> = [];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  resetUnheardCameras();
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  clearUplinkHandles();
  clearActionHandlers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function rig(pinned: number | null, flownFirst: "a" | "b" | null = "a") {
  const sidecar = new MockSidecar();
  sidecar.addCamera({ flightId: OLD_CAMERA, cameraName: "Starboard Cam", vesselName: "Orbiter" });
  sidecar.addCamera({ flightId: NEW_CAMERA, cameraName: "Port Cam", vesselName: "Lander" });
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    MockSidecar.makeOfferResponse([OLD_CAMERA, NEW_CAMERA]),
  );
  const stream = setupStreamFixture({ delaySeconds: DELAY });
  cleanups.push(() => ds.disconnect());
  await act(async () => {
    await ds.connect();
  });
  await act(async () => {
    sidecar.open();
    sidecar.setConnectionState("connected");
  });
  stream.wall.advanceBy(START);
  const widget = renderWidget("camera-feed", {
    instanceId: "switch-quiet",
    config: { flightId: pinned, showDebugInfo: false },
    wrapper: ({ children }: { children: ReactNode }) => (
      <stream.Provider>
        <CameraEndKeeper gate={ds.cameraEnds} />
        {children}
      </stream.Provider>
    ),
  });
  cleanups.push(widget.unmount);
  const container = widget.container as HTMLElement;

  let ut = START;
  const game = {
    flown: flownFirst,
    connected: true,
    contact: CatalogContact.InContact,
  };
  const play = async (seconds: number): Promise<string> => {
    const said: string[] = [];
    for (let t = 0; t < seconds; t += STEP) {
      ut += STEP;
      const delayed = { validAt: ut - DELAY, deliveredAt: ut };
      const camera = game.flown === "a" ? OLD_CAMERA : NEW_CAMERA;
      await act(async () => {
        stream.wall.advanceBy(STEP);
        stream.emit(
          "kerbcast.flownCraft",
          game.flown
            ? { vesselId: `vessel:${game.flown}`, cameraIds: [camera], delaySeconds: DELAY }
            : { vesselId: null, cameraIds: [] },
          delayed,
        );
        if (game.flown) {
          const source = `vessel:${game.flown}`;
          stream.emit("kerbcast.cameras", [{ cameraId: camera, vesselId: source }], delayed);
          stream.emit("comms.link", { connected: game.connected, meta: { source } }, delayed);
        }
        stream.emit("comms.delay", { oneWaySeconds: DELAY }, delayed);
        stream.emit(
          "trackingStation.catalog",
          {
            entries: [
              { vesselId: "a", contact: game.contact },
              { vesselId: "b", contact: CatalogContact.InContact },
            ],
          },
          delayed,
        );
        stream.store.beginFrame();
        await vi.advanceTimersByTimeAsync(STEP * 1000);
      });
      said.push(visibleText(container));
    }
    return said.join(" | ");
  };
  const statics = () => container.querySelectorAll("[data-kc-lost-signal]").length;
  return { game, play, statics };
}

describe("a switch of craft whose link reads lost for a moment", () => {
  it.each([
    ["a tile that follows the craft flown", null, "a"],
    ["a tile on a camera of the new craft", NEW_CAMERA, "a"],
    ["a tile that follows, switched to from home", null, null],
  ] as const)("%s shows static alone", async (_name, pinned, first) => {
    const r = await rig(pinned, first);
    await r.play(DELAY + 20);

    r.game.flown = "b";
    r.game.connected = false;
    expect(await r.play(1)).not.toMatch(/NO LINK|SIGNAL:|KERBCAST:/);
    expect(r.statics()).toBe(1);

    r.game.connected = true;
    expect(await r.play(6)).not.toMatch(/NO LINK/);
  });

  it("says NO LINK once the new craft has read so for five seconds", async () => {
    const r = await rig(null);
    await r.play(DELAY + 20);
    r.game.flown = "b";
    r.game.connected = false;
    expect(await r.play(4.5)).not.toMatch(/NO LINK/);
    expect(await r.play(1.5)).toMatch(/NO LINK/);
  });
});

describe("a loss that is no part of the switch", () => {
  it("is said at once for the new craft after its link has been heard", async () => {
    const r = await rig(null);
    await r.play(DELAY + 20);
    r.game.flown = "b";
    await r.play(2);
    r.game.connected = false;
    expect(await r.play(0.5)).toMatch(/NO LINK/);
  });

  it("is said at once with no switch", async () => {
    const r = await rig(null);
    await r.play(DELAY + 20);
    r.game.connected = false;
    expect(await r.play(0.5)).toMatch(/NO LINK/);
  });

  it("is said at once for a pinned camera on the craft left behind", async () => {
    const r = await rig(OLD_CAMERA);
    await r.play(DELAY + 20);
    act(() => noteFrameReceived(OLD_CAMERA));
    r.game.flown = "b";
    await r.play(1);
    r.game.contact = CatalogContact.Silent;
    expect(await r.play(1)).toMatch(/NO LINK/);
  });
});
