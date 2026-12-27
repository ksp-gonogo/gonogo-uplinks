/**
 * The crew-status face is delayed like every other picture from the craft: its
 * frames are released against the same view clock the part cameras use. Runs
 * the real augment, real `KerbcastDataSource`, real delay hooks and a real
 * `ViewClock`; only the WebRTC transport (`MockSidecar`) and the browser's
 * WebCodecs track I/O are faked, as in the stream-delay tests.
 */

import { CameraKind, CrewLocation } from "@ksp-gonogo/kerbcast";
import { MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import {
  registerUplinkHandle,
  SettingsProvider,
  SettingsService,
} from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearUplinkHandles,
  render,
  screen,
  waitFor,
  setupStreamFixture,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { ModalProvider } from "@ksp-gonogo/ui-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KerbcastDataSource } from "../KerbcastDataSource.js";
import { KerbcastAvatarAugment } from "./index.js";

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
  close(): void;
}

/** A raw face stream whose one video track hands out frames as the test pushes them. */
function fakeFaceTrack() {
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
      const track = init.track as unknown as ReturnType<typeof fakeFaceTrack>;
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

/** Mounts the avatar of a seated kerbal whose face camera streams `track`, under a one-way delay of `delaySeconds`. */
async function mountFace(delaySeconds: number) {
  const { FakeGenerator } = installFakeWebCodecs();
  const track = fakeFaceTrack();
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
  sidecar.setCameras([
    {
      flightId: 42,
      kind: CameraKind.Kerbal,
      cameraName: "Jebediah Kerman",
      crewLocation: CrewLocation.Seat,
    },
  ]);

  /* A sidecar that sends no per-frame stamps: frames are dated from the ~1 Hz capture clock. */
  vi.spyOn(ds, "frameStampFeed").mockReturnValue(null);

  const client = ds.getClient();
  if (!client) throw new Error("no kerbcast client");
  const camera = client.camera(42);
  const streamListeners = new Set<(s: unknown) => void>();
  vi.spyOn(camera, "mediaStream", "get").mockReturnValue(rawStream);
  vi.spyOn(camera, "on").mockImplementation(((
    event: string,
    cb: (s: unknown) => void,
  ) => {
    if (event !== "stream") return () => {};
    streamListeners.add(cb);
    return () => streamListeners.delete(cb);
  }) as never);

  const stream = setupStreamFixture({ delaySeconds });
  const service = new SettingsService(memoryStorage());
  render(
    <stream.Provider>
      <SettingsProvider service={service}>
        <ModalProvider>
          <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
        </ModalProvider>
      </SettingsProvider>
    </stream.Provider>,
  );
  /* The face is hidden until the screen has a time to show, and a hidden button has no accessible name. */
  await waitFor(() => expect(document.querySelector("button")).not.toBeNull());

  /* The game is at UT 100.9 and the face was captured at UT 100. */
  stream.wall.advanceBy(100.9);
  act(() => {
    stream.emit("comms.link", { connected: true }, { validAt: 100.9, deliveredAt: 100.9 });
    sidecar.fireSettingsState({
      throttleMainScreen: false,
      captureUt: 100,
      captureEpoch: 0,
      timeWarpRate: 1,
    });
    for (const cb of streamListeners) cb(rawStream);
  });
  stream.store.beginFrame();

  const frame: FakeFrame = { label: "face", close: () => {} };
  const shown = async () => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    return FakeGenerator.instances.some((g) => g.written.includes(frame));
  };
  return { stream, track, frame, shown };
}

afterEach(() => {
  clearUplinkHandles();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("KerbcastAvatarAugment: the face is delayed like the craft's other pictures", () => {
  it("shows a frame at once when there is no delay", async () => {
    const { track, frame, shown, stream } = await mountFace(0);
    track.push(frame);
    stream.store.beginFrame();
    expect(await shown()).toBe(true);
  });

  it("shows the frame 4 s late under a 4 s one-way delay", async () => {
    const { track, frame, shown, stream } = await mountFace(4);
    track.push(frame);
    stream.store.beginFrame();
    expect(await shown()).toBe(false);

    stream.wall.advanceBy(3);
    stream.store.beginFrame();
    expect(await shown()).toBe(false);

    stream.wall.advanceBy(1);
    stream.store.beginFrame();
    expect(await shown()).toBe(true);
  });
});
