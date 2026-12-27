/**
 * A switch of craft under signal delay, seen by a Camera Feed showing a camera
 * on the craft switched away from. Both craft stay in contact, so the tile may
 * not read as a lost link nor start the first-delay wait again, while a craft
 * that really has lost contact still reads NO LINK. The game stops sending the
 * camera's own Topic at the switch here, as it does for a Topic with no sample
 * to hand over yet.
 */
import { MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { CatalogContact, dispatchAction, registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearActionHandlers,
  clearUplinkHandles,
  fireEvent,
  render,
  screen,
  setupStreamFixture,
  within,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { renderWidget, visibleText, WidgetHost } from "@ksp-gonogo/ui-kit/testing";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraFeed, type CameraFeedConfig } from "./CameraFeed/CameraFeed.js";
import "./CameraFeed/index.js";
import { CameraEndKeeper } from "./CameraEndKeeper.js";
import { CameraFeedConfigPanel } from "./CameraFeed/CameraFeedConfigPanel.js";
import { noteFrameReceived, resetUnheardCameras } from "./CameraFeed/unheardCameras.js";
import { KerbcastDataSource } from "./KerbcastDataSource.js";

const DELAY = 240;
const START = 5000;
/** Seconds of game time each step of the test moves. */
const STEP = 10;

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

/** The tile holding its own config, so a camera chosen on it is the one it then shows. */
function ChoosingFeed({
  saved,
  onSaved,
}: {
  saved: CameraFeedConfig;
  onSaved: (next: CameraFeedConfig) => void;
}) {
  const [config, setConfig] = useState<CameraFeedConfig>(saved);
  return (
    <WidgetHost widgetId="camera-feed" instanceId="switch">
      <CameraFeed
        id="switch"
        config={config}
        onConfigChange={(next) => {
          onSaved(next as CameraFeedConfig);
          setConfig(next as CameraFeedConfig);
        }}
      />
    </WidgetHost>
  );
}

/** `pair` puts a second camera on the craft first flown, and `choosing` lets the tile's picks take effect. */
async function rig({
  configured = 42,
  craft = undefined as string | undefined,
  other = false,
  pair = false,
  choosing = false,
} = {}) {
  const sidecar = new MockSidecar();
  sidecar.addCamera({ flightId: 42, cameraName: "Starboard Cam", vesselName: "Orbiter" });
  if (pair) {
    sidecar.addCamera({ flightId: 43, cameraName: "Mast Cam", vesselName: "Orbiter" });
  }
  if (other) {
    sidecar.addCamera({ flightId: 77, cameraName: "Port Cam", vesselName: "Lander" });
  }
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => MockSidecar.makeOfferResponse([42]));
  let packets = 0;
  const feed = { dead: false };
  vi.spyOn(ds.getClient(), "inboundVideoStats").mockImplementation(
    async () => new Map([[42, { packetsReceived: (packets += feed.dead ? 0 : 10) }]]) as never,
  );
  const stream = setupStreamFixture({ delaySeconds: DELAY });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <stream.Provider>
      <CameraEndKeeper gate={ds.cameraEnds} />
      {children}
    </stream.Provider>
  );
  cleanups.push(() => ds.disconnect());
  await act(async () => {
    await ds.connect();
  });
  await act(async () => {
    sidecar.open();
    sidecar.setConnectionState("connected");
  });
  stream.wall.advanceBy(START);
  const config: CameraFeedConfig = {
    flightId: configured,
    showDebugInfo: false,
    ...(craft === undefined ? {} : { vesselId: craft }),
  };
  const saves: CameraFeedConfig[] = [];
  const widget = choosing
    ? render(<ChoosingFeed saved={config} onSaved={(next) => saves.push(next)} />, {
        wrapper: Wrapper,
      })
    : renderWidget("camera-feed", {
        instanceId: "switch",
        config,
        wrapper: Wrapper,
      });
  cleanups.push(widget.unmount);
  const container = widget.container as HTMLElement;

  let ut = START;
  const game = { flownA: true, contact: CatalogContact.InContact, catalog: true };
  /** Plays `seconds` of game time and returns everything the tile said meanwhile. */
  const play = async (seconds: number): Promise<string> => {
    const said: string[] = [];
    for (let t = 0; t < seconds; t += STEP) {
      ut += STEP;
      const delayed = { validAt: ut - DELAY, deliveredAt: ut };
      const craft = game.flownA ? "a" : "b";
      await act(async () => {
        stream.wall.advanceBy(STEP);
        stream.emit(
          "kerbcast.flownCraft",
          {
            vesselId: `vessel:${craft}`,
            cameraIds: game.flownA ? (pair ? [42, 43] : [42]) : other ? [77] : [],
          },
          delayed,
        );
        stream.emit(
          "kerbcast.cameras",
          game.flownA
            ? (pair ? [42, 43] : [42]).map((cameraId) => ({ cameraId, vesselId: "vessel:a" }))
            : [],
          delayed,
        );
        stream.emit("comms.link", { connected: true }, { validAt: ut, deliveredAt: ut });
        stream.emit("comms.delay", { oneWaySeconds: DELAY }, delayed);
        if (game.catalog) {
          stream.emit(
            "trackingStation.catalog",
            {
              entries: [
                { vesselId: "a", contact: game.contact },
                { vesselId: "gone", contact: CatalogContact.Gone },
              ],
            },
            delayed,
          );
        }
        if (game.flownA) {
          stream.emit("kerbcast.lens.42", { cameraId: 42, vesselId: "vessel:a" }, delayed);
        }
        stream.store.beginFrame();
        await vi.advanceTimersByTimeAsync(1100);
      });
      /* jsdom decodes no video, so the SDK's own stall flag is set by hand: it is what the tile's words are chosen under. */
      const signal = container.querySelector("[data-kc-signal]");
      if (signal) {
        await act(async () => {
          signal.setAttribute("data-kc-signal", "stalled");
          await vi.advanceTimersByTimeAsync(2500);
        });
      }
      said.push(visibleText(container));
    }
    return said.join(" | ");
  };
  return { game, play, sidecar, feed, container, saves };
}

describe("a switch away from a camera's craft, both craft in contact", () => {
  it("never reads as a lost link, keeps the camera, and does not wait a delay again on the way back", async () => {
    const r = await rig();
    await r.play(DELAY + 60);

    r.game.flownA = false;
    const away = await r.play(70);
    expect(away).not.toMatch(/NO LINK/);
    expect(away).not.toMatch(/No camera feeds/);
    expect(away).not.toMatch(/NO SIGNAL/);

    r.game.flownA = true;
    const back = await r.play(60);
    expect(back).not.toMatch(/NO LINK/);
    expect(back).not.toMatch(/NO SIGNAL/);
  });

  it("still reads NO LINK once the craft left behind loses contact", async () => {
    const r = await rig();
    await r.play(DELAY + 60);
    r.game.flownA = false;
    await r.play(30);

    /* jsdom decodes no frame: a camera that has shown one keeps its place once its link is gone. */
    act(() => noteFrameReceived(42));
    r.game.contact = CatalogContact.Silent;
    expect(await r.play(DELAY + 30)).toMatch(/NO LINK/);
  });

  it("still says so when the craft is in contact and the camera's own video has stopped", async () => {
    const r = await rig();
    await r.play(DELAY + 60);
    act(() => noteFrameReceived(42));
    r.game.flownA = false;
    r.feed.dead = true;
    const away = await r.play(70);
    expect(away).not.toMatch(/NO LINK/);
    expect(away.split(" | ").at(-1)).toMatch(/STALLED/);
  });

  it("reads LOST once the craft left behind is destroyed", async () => {
    const r = await rig();
    await r.play(DELAY + 60);
    r.game.flownA = false;
    await r.play(30);

    act(() => noteFrameReceived(42));
    r.game.contact = CatalogContact.Gone;
    await act(async () => r.sidecar.destroyCamera(42));
    expect(await r.play(DELAY + 30)).toMatch(/LOST/);
  });
});

describe("a tile pinned to a camera not listed, whose craft still exists", () => {
  it("shows static for it, never another camera nor a lost link, before and after a switch", async () => {
    const r = await rig({ configured: 999, craft: "vessel:a", other: true });
    const before = await r.play(DELAY + 60);
    const statics = () => r.container.querySelectorAll("[data-kc-lost-signal]").length;
    expect(statics()).toBe(1);

    r.game.flownA = false;
    const after = await r.play(40);
    expect(statics()).toBe(1);
    expect(`${before} | ${after}`).not.toMatch(/Starboard Cam|Port Cam|NO LINK|SIGNAL \d/);
  });
});

describe("choosing on a tile pinned to a camera of a craft not loaded yet", () => {
  async function pinned() {
    const r = await rig({ configured: 77, craft: "vessel:a", pair: true, choosing: true });
    await r.play(DELAY + 60);
    const tile = within(r.container);
    const named = () => tile.queryByRole("heading", { name: /(Starboard|Mast) Cam/ })?.textContent;
    const statics = () => r.container.querySelectorAll("[data-kc-lost-signal]").length;
    expect(named()).toBeUndefined();
    expect(statics()).toBe(1);
    const press = (name: RegExp | string) =>
      act(async () => {
        fireEvent.click(screen.getByRole(typeof name === "string" ? "button" : "menuitem", { name }));
      });
    return { r, named, press };
  }

  it("lists the cameras there are now and moves to the one picked", async () => {
    const { named, press } = await pinned();

    await press("Camera Feed");
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Starboard Cam (Orbiter)",
      "Mast Cam (Orbiter)",
    ]);

    await press(/Mast Cam/);
    expect(named()).toContain("Mast Cam");
    expect(screen.queryByRole("button", { name: "Camera Feed" })).toBeNull();
  });

  it.each([
    ["Next camera", "Starboard Cam"],
    ["Previous camera", "Mast Cam"],
  ])("moves on %s from the button", async (button, camera) => {
    const { named, press } = await pinned();
    await press(button);
    expect(named()).toContain(camera);
  });

  it.each([
    ["next-camera", "Starboard Cam"],
    ["prev-camera", "Mast Cam"],
  ])("moves on the bound %s input", async (action, camera) => {
    const { named } = await pinned();
    await act(async () => {
      dispatchAction("switch", action, { kind: "button", value: true });
    });
    expect(named()).toContain(camera);
  });
});

describe("a tile pinned to a camera not listed, with no craft left to wait for", () => {
  it.each([
    ["saved no craft", undefined],
    ["saved a craft the catalogue does not list", "vessel:old"],
    ["saved a craft the catalogue lists as gone", "vessel:gone"],
  ])("moves to the new craft's camera at a switch when it %s", async (_which, craft) => {
    const r = await rig({ configured: 999, craft, other: true });
    expect(await r.play(DELAY + 60)).toMatch(/Starboard Cam/);

    r.game.flownA = false;
    const away = await r.play(20);
    expect(away.split(" | ").at(-1)).toMatch(/Port Cam/);
    expect(away.split(" | ").at(-1)).not.toMatch(/Starboard Cam/);
  });

  it("waits on static until the catalogue has arrived", async () => {
    const r = await rig({ configured: 999, craft: "vessel:old" });
    r.game.catalog = false;
    expect(await r.play(DELAY + 60)).not.toMatch(/Starboard Cam/);
    expect(r.container.querySelectorAll("[data-kc-lost-signal]").length).toBe(1);

    r.game.catalog = true;
    expect(await r.play(DELAY + 30)).toMatch(/Starboard Cam/);
  });
});

describe("the craft saved with a pinned camera", () => {
  it("is saved once, when the camera is seen listed", async () => {
    const r = await rig({ choosing: true });
    await r.play(DELAY + 60);
    expect(r.saves).toEqual([{ flightId: 42, showDebugInfo: false, vesselId: "vessel:a" }]);
  });

  it("is saved when a camera is chosen", async () => {
    const r = await rig({ configured: 999, craft: "vessel:a", pair: true, choosing: true });
    await r.play(DELAY + 60);
    await act(async () => {
      dispatchAction("switch", "prev-camera", { kind: "button", value: true });
    });
    expect(r.saves.at(-1)).toEqual({ flightId: 43, showDebugInfo: false, vesselId: "vessel:a" });
  });

  it("is not saved for a camera the tile only borrows", async () => {
    const r = await rig({ configured: 999, craft: "vessel:old", choosing: true });
    await r.play(DELAY + 60);
    expect(r.saves).toEqual([]);
  });

  it("is kept by the settings panel", () => {
    const onSave = vi.fn();
    render(
      <CameraFeedConfigPanel
        config={{ flightId: 42, showDebugInfo: false, vesselId: "vessel:a" }}
        onSave={onSave}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({
      flightId: 42,
      showDebugInfo: false,
      vesselId: "vessel:a",
    });
  });
});
