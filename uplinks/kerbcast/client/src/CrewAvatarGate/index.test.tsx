/**
 * KerbcastAvatarAugment: the crew-status.avatar filler.
 *
 * Exercises the real component against a real `KerbcastDataSource`, with
 * only the WebRTC transport faked by the SDK's canonical `MockSidecar` (mock
 * at the boundary, not the module).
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
  fireEvent,
  render,
  type StreamFixture,
  screen,
  setupStreamFixture,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { ModalProvider } from "@ksp-gonogo/ui-kit";
import { expectNoA11yViolations } from "@ksp-gonogo/ui-kit/testing";
import type { ReactNode } from "react";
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

function Wrapper({
  embedded,
  stream,
  children,
}: {
  embedded?: boolean;
  stream?: StreamFixture;
  children: ReactNode;
}) {
  const service = new SettingsService(memoryStorage());
  if (embedded !== undefined)
    service.set("kerbcast.embeddedFacecams", embedded);
  const tree = (
    <SettingsProvider service={service}>
      <ModalProvider>{children}</ModalProvider>
    </SettingsProvider>
  );
  return stream ? <stream.Provider>{tree}</stream.Provider> : tree;
}

async function connectedDataSource(): Promise<{
  sidecar: MockSidecar;
  ds: KerbcastDataSource;
}> {
  const sidecar = new MockSidecar();
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(() =>
    Promise.resolve(MockSidecar.makeOfferResponse([])),
  );
  await ds.connect();
  sidecar.open();
  sidecar.setConnectionState("connected");
  return { sidecar, ds };
}

afterEach(() => {
  clearUplinkHandles();
  vi.restoreAllMocks();
});

describe("KerbcastAvatarAugment: embedded-facecam kill-switch gate", () => {
  it("shows the initial when the switch is OFF, the subscribing child never mounts", () => {
    const { container } = render(
      <Wrapper embedded={false}>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );
    expect(container.querySelector("button")).toBeNull();
    expect(screen.getByTestId("crew-avatar-placeholder").textContent).toBe("J");
  });

  it("shows the initial when ON but no kerbcast handle is registered", () => {
    const { container } = render(
      <Wrapper embedded>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );
    expect(container.querySelector("button")).toBeNull();
    expect(screen.getByTestId("crew-avatar-placeholder").textContent).toBe("J");
  });
});

describe("KerbcastAvatarAugment: kerbal correlation", () => {
  it("shows the initial when the kerbal has no matching camera (not seated)", async () => {
    const { sidecar } = await connectedDataSource();
    sidecar.setCameras([
      { flightId: 1, kind: CameraKind.Kerbal, cameraName: "Bill Kerman" },
    ]);

    const { container } = render(
      <Wrapper embedded>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );

    // Give the cameras-change subscription a tick to settle, then confirm
    // only the placeholder rendered for the unmatched kerbal.
    await Promise.resolve();
    expect(container.querySelector("button")).toBeNull();
    expect(screen.getByTestId("crew-avatar-placeholder").textContent).toBe("J");
  });

  it("renders the live face with an IVA badge for a seated kerbal camera", async () => {
    const { sidecar } = await connectedDataSource();
    sidecar.setCameras([
      {
        flightId: 42,
        kind: CameraKind.Kerbal,
        cameraName: "Jebediah Kerman",
        crewLocation: CrewLocation.Seat,
      },
    ]);

    render(
      <Wrapper embedded>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );

    await screen.findByRole("button", {
      name: /spotlight jebediah kerman's seated face camera/i,
    });
    expect(screen.getByText("IVA")).not.toBeNull();
  });

  it("renders an EVA badge instead once the same kerbal's camera flips to EVA", async () => {
    const { sidecar } = await connectedDataSource();
    sidecar.setCameras([
      {
        flightId: 42,
        kind: CameraKind.Kerbal,
        cameraName: "Jebediah Kerman",
        crewLocation: CrewLocation.Eva,
      },
    ]);

    render(
      <Wrapper embedded>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );

    await screen.findByRole("button", {
      name: /spotlight jebediah kerman's eva face camera/i,
    });
    expect(screen.getByText("EVA")).not.toBeNull();
  });

  it("ignores a part camera that happens to share the kerbal's cameraName", async () => {
    const { sidecar } = await connectedDataSource();
    sidecar.setCameras([
      { flightId: 1, kind: CameraKind.Part, cameraName: "Jebediah Kerman" },
    ]);

    const { container } = render(
      <Wrapper embedded>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );

    await Promise.resolve();
    expect(container.querySelector("button")).toBeNull();
  });
});

describe("KerbcastAvatarAugment: the craft's link", () => {
  const FACE = /spotlight jebediah kerman's face camera/i;

  async function seatedAvatar() {
    const { sidecar } = await connectedDataSource();
    sidecar.setCameras([
      {
        flightId: 42,
        kind: CameraKind.Kerbal,
        cameraName: "Jebediah Kerman",
        crewLocation: CrewLocation.Seat,
      },
    ]);
    const stream = setupStreamFixture();
    render(
      <Wrapper embedded stream={stream}>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );
    act(() => {
      stream.emit("kerbcast.cameras", []);
      stream.store.beginFrame();
    });
    return stream;
  }

  it("shows the face while the link is up or not yet reported", async () => {
    const stream = await seatedAvatar();
    await screen.findByRole("button", { name: FACE });

    act(() => {
      stream.emit("comms.link", { connected: true });
    });
    expect(screen.getByRole("button", { name: FACE })).not.toBeNull();
  });

  it("shows the initial in place of the face while the craft has no link, and the face again when it returns", async () => {
    const stream = await seatedAvatar();
    await screen.findByRole("button", { name: FACE });

    act(() => {
      stream.emit("comms.link", { connected: false });
    });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: FACE })).toBeNull(),
    );
    expect(screen.getByTestId("crew-avatar-placeholder").textContent).toBe("J");

    act(() => {
      stream.emit("comms.link", { connected: true });
    });
    await screen.findByRole("button", { name: FACE });
  });

  it("covers an open spotlight with static when the link drops", async () => {
    const stream = await seatedAvatar();
    fireEvent.click(await screen.findByRole("button", { name: FACE }));
    await screen.findByRole("dialog");
    expect(screen.queryByTestId("crew-spotlight-static")).toBeNull();

    act(() => {
      stream.emit("comms.link", { connected: false });
    });
    await screen.findByTestId("crew-spotlight-static");
    await act(async () => {});
  });
});

describe("KerbcastAvatarAugment: a11y smoke", () => {
  it("has no axe violations for a live seated-camera avatar", async () => {
    const { sidecar } = await connectedDataSource();
    sidecar.setCameras([
      {
        flightId: 42,
        kind: CameraKind.Kerbal,
        cameraName: "Jebediah Kerman",
        crewLocation: CrewLocation.Seat,
      },
    ]);

    const { container } = render(
      <Wrapper embedded>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );
    await screen.findByRole("button", {
      name: /spotlight jebediah kerman's seated face camera/i,
    });

    await expectNoA11yViolations(container);
  });

  it("has no axe violations with the spotlight modal open", async () => {
    const { sidecar } = await connectedDataSource();
    sidecar.setCameras([
      {
        flightId: 42,
        kind: CameraKind.Kerbal,
        cameraName: "Jebediah Kerman",
        crewLocation: CrewLocation.Seat,
      },
    ]);

    const { container } = render(
      <Wrapper embedded>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );
    const button = await screen.findByRole("button", {
      name: /spotlight jebediah kerman's seated face camera/i,
    });
    fireEvent.click(button);
    await waitFor(() => {
      expect(screen.getByRole("dialog")).not.toBeNull();
    });

    await expectNoA11yViolations(container.ownerDocument.body);
  });
});

describe("KerbcastAvatarAugment: click-to-spotlight", () => {
  it("opens a modal with a larger face feed on click", async () => {
    const { sidecar } = await connectedDataSource();
    sidecar.setCameras([
      {
        flightId: 42,
        kind: CameraKind.Kerbal,
        cameraName: "Jebediah Kerman",
        crewLocation: CrewLocation.Seat,
      },
    ]);

    render(
      <Wrapper embedded>
        <KerbcastAvatarAugment crewName="Jebediah Kerman" crewIndex={0} />
      </Wrapper>,
    );

    const button = await screen.findByRole("button", {
      name: /spotlight jebediah kerman's seated face camera/i,
    });
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByRole("dialog")).not.toBeNull();
    });
    expect(
      screen.getByRole("heading", { name: "Jebediah Kerman" }),
    ).not.toBeNull();
  });
});
