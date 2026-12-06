import {
  render,
  screen,
  setupStreamFixture,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import {
  expectNoA11yViolations,
  visibleText,
} from "@ksp-gonogo/ui-kit/testing";
import { getAugmentsForSlot } from "@ksp-gonogo/ui-kit";
import { describe, expect, it } from "vitest";
import { decodeTable, type FarTableWire } from "../aero/tableData.js";
import { craftKeyOf } from "../aero/input.js";
import { againstAngle, againstMach } from "./curves.js";
import {
  forcesAgainstAngle,
  inKilonewtons,
  PlanningAerodynamics,
  pressureAt,
  tableAt,
} from "./index.js";
import "./index.js";

const pack = (values: Float32Array): string => {
  const bytes = new Uint8Array(values.buffer);
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
};

const alphas = [-30, -10, 0, 10, 20, 30, 60];
const betas = [-20, 0, 20];
const machs = [0.1, 0.5, 1, 2, 5];

/**
 * A table of a craft whose force over dynamic pressure along its up axis grows
 * with angle of attack (lift), whose force along its nose is a drag that grows
 * with Mach, and whose moment about the nose-up axis grows with angle of attack.
 * Axes are the Unity ones FAR's own editor uses: nose +y, right +x, up -z.
 */
function table(ids: string[]): FarTableWire {
  const base: number[] = [];
  for (const a of alphas)
    for (const _b of betas)
      for (const m of machs) {
        const s = Math.sin((a * Math.PI) / 180);
        /* The force the air puts on the craft: against the nose (drag) and along up (lift), the moment nose-up. */
        base.push(0, -0.2 - 0.1 * m, -(2 * s), -(0.5 * s), 0, 0);
      }
  const pitch = new Float32Array(2 * alphas.length * machs.length * 6);
  const density = new Float32Array(2 * alphas.length * machs.length * 6);
  return {
    partIds: ids,
    referencePoint: { x: 0, y: 0, z: 0 },
    noseAxis: { x: 0, y: 1, z: 0 },
    rightAxis: { x: 1, y: 0, z: 0 },
    upAxis: { x: 0, y: 0, z: -1 },
    machAxis: machs,
    angleOfAttackAxis: alphas,
    sideslipAxis: betas,
    commandAxis: [-1, 1],
    densityAxis: [1.2, 0.6, 0.1],
    base: pack(new Float32Array(base)),
    pitch: pack(pitch),
    densityIncrement: pack(density),
    holdOutError: 0.031,
  };
}

const parts = {
  parts: ["a", "b", "c"].map((id, i) => ({
    id,
    position: { x: 0, y: -i, z: 0 },
  })),
};

const tables = (key: string) => ({
  craftKey: key,
  farVersion: "0.17.0.0",
  adiabaticIndex: 1.4,
  tables: [table(["a", "b", "c"]), table(["a"])],
  parachutes: [],
});

describe("the curves from a table", () => {
  const t = decodeTable(table(["a"]));

  it("takes lift across the path and drag along it from the table's force", () => {
    const c = againstAngle(t, 0.5, -30, 60);
    const at10 = c.x.indexOf(10);
    expect(c.lift[at10]).toBeGreaterThan(0);
    expect(c.drag[at10]).toBeGreaterThan(0);
    expect(c.lift[c.x.indexOf(-10)]).toBeLessThan(0);
  });

  it("takes the moment about the nose-up axis, nose-up positive", () => {
    /* nose x up = (0,1,0) x (0,0,-1) = (-1,0,0), and the table's moment is -0.5 sin(alpha) along x. */
    const c = againstAngle(t, 0.5, -30, 60);
    expect(c.moment[c.x.indexOf(10)]).toBeGreaterThan(0);
    expect(c.moment[c.x.indexOf(-10)]).toBeLessThan(0);
  });

  it("reads Mach to the highest asked and no further", () => {
    expect(againstMach(t, 0, 2).x).toEqual([0.1, 0.5, 1, 2]);
  });

  it("grows the drag with Mach for this table", () => {
    const c = againstMach(t, 0, 5);
    expect(c.drag[c.drag.length - 1]).toBeGreaterThan(c.drag[0]);
  });
});

describe("the forces in kN", () => {
  const air = { density: 0.8, soundSpeed: 320 };

  it("flies each Mach number in the cursor's air, so the pressure grows as the square of it", () => {
    expect(pressureAt(air, 2) / pressureAt(air, 1)).toBeCloseTo(4, 9);
    expect(pressureAt(air, 1)).toBeCloseTo((0.5 * 0.8 * 320 ** 2) / 1000, 9);
  });

  it("flies the angle curves at the cursor's own Mach number below the table's lowest", () => {
    const t = decodeTable(table(["a"]));
    const lowest = t.wire.machAxis[0] as number;
    const slow = lowest * 0.7;
    const coefficients = againstAngle(t, lowest, -30, 60);
    const forces = forcesAgainstAngle(t, slow, air);
    const at10 = coefficients.x.indexOf(10);
    expect(forces.lift[at10]).toBeCloseTo((coefficients.lift[at10] as number) * pressureAt(air, slow), 9);
  });

  it("scales a force over dynamic pressure by the pressure of its own point on the axis", () => {
    const curve = { x: [1, 2], lift: [3, 3], drag: [2, 2], moment: [1, 1] };
    const scaled = inKilonewtons(curve, (m) => pressureAt(air, m));
    expect(scaled.lift[1] / scaled.lift[0]).toBeCloseTo(4, 9);
    expect(scaled.drag[0]).toBeCloseTo(2 * pressureAt(air, 1), 9);
  });
});

describe("the table for the cursor's stage", () => {
  const both = [decodeTable(table(["a", "b", "c"])), decodeTable(table(["a"]))];
  it("is the one with as many parts as the craft has there", () => {
    expect(tableAt(both, 1)?.wire.partIds).toEqual(["a"]);
    expect(tableAt(both, 3)?.wire.partIds).toHaveLength(3);
    expect(tableAt(both, 2)).toBeUndefined();
  });

  it("is the craft as built when the flight gives no part count", () => {
    expect(tableAt(both, undefined)?.wire.partIds).toHaveLength(3);
  });
});

describe("the Aerodynamics section of the Planning pane", () => {
  const mount = () => {
    const fixture = setupStreamFixture();
    const view = render(
      <fixture.Provider>
        <PlanningAerodynamics />
      </fixture.Provider>,
    );
    return { fixture, view };
  };

  it("is contributed to the Planning pane's sections, gated on the Domain this Uplink serves", () => {
    const mine = getAugmentsForSlot("mode-sections.planning").find(
      (a) => a.id === "aero.pane.planning.aerodynamics",
    );
    expect(mine?.label).toBe("Aerodynamics");
    expect(mine?.requires).toBe("aero");
  });

  it("says there is no aero model, not that it is waiting, where FAR cannot build the tables", async () => {
    const { fixture } = mount();
    fixture.emit("aero.tables.available", false);
    await waitFor(() =>
      expect(screen.getByText("No aero model for this craft")).toBeTruthy(),
    );
    expect(screen.queryByText("Waiting for aero data")).toBeNull();
  });

  it("waits for the table", () => {
    mount();
    expect(screen.getByText("Waiting for aero data")).toBeTruthy();
  });

  it("draws the flying vessel's table from its own parts when no craft is open in the editor", async () => {
    const { fixture } = mount();
    fixture.emit("aero.tables.available", true);
    fixture.emit("vessel.parts", parts);
    fixture.emit("aero.flightTables", tables(craftKeyOf(parts as never)));
    fixture.emit("vessel.structure", { currentStage: 0, partCount: 3 });
    await waitFor(() => expect(screen.getByText("FAR 0.17.0.0")).toBeTruthy());
    expect(
      screen.getByText("Parts a planned stage drops still add to FAR's forces"),
    ).toBeTruthy();
  });

  it("draws the model, its limits and the four charts, each named with its unit", async () => {
    const { fixture, view } = mount();
    fixture.emit("aero.tables.available", true);
    fixture.emit("editor.parts", parts);
    fixture.emit("aero.editorTables", tables(craftKeyOf(parts as never)));
    fixture.emit("vessel.structure", { currentStage: 0, partCount: 3 });
    await waitFor(() => expect(screen.getByText("FAR 0.17.0.0")).toBeTruthy());
    expect(screen.getByText("Intake ram drag is left out")).toBeTruthy();
    expect(screen.getAllByText(/against angle of attack/).length).toBe(2);
    expect(screen.getAllByText(/against Mach number/).length).toBe(2);
    /* No air at the cursor: the table's own force over dynamic pressure, with no pressure invented. */
    expect(
      screen.getAllByText(/Lift and drag over dynamic pressure \(m²\)/).length,
    ).toBe(2);
    expect(
      screen.getAllByText(/Pitching moment over dynamic pressure \(m³\)/).length,
    ).toBe(2);
    await expectNoA11yViolations(view.container);
  });

  it("draws forces in kN at the cursor's own air, each Mach number flown at that altitude", async () => {
    const { fixture } = mount();
    fixture.emit("editor.parts", parts);
    fixture.emit("aero.editorTables", tables(craftKeyOf(parts as never)));
    fixture.emit("vessel.structure", { currentStage: 0, partCount: 3 });
    fixture.emit("vessel.flight", {
      mach: 0.5,
      surfaceSpeed: 170,
      verticalSpeed: 0,
      atmDensity: 1.0,
      dynamicPressureKPa: 14.5,
    });
    await waitFor(() =>
      expect(
        screen.getAllByText(/against Mach number at the cursor's altitude/)
          .length,
      ).toBe(2),
    );
    expect(
      screen.getAllByText(/Lift and drag \(kN\) against angle of attack/)
        .length,
    ).toBe(1);
    expect(screen.queryByText(/over dynamic pressure/)).toBeNull();
  });

  it("shows the angle of attack the flight carries, signed, and none when it carries none", async () => {
    const { fixture, view } = mount();
    fixture.emit("editor.parts", parts);
    fixture.emit("aero.editorTables", tables(craftKeyOf(parts as never)));
    fixture.emit("vessel.structure", { currentStage: 0, partCount: 3 });
    await waitFor(() => expect(screen.getByText("Parts in this stage")).toBeTruthy());
    expect(screen.queryByText("Angle of attack at the cursor")).toBeNull();
    fixture.emit("vessel.attitude", {
      pitch: 10,
      heading: 90,
      roll: 0,
      pitchRootFrame: 10,
      headingRootFrame: 90,
      rollRootFrame: 0,
      angleOfAttack: -3.5,
    });
    await waitFor(() =>
      expect(screen.getByText("Angle of attack at the cursor")).toBeTruthy(),
    );
    expect(visibleText(view.container)).toMatch(/[-−]\s?3\.5/);
  });

  it("says when no table is for the cursor's stage", async () => {
    const { fixture } = mount();
    fixture.emit("editor.parts", parts);
    fixture.emit("aero.editorTables", tables(craftKeyOf(parts as never)));
    fixture.emit("vessel.structure", { currentStage: 0, partCount: 2 });
    await waitFor(() =>
      expect(screen.getByText("No table for this configuration")).toBeTruthy(),
    );
  });
});
