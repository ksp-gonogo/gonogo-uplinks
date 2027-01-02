/**
 * One camera's delayed feed with its frames and stamps handed out by the test.
 * Runs the real delayed stream hook, `KerbcastDataSource`, delay pipeline and
 * `ViewClock`; only the WebRTC transport (`MockSidecar`) and the browser's
 * WebCodecs track I/O are faked.
 */

import { CameraKind, type CameraState, CrewLocation } from "@ksp-gonogo/kerbcast";
import { type MockCameraInit, MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { KerbcastProvider } from "@ksp-gonogo/kerbcast-react";
import {
  registerUplinkHandle,
  SettingsProvider,
  SettingsService,
  useViewClockOptional,
  type ViewClockLike,
} from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  render,
  setupStreamFixture,
} from "@ksp-gonogo/sitrep-sdk/testing";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { KerbcastDataSource } from "../KerbcastDataSource.js";
import { useDelayedKerbcastStream } from "../CameraFeed/useDelayedKerbcastStream.js";
import { GroundFeedClockContext, useGroundCameraClock } from "../CameraFeed/groundFeedClock.js";
import { releaseBySite } from "../CameraFeed/networkRelease.js";

interface StampFields {
  utShift?: number;
  undrawnReason?: string;
  fromRecord?: boolean;
  captureEpoch?: number;
  siteKey?: string;
}

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    length: m.size,
    clear: () => m.clear(),
    key: () => null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  } as Storage;
}

interface FakeFrame {
  label: string;
  metadata(): { rtpTimestamp: number };
  close(): void;
}

/** A raw stream whose one video track hands out frames as the test pushes them. */
function fakeTrack() {
  const queue: FakeFrame[] = [];
  let pending: ((r: { done: false; value: FakeFrame }) => void) | null = null;
  return {
    kind: "video" as const,
    push(frame: FakeFrame) {
      if (pending) {
        const resolve = pending;
        pending = null;
        resolve({ done: false, value: frame });
      } else queue.push(frame);
    },
    read(): Promise<{ done: false; value: FakeFrame }> {
      const next = queue.shift();
      if (next) return Promise.resolve({ done: false, value: next });
      return new Promise((resolve) => {
        pending = resolve;
      });
    },
  };
}

function installFakeWebCodecs() {
  class FakeProcessor {
    readable: { getReader(): unknown };
    constructor(init: { track: MediaStreamTrack }) {
      const track = init.track as unknown as ReturnType<typeof fakeTrack>;
      this.readable = {
        getReader: () => ({
          read: () => track.read(),
          cancel: () => Promise.resolve(),
        }),
      };
    }
  }
  class FakeGenerator {
    static instances: FakeGenerator[] = [];
    written: FakeFrame[] = [];
    writable: { getWriter(): unknown };
    constructor() {
      FakeGenerator.instances.push(this);
      this.writable = {
        getWriter: () => ({
          write: (frame: FakeFrame) => {
            this.written.push(frame);
            return Promise.resolve();
          },
          close: () => Promise.resolve(),
        }),
      };
    }
  }
  class FakeMediaStream {
    constructor(public tracks: unknown[] = []) {}
    getVideoTracks() {
      return this.tracks;
    }
  }
  vi.stubGlobal("MediaStreamTrackProcessor", FakeProcessor);
  vi.stubGlobal("MediaStreamTrackGenerator", FakeGenerator);
  vi.stubGlobal("MediaStream", FakeMediaStream);
  return { FakeGenerator };
}

const KERBAL: Omit<MockCameraInit, "flightId"> = {
  kind: CameraKind.Kerbal,
  cameraName: "Jebediah Kerman",
  crewLocation: CrewLocation.Seat,
};

interface RigOptions {
  delaySeconds?: number;
  /** The camera watched, always under id 42. */
  camera?: Omit<MockCameraInit, "flightId">;
  /** For a camera network: how long a frame seen from each site is held. */
  siteDelays?: Record<string, number>;
}

/** Mounts nothing until `mount` is called, so a test can stamp frames before the feed is watched. */
export async function delayedFeedRig({ delaySeconds = 4, camera: init = KERBAL, siteDelays }: RigOptions = {}) {
  const { FakeGenerator } = installFakeWebCodecs();
  const track = fakeTrack();
  const rawStream = {
    getVideoTracks: () => [track],
  } as unknown as MediaStream;

  const sidecar = new MockSidecar();
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(() =>
    Promise.resolve(MockSidecar.makeOfferResponse([])),
  );
  await ds.connect();
  sidecar.open();
  sidecar.setConnectionState("connected");
  sidecar.setCameras([{ flightId: 42, ...init }]);

  const client = ds.getClient();
  if (!client) throw new Error("no kerbcast client");
  const camera = client.camera(42);
  vi.spyOn(camera, "mediaStream", "get").mockReturnValue(rawStream);
  vi.spyOn(camera, "on").mockImplementation((() => () => {}) as never);

  /* One stamp of this camera's: frame `n`, shot at UT 100 + n / 25, in restart count `run`. */
  const stamp = (
    n: number,
    run: number,
    fields: StampFields = {},
  ) =>
    sidecar.fireFrameStamp({
      flightId: 42,
      rtpTimestamp: 9000 + n * 3600,
      captureUt: 100 + n / 25 + (fields.utShift ?? 0),
      captureEpoch: fields.captureEpoch ?? 1,
      ...(fields.fromRecord ? { fromRecord: true } : {}),
      ...(run === 0 ? {} : { restartCounter: run }),
      ...(fields.undrawnReason
        ? { undrawnReason: fields.undrawnReason }
        : {}),
      ...(fields.siteKey ? { command: { siteKey: fields.siteKey } } : {}),
    } as Parameters<MockSidecar["fireFrameStamp"]>[0]);
  const frame = (n: number): FakeFrame => ({
    label: `frame ${n}`,
    metadata: () => ({ rtpTimestamp: 9000 + n * 3600 }),
    close: () => {},
  });

  /* Read by the view clock on every frame, so a test may correct the delay mid-flight. */
  const link = { delaySeconds };
  const stream = setupStreamFixture(link);
  const shown: { stream: MediaStream | null } = { stream: null };
  function Feed(): null {
    shown.stream = useDelayedKerbcastStream(42);
    return null;
  }
  /* The clock the camera feed widget gives a network's picture: each site's frames at that site's delay. */
  function AtItsSite({ children }: { children: ReactNode }) {
    const clock = useGroundCameraClock(
      useViewClockOptional() as ViewClockLike | undefined,
      0,
      siteDelays !== undefined,
      (nowUt) => releaseBySite(ds.frameSites(42), nowUt, (key) => siteDelays?.[key] ?? null),
    );
    return <GroundFeedClockContext.Provider value={clock}>{children}</GroundFeedClockContext.Provider>;
  }
  const service = new SettingsService(memoryStorage());
  const mount = () => {
    render(
      <stream.Provider>
        <SettingsProvider service={service}>
          <KerbcastProvider client={client} subscriptions={{
              acquire: ds.subscribeCamera.bind(ds),
              release: ds.unsubscribeCamera.bind(ds),
            }}
          >
            <AtItsSite>
              <Feed />
            </AtItsSite>
          </KerbcastProvider>
        </SettingsProvider>
      </stream.Provider>,
    );
    stream.wall.advanceBy(100.9);
    act(() => {
      stream.emit(
        "comms.link",
        { connected: true },
        { validAt: 100.9, deliveredAt: 100.9 },
      );
      sidecar.fireSettingsState({
        throttleMainScreen: false,
        captureUt: 100,
        captureEpoch: 1,
        timeWarpRate: 1,
      });
    });
    act(() => stream.store.beginFrame());
  };

  /* A stamp and its frame arriving together, the frame read before anything re-renders. */
  const arrive = async (
    n: number,
    run: number,
    f: FakeFrame,
    fields: number | StampFields = {},
  ) => {
    await act(async () => {
      stamp(n, run, typeof fields === "number" ? { utShift: fields } : fields);
      track.push(f);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
  };

  /* Real time passing on this screen, with telemetry arriving and one drawn frame at the end of it. */
  let now = 100.9;
  let timelineEpoch = 0;
  const pass = async (seconds: number) => {
    stream.wall.advanceBy(seconds);
    now += seconds;
    await act(async () => {
      stream.emit("comms.link", { connected: true }, { validAt: now, deliveredAt: now, timelineEpoch });
      stream.store.beginFrame();
      await new Promise((r) => setTimeout(r, 20));
    });
  };

  /* The game goes back `seconds` onto a new timeline, as this screen's telemetry says it. */
  const quickload = async (seconds: number) => {
    now -= seconds;
    timelineEpoch += 1;
    await pass(0);
  };

  /* The label of every frame put on screen so far, in order. */
  const drawn = () => FakeGenerator.instances.flatMap((g) => g.written.map((f) => f.label));

  const shownAfterTheDelay = async () => {
    for (let i = 0; i < 12; i += 1) {
      await pass(0.5);
    }
    return drawn();
  };

  /* A stamp as Kerbcast sent it, arriving with its frame; the frame is labelled by the caller. */
  const deliver = async (
    content: Record<string, unknown> & { rtpTimestamp: number },
    label: string,
  ) => {
    await act(async () => {
      sidecar.fireFrameStamp({ ...content, flightId: 42 } as Parameters<
        MockSidecar["fireFrameStamp"]
      >[0]);
      track.push({
        label,
        metadata: () => ({ rtpTimestamp: content.rtpTimestamp }),
        close: () => {},
      });
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
  };

  const change = (state: Partial<CameraState>) => act(async () => sidecar.updateCamera(42, state));

  /* The ~1 Hz capture clock, which a scene change or a load moves to a new epoch. */
  const captureClock = (captureUt: number, captureEpoch: number) =>
    act(async () => {
      sidecar.fireSettingsState({ throttleMainScreen: false, captureUt, captureEpoch, timeWarpRate: 1 });
    });

  return { change, captureClock, ut: () => now, stamp, frame, mount, arrive, deliver, pass, quickload, link, shown, drawn, shownAfterTheDelay };
}
