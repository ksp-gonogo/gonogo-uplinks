// @vitest-environment jsdom

import { CatalogContact } from "@ksp-gonogo/sitrep-sdk";
import { act, render, setupStreamFixture } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../topics.js";
import { type CameraSite, cameraTopic, isDark, useCameraSite } from "./cameraSite.js";

let latest: CameraSite | undefined;

function Probe({ flightId }: Readonly<{ flightId: number | null }>) {
  latest = useCameraSite(flightId);
  return null;
}

const FLOWN = [{ cameraId: 42 }];

function mount(flightId: number | null) {
  const stream = setupStreamFixture();
  render(
    <stream.Provider>
      <Probe flightId={flightId} />
    </stream.Provider>,
  );
  return stream;
}

function settle() {
  vi.advanceTimersByTime(50);
}

describe("useCameraSite", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    latest = undefined;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("has no site for no camera", () => {
    mount(null);
    expect(latest).toEqual({ kind: "none" });
  });

  it("waits while the craft being flown's list has not been heard", () => {
    mount(43);
    expect(latest?.kind).toBe("pending");
  });

  it("rides the shared clock for a camera on the craft being flown", () => {
    const stream = mount(42);
    act(() => {
      stream.emit("kerbcast.cameras", FLOWN);
      settle();
    });
    expect(latest?.kind).toBe("active");
  });

  it("says what delay the flown craft's picture is shown at", () => {
    const stream = mount(42);
    act(() => {
      stream.emit("kerbcast.flownCraft", {
        vesselId: "vessel:new",
        cameraIds: [42],
        delaySeconds: 240,
      });
      settle();
    });
    expect(latest).toMatchObject({ kind: "active", drawnDelaySeconds: 240 });
  });

  it("reads a camera that is not in the flown craft's list from its own Topic, unheard until a sample arrives", () => {
    const stream = mount(43);
    act(() => {
      stream.emit("kerbcast.cameras", FLOWN);
      settle();
    });
    expect(latest).toMatchObject({ kind: "elsewhere", link: "unknown" });
    expect(latest && isDark(latest)).toBe(true);
  });

  it("is live at the delay its own samples carry, whatever the flown craft's is", () => {
    const stream = mount(43);
    act(() => {
      stream.emit("kerbcast.cameras", FLOWN, { validAt: 1000, deliveredAt: 1000.4 });
      stream.emit(
        cameraTopic(43),
        { cameraId: 43 },
        { validAt: 1000, deliveredAt: 1004.2 },
      );
      settle();
    });
    expect(latest).toMatchObject({ kind: "elsewhere", link: "live" });
    expect(latest?.kind === "elsewhere" && latest.delaySeconds).toBeCloseTo(4.2);
    expect(latest && isDark(latest)).toBe(false);
  });

  it("keeps the delay a camera was last on the flown craft at, once that craft's list no longer names it", () => {
    const stream = mount(42);
    act(() => {
      stream.emit("kerbcast.cameras", FLOWN, { validAt: 1000, deliveredAt: 2200 });
      settle();
    });
    act(() => {
      stream.emit("kerbcast.cameras", [], { validAt: 1010, deliveredAt: 2210 });
      settle();
    });
    expect(latest?.kind).toBe("elsewhere");
    expect(latest?.kind === "elsewhere" && latest.delaySeconds).toBeCloseTo(1200);
  });

  it("does not lend one camera's delay to another", () => {
    const stream = setupStreamFixture();
    const tree = (id: number) => (
      <stream.Provider>
        <Probe flightId={id} />
      </stream.Provider>
    );
    const { rerender } = render(tree(42));
    act(() => {
      stream.emit("kerbcast.cameras", FLOWN, { validAt: 1000, deliveredAt: 2200 });
      settle();
    });
    rerender(tree(43));
    expect(latest?.kind === "elsewhere" && latest.delaySeconds).toBeUndefined();
  });

  it("goes dark when its site stops arriving while the flown craft goes on", () => {
    const stream = mount(43);
    stream.subscribe("planted.flown.heartbeat");
    act(() => {
      stream.emit(
        cameraTopic(43),
        { cameraId: 43 },
        { validAt: 1000, deliveredAt: 1000 },
      );
      stream.emit("kerbcast.cameras", FLOWN, { validAt: 1000, deliveredAt: 1000 });
      stream.emit("planted.flown.heartbeat", {}, { validAt: 1010, deliveredAt: 1010 });
      settle();
    });
    expect(latest).toMatchObject({ kind: "elsewhere", link: "silent" });
    expect(latest && isDark(latest)).toBe(true);
  });

  describe("a camera of a craft switched away from, its own Topic not yet heard", () => {
    function leftBehind(contact: CatalogContact) {
      const stream = mount(42);
      act(() => {
        stream.emit("kerbcast.cameras", [{ cameraId: 42, vesselId: "vessel:old" }], {
          validAt: 1000,
          deliveredAt: 1240,
        });
        stream.emit(
          "trackingStation.catalog",
          { entries: [{ vesselId: "old", contact }] },
          { validAt: 1000, deliveredAt: 1240 },
        );
        settle();
      });
      act(() => {
        stream.emit("kerbcast.cameras", [{ cameraId: 43, vesselId: "vessel:new" }], {
          validAt: 1001,
          deliveredAt: 1241,
        });
        settle();
      });
      return stream;
    }

    it("is not dark while the command centre is in contact with that craft", () => {
      leftBehind(CatalogContact.InContact);
      expect(latest).toMatchObject({ kind: "elsewhere", inContact: true });
      expect(latest && isDark(latest)).toBe(false);
    });

    it.each([CatalogContact.Silent, CatalogContact.Overdue, CatalogContact.Lost, CatalogContact.Gone])(
      "is dark once the catalogue says %s",
      (contact) => {
        leftBehind(contact);
        expect(latest && isDark(latest)).toBe(true);
      },
    );
  });

  describe("after a switch the delayed view has not reached", () => {
    const BEFORE = [{ cameraId: 42, vesselId: "vessel:old" }];

    function switched(flightId: number) {
      const stream = mount(flightId);
      act(() => {
        stream.emit("kerbcast.cameras", BEFORE);
        stream.emit("kerbcast.flownCraft", { vesselId: "vessel:new", cameraIds: [43] });
        settle();
      });
      return stream;
    }

    it("counts the new craft's camera as flown", () => {
      switched(43);
      expect(latest?.kind).toBe("active");
    });

    it("reads the craft left behind from its camera's own Topic", () => {
      switched(42);
      expect(latest?.kind).toBe("elsewhere");
    });
  });

  it("keeps the delay of a camera left behind at a switch, once the delayed list drops it", () => {
    const stream = mount(42);
    act(() => {
      stream.emit("kerbcast.flownCraft", { vesselId: "vessel:new", cameraIds: [43] });
      stream.emit("kerbcast.cameras", [{ cameraId: 42, vesselId: "vessel:old" }], {
        validAt: 1000,
        deliveredAt: 2200,
      });
      settle();
    });
    act(() => {
      stream.emit("kerbcast.cameras", [{ cameraId: 43, vesselId: "vessel:new" }], {
        validAt: 1001,
        deliveredAt: 2201,
      });
      settle();
    });
    expect(latest?.kind === "elsewhere" && latest.delaySeconds).toBeCloseTo(1200);
  });

  it("keeps a camera that left the flown craft on it until the delayed list drops it", () => {
    const stream = mount(42);
    act(() => {
      stream.emit("kerbcast.cameras", [{ cameraId: 42, vesselId: "vessel:old" }]);
      stream.emit("kerbcast.flownCraft", { vesselId: "vessel:old", cameraIds: [] });
      settle();
    });
    expect(latest?.kind).toBe("active");
  });

  it("goes by the delayed list when no craft is flown", () => {
    const stream = mount(42);
    act(() => {
      stream.emit("kerbcast.cameras", FLOWN);
      stream.emit("kerbcast.flownCraft", { vesselId: null, cameraIds: [] });
      settle();
    });
    expect(latest?.kind).toBe("active");
  });
});
