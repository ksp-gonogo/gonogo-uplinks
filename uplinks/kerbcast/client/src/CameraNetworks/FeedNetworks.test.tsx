// @vitest-environment jsdom
import { CommandAimKind, CommandVantageKind, type NetworkDefinition } from "@ksp-gonogo/kerbcast";
import { KerbcastProvider } from "@ksp-gonogo/kerbcast-react";
import { type MockNetworkOptions, MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { CatalogContact, CommandErrorCode, VesselType } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  fireEvent,
  screen,
  setupStreamFixture,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { Panel, Section } from "@ksp-gonogo/ui-kit";
import { expectNoA11yViolations, renderWithRail as render } from "@ksp-gonogo/ui-kit/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../commands.js";
import "../topics.js";
import { KerbcastDataSource } from "../KerbcastDataSource.js";
import { FeedNetworks } from "./FeedNetworks.js";

const RELAY = 202;
const LANDER = 303;
const UNHEARD = 404;
const CAMERA = 0xffff0003;

const saved = (over: Partial<NetworkDefinition> = {}): NetworkDefinition => ({
  networkId: "n1",
  revision: 1,
  name: "Kerbin relays",
  vantages: [
    { vantage: { kind: CommandVantageKind.Station, station: "KSC" } },
    { vantage: { kind: CommandVantageKind.Vessel, persistentId: RELAY } },
  ],
  flightId: CAMERA,
  ...over,
});

const entry = (vesselId: string, name: string, vesselType: VesselType, contact = CatalogContact.InContact) => ({
  vesselId,
  name,
  vesselType,
  contact,
});

const news = (members: object[]) => ({
  craft: [
    { craftId: RELAY, vesselId: "vessel:relay" },
    { craftId: LANDER, vesselId: "vessel:lander" },
    { craftId: UNHEARD, vesselId: "vessel:unheard" },
  ],
  networks: [{ cameraId: CAMERA, members }],
});

/* "stub" is the command centre the fixture stamps on every frame. */
const ROSTER = [
  { id: "stub", isHome: true },
  { id: "ground:Duna Base", isHome: false },
];

const SITES = [
  { siteKey: "KSC", centre: "stub", delaySeconds: null },
  { siteKey: "vessel:202", centre: "vessel:relay", delaySeconds: 0 },
];

let source: KerbcastDataSource | undefined;

async function mount(networks: NetworkDefinition[] = [saved()], opts: MockNetworkOptions = { editable: true }) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => MockSidecar.makeOfferResponse([]));
  const sidecar = new MockSidecar().withNetworks(networks, opts);
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  source = ds;
  const stream = setupStreamFixture({ pinnedUt: 1000 });
  stream.transport.setCommandHandler(() => ({ success: true }));
  const onShow = vi.fn();
  const view = render(
    <stream.Provider>
      <KerbcastProvider client={ds.getClient()}>
        <main>
          <Panel
            panelTitle="Camera Feed"
            panelAside={
              <FeedNetworks
                shownFlightId={null}
                onShow={onShow}
                button
                openRef={{ current: null }}
                onOffered={() => {}}
              />
            }
            sections={<Section>Picture</Section>}
          />
        </main>
      </KerbcastProvider>
    </stream.Provider>,
  );
  await act(async () => {
    await ds.connect();
    sidecar.open();
    sidecar.setConnectionState("connected");
    sidecar.fireSiteCatalog({
      stations: [
        { nodeName: "KSC", displayName: "KSC", enabled: true },
        { nodeName: "Off", displayName: "Closed station", enabled: false },
      ],
      vessels: [{ persistentId: 999, name: "Secret craft" }],
    } as never);
    stream.emit("commandCentre.roster", ROSTER);
    stream.emit("kerbcast.cameraSites", SITES);
    stream.emit("trackingStation.catalog", {
      entries: [
        entry("relay", "Kerbin Relay", VesselType.Relay, CatalogContact.Silent),
        entry("lander", "Mun Lander", VesselType.Lander),
      ],
    });
    stream.emit("kerbcast.networks", news([
      { siteKey: "KSC", state: "belowHorizon", onAir: false },
      { siteKey: "vessel:202", craftId: RELAY, state: "ok", onAir: true },
    ]));
  });
  const press = async (name: string | RegExp, role = "button") => {
    await act(async () => {
      fireEvent.click(screen.getByRole(role, { name }));
    });
  };
  const watch = async (id: string) => {
    await act(async () => {
      fireEvent.change(screen.getByRole("combobox", { name: "Watches" }), { target: { value: id } });
    });
  };
  const type = async (name: string) => {
    await act(async () => {
      fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: name } });
    });
  };
  await press("Camera Networks");
  const aims = () => stream.transport.sentCommands.filter((c) => c.command === "kerbcast.setCommandAim");
  return { view, sidecar, stream, onShow, press, watch, type, aims };
}

afterEach(() => {
  source?.disconnect();
  vi.restoreAllMocks();
});

const nameField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });

describe("FeedNetworks", () => {
  it("lists a network with the member on air and why another cannot see", async () => {
    const { press } = await mount();
    await press(/2 members/);

    expect(screen.getByText("ON AIR")).toBeDefined();
    expect(screen.getByText("Below horizon")).toBeDefined();
    expect(screen.queryByText("No member can see it")).toBeNull();
    await expectNoA11yViolations(document.body);
  });

  it("says when no member can see the craft, and marks none of them on air", async () => {
    const { stream, press } = await mount();
    await act(async () => {
      stream.emit("kerbcast.networks", news([{ siteKey: "KSC", state: "tooFar", onAir: true }]));
    });
    await press(/2 members/);

    expect(screen.getByText("No member can see it")).toBeDefined();
    expect(screen.queryByText("ON AIR")).toBeNull();
  });

  it("offers only the craft the command centre lists and stations that are on", async () => {
    const { press } = await mount();
    await press("New network");

    const offered = screen.getAllByRole("checkbox").map((s) => s.getAttribute("aria-label") ?? s.textContent);
    expect(offered).toHaveLength(3);
    for (const hidden of ["Secret craft", "Closed station"]) {
      expect(screen.queryByText(hidden)).toBeNull();
    }
    expect(screen.getByText("No contact")).toBeDefined();
    await expectNoA11yViolations(document.body);
  });

  it("makes a network and shows it once its camera runs", async () => {
    const { sidecar, onShow, press, type } = await mount([], { editable: true, onSave: () => CAMERA });
    await press("New network");
    await type("Relays");
    await press(/Kerbin Relay/, "checkbox");
    await press("Create");

    await waitFor(() => expect(onShow).toHaveBeenCalledWith(CAMERA));
    expect(sidecar.networks[0]).toMatchObject({
      name: "Relays",
      vantages: [{ vantage: { kind: CommandVantageKind.Vessel, persistentId: RELAY } }],
    });
    expect(sidecar.networks[0].watch).toBeUndefined();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saves a rename without sending an order to any craft", async () => {
    const { sidecar, press, type, aims } = await mount();
    await press("Edit Kerbin relays");
    await type("Relays");
    await press("Save");

    await waitFor(() => expect(sidecar.networks[0].name).toBe("Relays"));
    expect(aims()).toEqual([]);
  });

  it("sends a new target as a delayed order and shows the delay before it is sent", async () => {
    const { sidecar, stream, press, watch, aims } = await mount();
    await act(async () => {
      stream.emit("kerbcast.cameraSites", [
        SITES[0],
        { siteKey: "vessel:202", centre: "vessel:relay", delaySeconds: 4 },
      ]);
    });
    await press("Edit Kerbin relays");
    expect(screen.queryByText(/one-way/)).toBeNull();
    await watch(String(LANDER));
    expect(screen.getByText(/one-way/)).toBeDefined();
    await press("Save");

    await waitFor(() => expect(aims()).toHaveLength(1));
    expect(aims()[0].args).toMatchObject({
      cameraId: CAMERA,
      lensKey: String(CAMERA),
      subjectPersistentId: LANDER,
    });
    expect(sidecar.networks[0].watch).toMatchObject({ persistentId: LANDER });
  });

  it("names the network in an order for a new target, sent and refused, once the dialogs are closed", async () => {
    const { stream, press, watch, aims } = await mount();
    stream.transport.setCommandHandler(() => ({ success: false, errorCode: CommandErrorCode.Range }));
    await press("Edit Kerbin relays");
    await watch(String(LANDER));
    await press("Save");
    await waitFor(() => expect(aims()).toHaveLength(1));

    await press("Close");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(aims()[0].label).toBe("Aim Kerbin relays");
    expect(screen.getByText("1 command failed")).toBeDefined();
    expect(screen.getByText(/^Aim Kerbin relays refused/)).toBeDefined();
    expect(document.body.innerHTML).not.toContain(String(CAMERA));
  });

  it("sends the change back to the active craft as an order naming no craft", async () => {
    const { press, watch, aims } = await mount([
      saved({ watch: { kind: CommandAimKind.Vessel, persistentId: LANDER } }),
    ]);
    await press("Edit Kerbin relays");
    await watch("");
    await press("Save");

    await waitFor(() => expect(aims()).toHaveLength(1));
    expect((aims()[0].args as { subjectPersistentId?: number }).subjectPersistentId).toBeUndefined();
  });

  it("keeps what was typed when another screen saved first, takes on its change, and saves on the next press", async () => {
    const { sidecar, press, type } = await mount();
    await press("Edit Kerbin relays");
    await type("My name");
    await act(async () => {
      sidecar.fireNetworkDefinitions([
        saved({ revision: 2, watch: { kind: CommandAimKind.Vessel, persistentId: LANDER } }),
      ]);
    });
    await press("Save");

    await screen.findByText("Changed on another screen");
    expect(nameField().value).toBe("My name");
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Watches" }).value).toBe(String(LANDER));

    await press("Save");
    await waitFor(() => expect(sidecar.networks[0].name).toBe("My name"));
    expect(sidecar.networks[0].watch).toMatchObject({ persistentId: LANDER });
  });

  it("keeps what was typed when the network was deleted on another screen", async () => {
    const { sidecar, press, type } = await mount();
    await press("Edit Kerbin relays");
    await type("My name");
    await act(async () => sidecar.fireNetworkDefinitions([]));
    await press("Save");

    await screen.findByText("Deleted on another screen");
    expect(nameField().value).toBe("My name");
  });

  it("deletes only after asking", async () => {
    const { sidecar, press } = await mount();
    await press("Delete Kerbin relays");
    expect(sidecar.networks).toHaveLength(1);
    await press("Delete");

    await waitFor(() => expect(sidecar.networks).toHaveLength(0));
    expect(screen.getByText("No camera networks")).toBeDefined();
  });

  it("offers no change where the game takes none", async () => {
    await mount([saved()], { editable: false });

    expect(screen.getAllByText("Read only outside flight and the Space Center").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Edit|Delete/ })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "New network" }).disabled).toBe(true);
  });

  it("shows only what another mod made, with no way to change it", async () => {
    await mount([saved({ owner: "SomeMod" })]);

    expect(screen.getByText("Made by SomeMod")).toBeDefined();
    expect(screen.queryByRole("button", { name: /Edit|Delete/ })).toBeNull();
  });
});
