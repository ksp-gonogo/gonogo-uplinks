/**
 * The crew face under a signal delay: what each frame Kerbcast stamps makes the
 * roster cell and the spotlight say. The stamps come over the real data
 * channel of `MockSidecar`, and the reasons change while the tile stays open.
 */

import { CameraKind, CrewLocation, type KerbcastCameraHandle } from "@ksp-gonogo/kerbcast";
import { MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import {
  registerUplinkHandle,
  SettingsProvider,
  SettingsService,
} from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearUplinkHandles,
  fireEvent,
  render,
  screen,
  setupStreamFixture,
  waitFor,
  within,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { ModalProvider } from "@ksp-gonogo/ui-kit";
import { expectNoA11yViolations } from "@ksp-gonogo/ui-kit/testing";
import { type ComponentType, Fragment, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CameraEndKeeper, END_CHECK_MS } from "../CameraEndKeeper.js";
import { forgetHistoryFrames, releaseHistoryWith } from "../CameraFeed/historyFrame.js";
import { PIPELINE_RELEASE_GRACE_MS } from "../hooks/useKerbcastStream.js";
import { KerbcastDataSource } from "../KerbcastDataSource.js";
import { KerbcastAvatarAugment } from "./index.js";

type Stamp = Parameters<MockSidecar["fireFrameStamp"]>[0] & {
  fromRecord?: boolean;
  undrawnReason?: string;
  still?: boolean;
  crewLocation?: CrewLocation;
};

const STILL: Partial<Stamp> = { fromRecord: true, still: true };
const NOT_SEATED: Partial<Stamp> = { fromRecord: true, undrawnReason: "notSeated" };
const NO_STILL: Partial<Stamp> = { fromRecord: true, undrawnReason: "noStill" };
const NO_RECORD: Partial<Stamp> = { fromRecord: true, undrawnReason: "noRecord" };
const WITHHELD: Partial<Stamp> = { undrawnReason: "withheld" };
const LIVE: Partial<Stamp> = {};

async function openFace(
  crewLocation: CrewLocation = CrewLocation.Seat,
  Provider: ComponentType<{ children: ReactNode }> = Fragment,
  stampedBeforeOpening = false,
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
  sidecar.setCameras([
    { flightId: 42, kind: CameraKind.Kerbal, cameraName: "Jebediah Kerman", crewLocation },
  ]);
  let ut = 100;
  const send = (fields: Partial<Stamp>) => {
    ut += 0.5;
    act(() => {
      sidecar.fireFrameStamp({
        flightId: 42,
        rtpTimestamp: ut * 90_000,
        captureUt: ut,
        captureEpoch: 1,
        ...fields,
      } as Stamp);
    });
    return ut;
  };
  if (stampedBeforeOpening) send(STILL);
  const service = new SettingsService();
  const page = (listed: boolean) => (
    <Provider>
      <CameraEndKeeper gate={ds.cameraEnds} />
      <SettingsProvider service={service}>
        <ModalProvider>
          {listed && <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />}
        </ModalProvider>
      </SettingsProvider>
    </Provider>
  );
  const { container, rerender } = render(page(true));
  const list = (listed: boolean) => rerender(page(listed));
  /* A face held behind the delay is hidden, and a hidden button has no accessible name to find it by. */
  const cell = await waitFor(() => {
    const button = container.querySelector("button");
    if (!button) throw new Error("no face");
    return button;
  });
  const openSpotlight = () => {
    fireEvent.click(cell);
    return screen.getByRole("dialog");
  };
  /* What Kerbcast's handle reports as its video arrives and stops, which jsdom never does. */
  const camera = ds.getClient().camera(42) as unknown as KerbcastCameraHandle & {
    _setHasSource(has: boolean): void;
    _setStalled(stalled: boolean): void;
  };
  return { sidecar, container, cell, send, openSpotlight, list, camera };
}

/** Moves a delayed screen on by `advance` seconds, and gives it telemetry stamped `ut` with `hear`. */
function driven(stream: ReturnType<typeof setupStreamFixture>) {
  const advance = (seconds: number) =>
    act(async () => {
      stream.wall.advanceBy(seconds);
      stream.store.beginFrame();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  const hear = (ut: number, timelineEpoch = 0) =>
    act(() => {
      stream.emit("comms.link", { connected: true }, { validAt: ut, deliveredAt: ut, timelineEpoch });
    });
  return { advance, hear };
}

/** Catches the frame callbacks of every `<video>`, and returns what puts the frame stamped at `ut` on one of them. */
function presentedFrames() {
  const waiting = new Map<HTMLVideoElement, Map<number, (now: number, metadata: object) => void>>();
  let asked = 0;
  Object.assign(HTMLVideoElement.prototype, {
    requestVideoFrameCallback(this: HTMLVideoElement, cb: (now: number, metadata: object) => void) {
      const own = waiting.get(this) ?? new Map();
      waiting.set(this, own.set(++asked, cb));
      return asked;
    },
    cancelVideoFrameCallback(this: HTMLVideoElement, handle: number) {
      waiting.get(this)?.delete(handle);
    },
  });
  return (video: HTMLVideoElement | null, ut?: number) =>
    act(async () => {
      const due = video ? [...(waiting.get(video)?.values() ?? [])] : [];
      if (video) waiting.delete(video);
      for (const cb of due) cb(performance.now(), ut === undefined ? {} : { rtpTimestamp: ut * 90_000 });
    });
}

afterEach(() => {
  for (const name of ["requestVideoFrameCallback", "cancelVideoFrameCallback"]) {
    Reflect.deleteProperty(HTMLVideoElement.prototype, name);
  }
  clearUplinkHandles();
  act(() => forgetHistoryFrames());
  vi.restoreAllMocks();
});

describe("the crew face, frame by frame", () => {
  it("shows the still as a plain picture, or the initial, through a changing sequence of frames in the roster cell", async () => {
    const { cell, send } = await openFace();
    const video = cell.querySelector("video");
    const seen: string[] = [];
    for (const frame of [WITHHELD, NO_STILL, STILL, NOT_SEATED, NO_RECORD, STILL, LIVE, STILL, LIVE]) {
      send(frame);
      seen.push(cell.textContent ?? "");
    }

    expect(seen).toEqual([
      "J",
      "J",
      "IVA",
      "J",
      "J",
      "IVA",
      "IVA",
      "IVA",
      "IVA",
    ]);
    expect(cell.querySelector("video")).toBe(video);
  });

  it("shows the still as a plain picture, or the initial, through the same sequence in an open spotlight", async () => {
    const { send, openSpotlight } = await openFace();
    const dialog = openSpotlight();
    const status = within(dialog).getByRole("status");
    const seen: Array<[string | null, string | null, boolean]> = [];
    for (const frame of [NO_STILL, STILL, NOT_SEATED, NO_RECORD, STILL, LIVE]) {
      send(frame);
      seen.push([
        within(dialog).queryByTestId("crew-avatar-placeholder")?.textContent ?? null,
        status.textContent,
        within(dialog).queryByText("IVA") !== null,
      ]);
    }

    expect(seen).toEqual([
      ["J", "", false],
      [null, "", true],
      ["J", "", false],
      [null, "RECORD: CANNOT DISPLAY THIS CRAFT'S FEED", false],
      [null, "", true],
      [null, "", true],
    ]);
  });

  it("never says a kerbal in a still is on EVA because the camera list has them there now", async () => {
    const { cell, send } = await openFace(CrewLocation.Eva);
    send(STILL);
    expect(cell.textContent).toBe("IVA");
    expect(cell.getAttribute("aria-label")).toBe("Spotlight Jebediah Kerman's seated face camera");

    send(NOT_SEATED);
    expect(cell.textContent).toBe("J");
    expect(cell.getAttribute("aria-label")).toBe("Spotlight Jebediah Kerman's face camera");
  });

  it("takes the location badge from the still that is shown, not when its stamp arrives", async () => {
    const { cell, send } = await openFace(CrewLocation.Eva);
    let edge = 0;
    const ticks = new Set<(ut: number) => void>();
    const stop = releaseHistoryWith(42, {
      confirmedEdgeUt: () => edge,
      onFrame: (cb: (ut: number) => void) => {
        ticks.add(cb);
        return () => ticks.delete(cb);
      },
    } as Parameters<typeof releaseHistoryWith>[1]);
    const ut = send(STILL);
    expect(cell.textContent).toBe("EVA");

    edge = ut;
    act(() => {
      for (const tick of [...ticks]) tick(ut);
    });
    expect(cell.textContent).toBe("IVA");
    stop();
  });

  it("moves the EVA badge with the frame that shows it, not when the camera list changes", async () => {
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const { sidecar, cell, send } = await openFace(CrewLocation.Seat, stream.Provider);
    const { advance, hear } = driven(stream);
    await advance(100.5);
    hear(100.5);
    send(LIVE);
    expect(cell.textContent).toBe("");
    await advance(4.1);
    expect(cell.textContent).toBe("IVA");

    act(() => {
      sidecar.updateCamera(42, { crewLocation: CrewLocation.Eva });
    });
    for (let i = 0; i < 8; i++) send(LIVE);
    expect(cell.textContent).toBe("IVA");
    expect(cell.getAttribute("aria-label")).toContain("seated face camera");

    hear(104.6);
    await advance(4.1);
    expect(cell.textContent).toBe("EVA");
    expect(cell.getAttribute("aria-label")).toContain("EVA face camera");
  });

  it("shows a face new to the camera list only once its first frame is released", async () => {
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const { cell, send } = await openFace(CrewLocation.Seat, stream.Provider);
    const { advance, hear } = driven(stream);
    const face = () => screen.queryByRole("button", { name: /face camera/i });
    await advance(100.5);
    hear(100.5);
    send(LIVE);
    expect(face()).toBeNull();
    expect(screen.getByTestId("crew-avatar-placeholder").textContent).toBe("J");

    await advance(4.1);
    expect(face()).toBe(cell);
    expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();
  });

  it("shows the initial, in the cell and the spotlight, while the picture here is newer than the time shown", async () => {
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const { cell, openSpotlight } = await openFace(CrewLocation.Seat, stream.Provider, true);
    const { advance, hear } = driven(stream);
    await advance(102);
    hear(102);
    await advance(0.1);
    const dialog = openSpotlight();
    expect(screen.getAllByTestId("crew-avatar-placeholder")).toHaveLength(2);
    expect(within(dialog).getByTestId("crew-avatar-placeholder").textContent).toBe("J");
    expect(within(dialog).queryByText("IVA")).toBeNull();

    await advance(2.5);
    expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();
    expect(cell.textContent).toBe("IVA");
    expect(within(dialog).queryByText("IVA")).not.toBeNull();
  });

  it("shows the initial again for a face that comes back on screen, until a frame arrives for it", async () => {
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const { send, list } = await openFace(CrewLocation.Seat, stream.Provider);
    const { advance, hear } = driven(stream);
    await advance(100.5);
    hear(100.5);
    send(STILL);
    await advance(4.1);
    expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();

    list(false);
    await act(() => new Promise<void>((r) => setTimeout(r, PIPELINE_RELEASE_GRACE_MS + 50)));
    list(true);
    expect(screen.getByTestId("crew-avatar-placeholder").textContent).toBe("J");

    hear(104.6);
    send(STILL);
    await advance(4.1);
    expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();
  });

  it("keeps the face through a remount that is over within a moment", async () => {
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const { send, list } = await openFace(CrewLocation.Seat, stream.Provider);
    const { advance, hear } = driven(stream);
    await advance(100.5);
    hear(100.5);
    send(STILL);
    await advance(4.1);

    list(false);
    list(true);
    await act(() => new Promise<void>((r) => setTimeout(r, PIPELINE_RELEASE_GRACE_MS + 50)));
    expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();
  });

  it.each([
    ["leaves the camera list", (sidecar: MockSidecar) => sidecar.setCameras([]), undefined],
    ["dies", (sidecar: MockSidecar) => sidecar.destroyCamera(42), "destroyed"],
  ])("keeps the face of a kerbal who %s until the delay has passed it", async (_, end, after) => {
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const { sidecar, cell, send } = await openFace(CrewLocation.Seat, stream.Provider);
    const { advance, hear } = driven(stream);
    const checked = () =>
      act(() => new Promise<void>((resolve) => setTimeout(resolve, END_CHECK_MS * 2)));
    await advance(100.5);
    hear(100.5);
    send(LIVE);
    await advance(4.1);
    hear(104.6);
    const feedState = () => screen.queryByTestId("kerbal-face-feed")?.dataset.feedState;
    const before = feedState();
    expect(before).toBeDefined();
    expect(before).not.toBe("destroyed");

    act(() => end(sidecar));
    await checked();
    await advance(3);
    hear(107.6);
    await checked();
    expect(screen.queryByRole("button", { name: /face camera/i })).toBe(cell);
    expect(feedState()).toBe(before);

    await advance(4);
    hear(111.6);
    await advance(4);
    await checked();
    expect(feedState()).toBe(after);
  });

  it("takes where the kerbal is from the frame when the frame says, over the camera list", async () => {
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const { cell, send } = await openFace(CrewLocation.Eva, stream.Provider);
    const { advance, hear } = driven(stream);
    await advance(100.5);
    hear(100.5);
    send({ crewLocation: CrewLocation.Seat });
    await advance(4.1);
    expect(cell.textContent).toBe("IVA");
  });

  it("shows a listed face before its first frame when there is no delay", async () => {
    const stream = setupStreamFixture({ delaySeconds: 0 });
    await openFace(CrewLocation.Seat, stream.Provider);
    const { advance, hear } = driven(stream);
    hear(100);
    await advance(0.1);
    expect(screen.getByRole("button", { name: /face camera/i })).not.toBeNull();
    expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();
  });

  it("shows the initial, in the cell and the spotlight, while a frame that is due has not been decoded", async () => {
    const stream = setupStreamFixture({ delaySeconds: 4 });
    const { cell, camera, send, openSpotlight } = await openFace(CrewLocation.Seat, stream.Provider);
    const { advance, hear } = driven(stream);
    act(() => {
      camera._setHasSource(true);
      camera._setStalled(true);
    });
    await advance(100.5);
    hear(100.5);
    send(LIVE);
    await advance(4.1);
    const dialog = openSpotlight();
    expect(screen.getAllByTestId("crew-avatar-placeholder")).toHaveLength(2);
    expect(within(dialog).queryByText("IVA")).toBeNull();

    act(() => camera._setStalled(false));
    expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();
    expect(screen.getByRole("button", { name: /face camera/i })).toBe(cell);
  });

  it("keeps the last picture, with no static over it, when the video stops", async () => {
    const { camera, send, openSpotlight } = await openFace();
    act(() => {
      camera._setHasSource(true);
      camera._setStalled(true);
      camera._setStalled(false);
    });
    send(LIVE);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));
    act(() => camera._setStalled(true));
    openSpotlight();
    expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();
    expect(camera.showStatic).toBe(false);
  });

  it("shows the initial while Kerbcast has no video of a kerbal who was on screen", async () => {
    const { camera, send } = await openFace();
    vi.spyOn(camera, "mediaStream", "get").mockReturnValue({} as MediaStream);
    act(() => camera._setHasSource(true));
    send(LIVE);
    expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();

    act(() => camera._setHasSource(false));
    expect(screen.getByTestId("crew-avatar-placeholder").textContent).toBe("J");
  });

  describe("after a quickload", () => {
    /* A face on screen four seconds late, then the game taken back to UT 50. The stamp of the first frame since is due. */
    async function reloaded(fields: Partial<Stamp> = LIVE) {
      const present = presentedFrames();
      const stream = setupStreamFixture({ delaySeconds: 4 });
      const face = await openFace(CrewLocation.Seat, stream.Provider);
      const { advance, hear } = driven(stream);
      const video = () => face.cell.querySelector("video");
      await advance(100.5);
      hear(100.5);
      const before = face.send(LIVE);
      await advance(4.1);
      await present(video(), before);
      expect(screen.queryByTestId("crew-avatar-placeholder")).toBeNull();

      hear(50, 1);
      await advance(0.1);
      expect(screen.getByTestId("crew-avatar-placeholder").textContent).toBe("J");
      const after = face.send({ captureUt: 50, captureEpoch: 2, ...fields });
      await advance(4.1);
      let heard = 54.2;
      /* The link as the telemetry of the loaded game says it, heard and then shown one delay later. */
      const link = async (connected: boolean) => {
        heard += 0.1;
        act(() => {
          stream.emit("comms.link", { connected }, { validAt: heard, deliveredAt: heard, timelineEpoch: 1 });
        });
        await advance(4.2);
        heard += 4.2;
      };
      return { ...face, present, video, before, after, advance, link };
    }
    const initials = () => screen.queryAllByTestId("crew-avatar-placeholder").length;

    it("shows the initial until a frame of the loaded game is on screen, not the face from before it", async () => {
      const { cell, present, video, before, after } = await reloaded();
      expect(initials()).toBe(1);
      expect(screen.queryByRole("button", { name: /face camera/i })).toBeNull();
      await present(video(), before);
      expect(initials()).toBe(1);

      await present(video(), after);
      expect(initials()).toBe(0);
      expect(screen.getByRole("button", { name: /face camera/i })).toBe(cell);
    });

    it("does the same in the spotlight, on the spotlight's own video", async () => {
      const { openSpotlight, present, video, before, after } = await reloaded();
      const dialog = openSpotlight();
      const large = dialog.querySelector("video");
      await present(large, before);
      await present(video(), after);
      expect(within(dialog).getByTestId("crew-avatar-placeholder").textContent).toBe("J");

      await present(large, after);
      expect(initials()).toBe(0);
    });

    it("shows the still of the loaded game once it is on screen", async () => {
      const { present, video, before, after } = await reloaded(STILL);
      await present(video(), before);
      expect(initials()).toBe(1);
      await present(video(), after);
      expect(initials()).toBe(0);
    });

    it("gives the spotlight its message when the loaded game's first frame has no picture", async () => {
      const { openSpotlight, present, after } = await reloaded(NO_RECORD);
      const dialog = openSpotlight();
      await present(dialog.querySelector("video"), after);
      expect(within(dialog).getByRole("status").textContent).toBe(
        "RECORD: CANNOT DISPLAY THIS CRAFT'S FEED",
      );
    });

    it("holds the spotlight's initial through a loss of link that replaces its video", async () => {
      const { openSpotlight, present, before, after, advance, link } = await reloaded();
      const dialog = openSpotlight();
      await link(false);
      expect(within(dialog).getByTestId("crew-spotlight-static")).not.toBeNull();
      await link(true);
      await advance(0.1);
      const large = dialog.querySelector("video");
      await present(large, before);
      expect(within(dialog).getByTestId("crew-avatar-placeholder").textContent).toBe("J");
      await present(large, after);
      expect(within(dialog).queryByTestId("crew-avatar-placeholder")).toBeNull();
    });

    it("keeps the video painted under the initial, so a browser goes on reporting its frames", async () => {
      const { cell, video } = await reloaded();
      expect(getComputedStyle(cell).visibility).toBe("hidden");
      expect(getComputedStyle(video() as HTMLVideoElement).visibility).toBe("visible");
    });
  });

  it("raises no stale or stalled label on two stills a second", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { container, send, openSpotlight } = await openFace();
      const dialog = openSpotlight();
      for (let i = 0; i < 20; i++) {
        send(STILL);
        act(() => {
          vi.advanceTimersByTime(500);
        });
        expect(`${container.textContent}${dialog.textContent}`).not.toMatch(/STALE|STALLED/i);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("has no accessibility violations with a still or the initial", async () => {
    const { container, send } = await openFace();
    send(STILL);
    await expectNoA11yViolations(container);
    send(NOT_SEATED);
    await expectNoA11yViolations(container);
  });
});
