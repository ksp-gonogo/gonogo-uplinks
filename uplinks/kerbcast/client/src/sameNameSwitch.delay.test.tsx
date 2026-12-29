/**
 * A switch away and back between two craft of one name, each with a camera of
 * the same name, seen by a Camera Feed pinned to a camera on the first. The
 * craft, camera ids and timings are those of a recorded flight. A third camera
 * of that name, on a craft this screen has never heard from, has left
 * Kerbcast's list, and its end cannot be dated, so it stays listed as live.
 */
import { MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { CatalogContact, registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearActionHandlers,
  clearUplinkHandles,
  render,
  setupStreamFixture,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { visibleText, WidgetHost } from "@ksp-gonogo/ui-kit/testing";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraFeed, type CameraFeedConfig } from "./CameraFeed/CameraFeed.js";
import "./CameraFeed/index.js";
import { resetUnheardCameras } from "./CameraFeed/unheardCameras.js";
import { CameraEndKeeper } from "./CameraEndKeeper.js";
import { KerbcastDataSource } from "./KerbcastDataSource.js";

const START = 13_600;

const FLOWN = { id: "c7298366-0cc1-4970-acb8-63dede813a95", camera: 1024978620 };
const OTHER = { id: "e36dc632-03fd-42cd-992d-0b687f25cacd", camera: 754242486 };
const RELAUNCHED = { id: "8a28ecb2-e9dc-4df4-9e9d-824e9d019923", camera: 2030346135 };
const UNHEARD_CAMERA = 452131854;

type Craft = typeof FLOWN;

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

function camera(flightId: number) {
  return { flightId, cameraName: "BoosterCamForward", vesselName: "mkii" };
}

interface Screen {
  station: boolean;
  delay: number;
}

const SCREENS: [string, Screen][] = [
  ["the main screen", { station: false, delay: 0.001 }],
  ["a station", { station: true, delay: 0.001 }],
  ["the main screen under a 20 s delay", { station: false, delay: 20 }],
];

async function rig({ station, delay }: Screen, heard = true) {
  const sidecar = new MockSidecar();
  sidecar.addCamera(camera(FLOWN.camera));
  sidecar.addCamera(camera(UNHEARD_CAMERA));
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  if (station) {
    ds.attachBroker({ negotiate: (offer) => sidecar.negotiate(offer) });
  }
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    MockSidecar.makeOfferResponse([FLOWN.camera]),
  );
  const subscribed = vi.spyOn(ds, "subscribeCamera");
  const stream = setupStreamFixture({ delaySeconds: delay });
  cleanups.push(() => ds.disconnect());
  await act(async () => {
    await ds.connect();
  });
  await act(async () => {
    sidecar.open();
    sidecar.setConnectionState("connected");
  });
  stream.wall.advanceBy(START);

  const saves: CameraFeedConfig[] = [];
  function Tile() {
    const [config, setConfig] = useState<CameraFeedConfig>({
      flightId: FLOWN.camera,
      showDebugInfo: false,
    });
    return (
      <WidgetHost widgetId="camera-feed" instanceId="same-name">
        <CameraFeed
          id="same-name"
          config={config}
          onConfigChange={(next) => {
            saves.push(next as CameraFeedConfig);
            setConfig(next as CameraFeedConfig);
          }}
        />
      </WidgetHost>
    );
  }
  const view = render(
    <stream.Provider>
      <CameraEndKeeper gate={ds.cameraEnds} />
      <Tile />
    </stream.Provider>,
  );
  cleanups.push(view.unmount);

  let ut = START;
  let existing: Craft[] = [FLOWN, OTHER];
  let flown = FLOWN;
  let catalogue = true;
  const play = async (seconds: number): Promise<string> => {
    for (let t = 0; t < seconds; t++) {
      ut += 1;
      const at = { validAt: ut - delay, deliveredAt: ut };
      await act(async () => {
        stream.wall.advanceBy(1);
        stream.emit(
          "kerbcast.flownCraft",
          { vesselId: `vessel:${flown.id}`, cameraIds: [flown.camera], delaySeconds: delay },
          at,
        );
        const listed = { cameraId: flown.camera, vesselId: `vessel:${flown.id}` };
        stream.emit("kerbcast.cameras", [listed], at);
        stream.emit(`kerbcast.lens.${flown.camera}`, listed, at);
        stream.emit("comms.link", { connected: true }, { validAt: ut, deliveredAt: ut });
        stream.emit("comms.delay", { oneWaySeconds: delay }, at);
        if (catalogue) {
          stream.emit(
            "trackingStation.catalog",
            {
              entries: existing.map(({ id }) => ({
                vesselId: id,
                contact: CatalogContact.InContact,
              })),
            },
            at,
          );
        }
        stream.store.beginFrame();
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    return visibleText(view.container as HTMLElement);
  };
  /** Kerbcast lists only the cameras of the craft that is loaded. */
  const fly = async (next: Craft) => {
    flown = next;
    await act(async () => sidecar.setCameras([camera(next.camera)]));
  };
  const catalogued = (crafts: Craft[] | null) => {
    catalogue = crafts !== null;
    existing = crafts ?? [];
  };

  if (!heard) catalogued(null);
  await play(delay + 5);
  await act(async () => sidecar.removeCamera(UNHEARD_CAMERA));
  await play(delay + 5);
  expect(ds.getClient().cameras.map((c) => c.flightId)).toContain(UNHEARD_CAMERA);

  const pin = () => saves.at(-1)?.flightId;
  return { play, fly, catalogued, pin, saves, subscribed };
}

describe.each(SCREENS)("a pinned camera whose craft shares its name with another, on %s", (_name, on) => {
  it("stays pinned, and is asked for again, after a switch away and back", async () => {
    const r = await rig(on);
    expect(await r.play(1)).not.toMatch(/NO LINK/);

    await r.fly(OTHER);
    await r.play(45);
    expect(r.saves.map((c) => c.flightId)).toEqual([FLOWN.camera]);

    r.subscribed.mockClear();
    await r.fly(FLOWN);
    expect(await r.play(46)).not.toMatch(/NO LINK/);
    expect(r.saves.map((c) => c.flightId)).toEqual([FLOWN.camera]);
    for (const [flightId] of r.subscribed.mock.calls) expect(flightId).toBe(FLOWN.camera);
  });

  it("moves to the relaunched craft's camera once the catalogue no longer lists its own craft", async () => {
    const r = await rig(on);
    r.catalogued([FLOWN, OTHER, RELAUNCHED]);
    await r.fly(RELAUNCHED);
    await r.play(on.delay + 10);
    expect(r.pin()).toBe(FLOWN.camera);

    r.catalogued([OTHER, RELAUNCHED]);
    expect(await r.play(on.delay + 10)).not.toMatch(/NO LINK/);
    expect(r.pin()).toBe(RELAUNCHED.camera);
  });

  it("does not move before the catalogue has arrived", async () => {
    const r = await rig(on, false);
    await r.fly(OTHER);
    await r.play(on.delay + 10);
    expect(r.pin()).toBe(FLOWN.camera);
  });
});
