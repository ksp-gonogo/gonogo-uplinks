/**
 * A camera's stream on a screen with a telemetry clock is never handed on
 * undelayed, and never while its picture is newer than the time shown. Runs the
 * real stream hook, `KerbcastDataSource` and `ViewClock`; only the WebRTC
 * transport (`MockSidecar`) is faked.
 */

import { CameraKind } from "@ksp-gonogo/kerbcast";
import { MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { KerbcastProvider } from "@ksp-gonogo/kerbcast-react";
import { registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearUplinkHandles,
  render,
  setupStreamFixture,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { type ComponentType, Fragment, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KerbcastDataSource } from "../KerbcastDataSource.js";
import { forgetHistoryFrames } from "./historyFrame.js";
import {
  useDelayedKerbcastStream,
  useDelayedPlaybackStatus,
} from "./useDelayedKerbcastStream.js";

const RAW = { getVideoTracks: () => [{ kind: "video" }] } as unknown as MediaStream;

async function openFeed(
  Provider: ComponentType<{ children: ReactNode }>,
  { stamps }: { stamps: boolean },
) {
  const sidecar = new MockSidecar();
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(() =>
    Promise.resolve(MockSidecar.makeOfferResponse([])),
  );
  await ds.connect();
  sidecar.open();
  sidecar.setConnectionState("connected");
  sidecar.setCameras([{ flightId: 7, kind: CameraKind.Kerbal, cameraName: "Jebediah Kerman" }]);
  if (!stamps) vi.spyOn(ds, "frameStampFeed").mockReturnValue(null);
  const client = ds.getClient();
  const camera = client.camera(7);
  vi.spyOn(camera, "mediaStream", "get").mockReturnValue(RAW);
  vi.spyOn(camera, "on").mockImplementation((() => () => {}) as never);

  const streams: (MediaStream | null)[] = [];
  const statuses: string[] = [];
  function Feed(): null {
    streams.push(useDelayedKerbcastStream(7));
    statuses.push(useDelayedPlaybackStatus(7).kind);
    return null;
  }
  const open = () =>
    render(
      <Provider>
        <KerbcastProvider
          client={client}
          subscriptions={{
            acquire: ds.subscribeCamera.bind(ds),
            release: ds.unsubscribeCamera.bind(ds),
          }}
        >
          <Feed />
        </KerbcastProvider>
      </Provider>,
    );
  return { sidecar, streams, statuses, open };
}

afterEach(() => {
  clearUplinkHandles();
  act(() => forgetHistoryFrames());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The browser's track I/O, with a source that never hands out a frame, so the delay can be built. */
function installFakeWebCodecs() {
  vi.stubGlobal(
    "MediaStreamTrackProcessor",
    class {
      readable = {
        getReader: () => ({ read: () => new Promise(() => {}), cancel: () => Promise.resolve() }),
      };
    },
  );
  vi.stubGlobal(
    "MediaStreamTrackGenerator",
    class {
      writable = {
        getWriter: () => ({ write: () => Promise.resolve(), close: () => Promise.resolve() }),
      };
    },
  );
  vi.stubGlobal("MediaStream", class {});
}

describe("a camera's stream before its frames can be dated", () => {
  it("is never handed on undelayed on a screen with a telemetry clock", async () => {
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const feed = await openFeed(stream.Provider, { stamps: false });
    feed.open();
    await act(async () => {});

    expect(feed.streams).not.toContain(RAW);
    expect(feed.statuses).not.toContain("raw");
  });

  it("is handed on as it is on a screen with no telemetry clock", async () => {
    const feed = await openFeed(Fragment, { stamps: false });
    feed.open();
    await act(async () => {});

    expect(feed.streams.at(-1)).toBe(RAW);
  });
});

describe("a camera whose picture here is newer than the time shown", () => {
  it("is connecting until the time shown reaches the picture", async () => {
    installFakeWebCodecs();
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const feed = await openFeed(stream.Provider, { stamps: true });
    act(() => {
      feed.sidecar.fireFrameStamp({
        flightId: 7,
        rtpTimestamp: 9000,
        captureUt: 100.5,
        captureEpoch: 1,
      });
    });
    feed.open();
    const advance = (seconds: number) =>
      act(async () => {
        stream.wall.advanceBy(seconds);
        stream.store.beginFrame();
        await new Promise((r) => setTimeout(r, 20));
      });
    await advance(102);
    act(() => {
      stream.emit("comms.link", { connected: true }, { validAt: 102, deliveredAt: 102 });
    });
    await advance(0.1);
    expect(feed.streams.at(-1)).toBeNull();
    expect(feed.statuses.at(-1)).toBe("connecting");

    await advance(2.5);
    expect(feed.statuses.at(-1)).toBe("delayed");
    expect(feed.streams.at(-1)).not.toBeNull();
  });
});
