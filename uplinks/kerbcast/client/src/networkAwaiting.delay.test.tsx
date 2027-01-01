/**
 * A Camera Feed on a camera network told to watch a craft none of its members
 * can see yet, under signal delay. The real data source, Kerbcast client and
 * widget run against the mock sidecar, which stamps each frame with the craft
 * it is aimed at, and the networks reading arrives as the mod publishes it.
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
const OLD = 101;
const NEW = 303;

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
    commandTrack: { ut: 0, hasFix: false, occluded: false, sunlit: false, frameHeightPx: 720, framingFits: true, events: [] },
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
  delay?: number;
}

async function rig({ station = false, delay = DELAY }: Options = {}) {
  const sidecar = new MockSidecar();
  sidecar.withNetworks([saved()], { editable: true });
  sidecar.addCamera(camera(NETWORK));
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  if (station) ds.attachBroker({ negotiate: (offer) => sidecar.negotiate(offer) });
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    MockSidecar.makeOfferResponse([NETWORK]),
  );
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

  function Tile() {
    const [config, setConfig] = useState<CameraFeedConfig>({ flightId: NETWORK, showDebugInfo: false });
    return (
      <WidgetHost widgetId="camera-feed" instanceId="deleted-network">
        <CameraFeed
          id="deleted-network"
          config={config}
          onConfigChange={(next) => setConfig(next as CameraFeedConfig)}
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
  let rtp = 0;
  let subject = OLD;
  /* The plugin's own flag on a frame: this camera has had no position for its craft since it started. */
  let unplaced = false;
  /* What the mod says of the network: the craft awaited, or `undefined` for a mod that sends no such field. */
  let awaited: number | null | undefined = null;
  const reading = () => ({
    craft: [],
    networks: [
      {
        cameraId: NETWORK,
        members: [{ siteKey: "vessel:1", craftId: 1, state: "ok", occluder: null, onAir: true }],
        ...(awaited === undefined ? {} : { awaitedCraftId: awaited }),
      },
    ],
  });
  let sent: ReturnType<typeof reading> | undefined;
  const play = async (seconds: number): Promise<string> => {
    for (let t = 0; t < seconds; t++) {
      ut += 1;
      const at = { validAt: ut - delay, deliveredAt: ut };
      await act(async () => {
        stream.wall.advanceBy(1);
        stream.emit("commandCentre.roster", [{ id: "stub", isHome: true }], at);
        stream.emit("commandCentre.separation", { pairs: [] }, at);
        stream.emit(
          "kerbcast.cameraSites",
          [{ siteKey: "vessel:1", centre: "vessel:a", delaySeconds: value("s", delay) }],
          at,
        );
        /* Sent on only when it differs, as the game sends it. */
        if (JSON.stringify(sent) !== JSON.stringify(reading())) {
          sent = reading();
          stream.emit("kerbcast.networks", sent, { validAt: ut, deliveredAt: ut });
        }
        stream.emit("comms.link", { connected: true }, { validAt: ut, deliveredAt: ut });
        stream.emit("comms.delay", { oneWaySeconds: delay }, at);
        rtp += 90_000;
        sidecar.fireFrameStamp({
          flightId: NETWORK,
          rtpTimestamp: rtp,
          captureUt: ut,
          captureEpoch: 1,
          command: {
            subjectPersistentId: subject,
            siteKey: "vessel:1",
            hasFix: false,
            frameHeightPx: 720,
            framingFits: true,
            occluded: false,
            sunlit: false,
            waitingForTarget: unplaced,
          },
        } as never);
        stream.store.beginFrame();
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    return visibleText(view.container as HTMLElement);
  };

  /* jsdom decodes nothing, so a picture is a video whose time moves, on a stream the handle is given. */
  vi.spyOn(HTMLMediaElement.prototype, "currentTime", "get").mockImplementation(() => performance.now());
  vi.stubGlobal("RTCRtpScriptTransform", class {});
  vi.stubGlobal(
    "Worker",
    class {
      onmessage = null;
      postMessage() {}
    },
  );
  Object.defineProperty(ds.getClient(), "encodedTransformPath", { configurable: true, get: () => "script" });
  await play(delay + 5);
  const handle = ds.getClient().camera(NETWORK) as unknown as {
    _setHasSource(has: boolean): void;
    _setOutput(stream: MediaStream | null): void;
    _setStalled(stalled: boolean): void;
  };
  await act(async () => {
    handle._setHasSource(true);
    handle._setOutput({ getTracks: () => [], getVideoTracks: () => [] } as unknown as MediaStream);
    handle._setStalled(false);
  });
  await play(3);
  return {
    play,
    container: view.container as HTMLElement,
    unplace: () => {
      unplaced = true;
    },
    /** The order reaches the network, which cannot act on it yet. */
    order(craft: number | null | undefined) {
      awaited = craft;
    },
    /** The camera turns to `craft`, and the mod has nothing left to wait for. */
    turn(craft: number) {
      subject = craft;
      awaited = null;
    },
  };
}

describe.each([
  ["the main screen", { station: false }],
  ["a station", { station: true }],
])("a network told to watch a craft it cannot see yet, on %s", (_name, on) => {
  it("reads WAITING FOR TARGET from when the order shows until the new craft is in the picture", async () => {
    const r = await rig(on);

    r.order(NEW);
    expect(await r.play(DELAY - 2)).not.toMatch(/Waiting for target/i);
    expect(await r.play(5)).toMatch(/Waiting for target/i);

    r.turn(NEW);
    expect(await r.play(DELAY - 5)).toMatch(/Waiting for target/i);
    expect(await r.play(10)).not.toMatch(/Waiting for target/i);
  });
});

describe("the feed's own waiting badge", () => {
  /* Nothing is laid out here, so what is checked is the styles that decide whether the words are cut. */
  it("is shown whole however narrow the picture", async () => {
    const r = await rig({ delay: 0 });
    r.unplace();
    await r.play(3);

    const words = r.container.querySelector("[data-waiting-for-target]");
    expect(words?.textContent).toBe("Waiting for target");
    const badge = words?.closest('[role="status"]');
    const style = badge && getComputedStyle(badge);
    expect(style?.whiteSpace).toBe("normal");
    expect(style?.maxWidth).toBe("calc(100% - 108px)");
  });
});

describe("a network's waiting line", () => {
  /* Nothing is laid out here, so what is checked is the styles that keep it whole and clear of the controls. */
  it("wraps between the controls rather than being cut short", async () => {
    const r = await rig({ delay: 0 });
    r.order(NEW);
    await r.play(3);

    const line = [...r.container.querySelectorAll<HTMLElement>('[role="status"]')].find((el) =>
      /waiting for target/i.test(el.textContent ?? ""),
    );
    expect(line?.style.whiteSpace).not.toBe("nowrap");
    expect(line?.style.maxWidth).toBe("calc(100% - 108px)");
  });

  it("shows at once with no signal delay", async () => {
    const r = await rig({ delay: 0 });
    r.order(NEW);
    expect(await r.play(3)).toMatch(/Waiting for target/i);
    r.turn(NEW);
    expect(await r.play(3)).not.toMatch(/Waiting for target/i);
  });

  it("is not drawn from a mod that does not say what it awaits", async () => {
    const r = await rig({ delay: 0 });
    r.order(undefined);
    expect(await r.play(5)).not.toMatch(/Waiting for target/i);
  });

  it("goes when the order is cancelled", async () => {
    const r = await rig({ delay: 0 });
    r.order(NEW);
    await r.play(3);
    r.order(null);
    expect(await r.play(3)).not.toMatch(/Waiting for target/i);
  });

  it("is not drawn over a picture that already shows the craft asked for", async () => {
    const r = await rig({ delay: 0 });
    r.order(OLD);
    expect(await r.play(5)).not.toMatch(/Waiting for target/i);
  });
});
