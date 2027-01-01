/**
 * A Camera Feed pinned to a camera network that is deleted, under signal delay.
 * The real data source, Kerbcast client and widget run against the mock
 * sidecar. The network's camera leaves the list and the network leaves the
 * saved networks, as a delete sends them.
 */
import { CameraKind, CommandVantageKind, type NetworkDefinition } from "@ksp-gonogo/kerbcast";
import { type MockCameraInit, MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { registerUplinkHandle, value } from "@ksp-gonogo/sitrep-sdk";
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

const START = 5000;
const DELAY = 39;
const NETWORK = 0xffff0001;
const REMADE = 0xffff0002;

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

function camera(flightId: number, name = "Relay eye"): MockCameraInit {
  return {
    flightId,
    kind: CameraKind.Command,
    cameraName: name,
    vesselName: name,
    commandCentre: { stationId: "ground:vessel:1", targets: [], network: { state: "ok", vantages: [] } },
  } as unknown as MockCameraInit;
}

function saved(flightId = NETWORK, networkId = "relay-eye", name = "Relay eye"): NetworkDefinition {
  return {
    networkId,
    name,
    flightId,
    revision: 1,
    vantages: [{ vantage: { kind: CommandVantageKind.Vessel, persistentId: 1 } }],
  };
}

interface Options {
  station?: boolean;
  /** Whether the sidecar has said what networks there are. */
  listed?: boolean;
}

async function rig({ station = false, listed = true }: Options = {}) {
  const sidecar = new MockSidecar();
  if (listed) sidecar.withNetworks([saved()], { editable: true });
  sidecar.addCamera(camera(NETWORK));
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  if (station) ds.attachBroker({ negotiate: (offer) => sidecar.negotiate(offer) });
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    MockSidecar.makeOfferResponse([NETWORK]),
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

  const saves: CameraFeedConfig[] = [];
  function Tile() {
    const [config, setConfig] = useState<CameraFeedConfig>({ flightId: NETWORK, showDebugInfo: false });
    return (
      <WidgetHost widgetId="camera-feed" instanceId="deleted-network">
        <CameraFeed
          id="deleted-network"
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
  /* The game time the network's one member lost its path home, while it has. */
  let lostUt: number | undefined;
  const play = async (seconds: number): Promise<string> => {
    for (let t = 0; t < seconds; t++) {
      ut += 1;
      const at = { validAt: ut - DELAY, deliveredAt: ut };
      await act(async () => {
        stream.wall.advanceBy(1);
        stream.emit("commandCentre.roster", [{ id: "stub", isHome: true }], at);
        stream.emit("commandCentre.separation", { pairs: [] }, at);
        stream.emit(
          "kerbcast.cameraSites",
          [
            {
              siteKey: "vessel:1",
              centre: "vessel:a",
              ...(lostUt === undefined
                ? { delaySeconds: value("s", DELAY) }
                : { delaySeconds: null, lostUt: value("s", lostUt) }),
            },
          ],
          at,
        );
        /* A craft is flown that carries none of the cameras, as when a network is watched from home. */
        stream.emit("kerbcast.flownCraft", { vesselId: "vessel:flown", cameraIds: [] }, at);
        stream.emit("comms.link", { connected: true }, { validAt: ut, deliveredAt: ut });
        stream.emit("comms.delay", { oneWaySeconds: DELAY }, at);
        stream.store.beginFrame();
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    return visibleText(view.container as HTMLElement);
  };
  /** The camera goes, and with it whatever the sidecar then says of the networks. */
  const lose = async (networks: NetworkDefinition[] | null) => {
    await act(async () => {
      sidecar.removeCamera(NETWORK);
      if (networks) sidecar.fireNetworkDefinitions(networks);
    });
  };

  await play(DELAY + 5);
  const cutLink = () => {
    lostUt = ut;
  };
  /* Everything the tile says, what is only announced included. */
  const said = () => view.container.textContent ?? "";
  return { ds, sidecar, play, lose, saves, cutLink, said, ut: () => ut };
}

describe.each([
  ["the main screen", false],
  ["a station", true],
])("a tile pinned to a deleted network, on %s", (_name, station) => {
  it("plays out the picture on its way, then reads NO CAMERA", async () => {
    const r = await rig({ station });

    await r.lose([]);
    expect(await r.play(DELAY - 5)).not.toMatch(/NO CAMERA/);

    const text = await r.play(15);
    expect(text).toMatch(/NO CAMERA/);
    expect(text).not.toMatch(/NO SIGNAL/);
    expect(r.said()).not.toMatch(/NO LINK/);
  });

  it("still reads NO LINK for a link lost before the deletion is known", async () => {
    const r = await rig({ station });

    r.cutLink();
    await r.lose([]);
    const during = await r.play(DELAY - 5);
    expect(during).toMatch(/NO LINK/);
    expect(during).not.toMatch(/NO CAMERA/);

    expect(await r.play(15)).toMatch(/NO CAMERA/);
    expect(r.said()).not.toMatch(/NO LINK/);
  });
});

describe("a tile pinned to a deleted network that was drawn one delay late", () => {
  it("has nothing left to play once the camera goes, and reads NO CAMERA without a second wait", async () => {
    const r = await rig();
    await act(async () => {
      r.sidecar.fireFrameStamp({
        flightId: NETWORK,
        rtpTimestamp: 9000,
        captureUt: r.ut() - DELAY - 0.2,
        captureEpoch: 1,
        fromRecord: true,
        restartCounter: 1,
        command: { siteKey: "vessel:1" },
      } as unknown as Parameters<MockSidecar["fireFrameStamp"]>[0]);
    });

    await r.lose([]);

    expect(await r.play(3)).toMatch(/NO CAMERA/);
  });
});

describe.each([
  ["the main screen", false],
  ["a station", true],
])("a tile pinned to a deleted network whose picture Kerbcast plays out, on %s", (_name, station) => {
  it("says what it said while the picture plays, and reads NO CAMERA when the feed ends", async () => {
    const r = await rig({ station });
    const stamp = () =>
      act(async () => {
        r.sidecar.fireFrameStamp({
          flightId: NETWORK,
          rtpTimestamp: 9000 + r.ut() * 90,
          captureUt: r.ut() - DELAY - 0.2,
          captureEpoch: 1,
          fromRecord: true,
          restartCounter: 1,
          command: { siteKey: "vessel:1" },
        } as unknown as Parameters<MockSidecar["fireFrameStamp"]>[0]);
      });
    await stamp();
    const before = await r.play(3);

    await act(async () => r.sidecar.fireNetworkDefinitions([]));
    for (let t = 0; t < DELAY - 2; t++) {
      await stamp();
      expect(await r.play(1)).toBe(before);
      expect(r.said()).not.toMatch(/NO CAMERA|NO SIGNAL|NO LINK/);
    }

    await r.lose(null);
    expect(await r.play(3)).toMatch(/NO CAMERA/);
    expect(r.said()).not.toMatch(/NO LINK/);
    expect(r.saves).toEqual([]);
  });
});

describe("a tile whose network's camera is gone for some other reason", () => {
  const untouched = async (r: Awaited<ReturnType<typeof rig>>) => {
    const text = await r.play(DELAY + 10);
    expect(text).not.toMatch(/NO CAMERA/);
    expect(text).toMatch(/NO SIGNAL|NO LINK/);
  };

  it("is unchanged where the saved networks have not arrived", async () => {
    const r = await rig({ listed: false });
    await r.lose(null);
    await untouched(r);
  });

  it("is unchanged where the network is still saved", async () => {
    const r = await rig();
    await r.lose([saved()]);
    await untouched(r);
  });

  it("is unchanged where the game is loading, and after it", async () => {
    const r = await rig();
    await act(async () => r.sidecar.setNetworksEditable(false));
    await r.lose([]);
    await act(async () => r.sidecar.setNetworksEditable(true));
    await untouched(r);
  });

  it("is unchanged where a new connection no longer lists it, as after a game restart", async () => {
    const r = await rig();
    /* The mock sends what it holds on every open, and has no call to change that silently. */
    (r.sidecar as unknown as { _networks: NetworkDefinition[] })._networks = [];
    await act(async () => r.sidecar.open());
    await r.lose(null);
    await untouched(r);
  });
});

describe("a deleted network made again under its name", () => {
  it("takes the tile, as a camera that comes back does", async () => {
    const r = await rig();
    await r.lose([]);
    await r.play(DELAY + 10);

    await act(async () => {
      r.sidecar.setCameras([camera(REMADE)]);
      r.sidecar.fireNetworkDefinitions([saved(REMADE, "relay-eye-2")]);
    });
    await r.play(5);

    expect(r.saves.at(-1)?.flightId).toBe(REMADE);
  });

  it("leaves the tile alone under another name", async () => {
    const r = await rig();
    await r.lose([]);
    await r.play(DELAY + 10);

    await act(async () => {
      r.sidecar.setCameras([camera(REMADE, "Other")]);
      r.sidecar.fireNetworkDefinitions([saved(REMADE, "other", "Other")]);
    });
    await r.play(5);

    expect(r.saves).toEqual([]);
  });
});
