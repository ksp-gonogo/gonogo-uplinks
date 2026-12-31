import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  getAllKnownTopicIds,
  isTopicId,
  observedValue,
  useTelemetry,
} from "@ksp-gonogo/sitrep-sdk";
import {
  renderHook,
  setupStreamFixture,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { describe, expect, it } from "vitest";
// Side-effect import: registers `kerbcast.available`/`kerbcast.cameras` into
// the SDK's runtime registry.
import {
  CAMERA_TOPIC_PREFIX,
  KERBCAST_AVAILABLE_TOPIC,
  KERBCAST_CAMERAS_TOPIC,
  KERBCAST_CRAFT_KNOWLEDGE_TOPIC,
  KERBCAST_FLOWN_CRAFT_TOPIC,
  KERBCAST_CAMERA_SITES_TOPIC,
  KERBCAST_NETWORKS_TOPIC,
  KERBCAST_RECORD_ENDS_TOPIC,
} from "./topics.js";
import { GENERATED_TOPIC_UNITS } from "./__generated__/units.js";

// src -> client -> uplinks/kerbcast, where `mod/` holds the C# these Topic
// strings have to agree with.
const MOD_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "mod",
);

/** The value of `KerbcastManifest.AvailableTopic` as declared in the C# source. */
function csAvailableTopic(): string {
  const src = readFileSync(join(MOD_ROOT, "KerbcastManifest.cs"), "utf8");
  const m = src.match(/const\s+string\s+AvailableTopic\s*=\s*"([^"]+)"/);
  if (!m)
    throw new Error("AvailableTopic constant not found in KerbcastManifest.cs");
  return m[1];
}

/** The value of `KerbcastManifest.CamerasTopic` as declared in the C# source. */
function csCamerasTopic(): string {
  const src = readFileSync(join(MOD_ROOT, "KerbcastManifest.cs"), "utf8");
  const m = src.match(/const\s+string\s+CamerasTopic\s*=\s*"([^"]+)"/);
  if (!m)
    throw new Error("CamerasTopic constant not found in KerbcastManifest.cs");
  return m[1];
}

/** The value of `KerbcastLensSites.Prefix` as declared in the C# source. */
function csLensPrefix(): string {
  const src = readFileSync(join(MOD_ROOT, "KerbcastLensSites.cs"), "utf8");
  const m = src.match(/const\s+string\s+Prefix\s*=\s*"([^"]+)"/);
  if (!m) throw new Error("Prefix constant not found in KerbcastLensSites.cs");
  return m[1];
}

describe("kerbcast.lens.<flightId> per-camera Topics", () => {
  it("registers the same prefix the C# Uplink declares", () => {
    expect(CAMERA_TOPIC_PREFIX).toBe(csLensPrefix());
  });
});

describe("kerbcast.available bare-primitive Topic", () => {
  it("registers the same string the C# Uplink declares", () => {
    expect(KERBCAST_AVAILABLE_TOPIC).toBe(csAvailableTopic());
  });

  it("is a known TopicId once this client's topics module has loaded", () => {
    expect(isTopicId(KERBCAST_AVAILABLE_TOPIC)).toBe(true);
    expect(getAllKnownTopicIds()).toContain(KERBCAST_AVAILABLE_TOPIC);
  });
});

describe("kerbcast.cameras Topic (relocated out of Sitrep.Contract)", () => {
  it("registers the same string the C# Uplink declares", () => {
    expect(KERBCAST_CAMERAS_TOPIC).toBe(csCamerasTopic());
  });

  it("is a known TopicId once this client's topics module has loaded", () => {
    expect(isTopicId(KERBCAST_CAMERAS_TOPIC)).toBe(true);
    expect(getAllKnownTopicIds()).toContain(KERBCAST_CAMERAS_TOPIC);
  });

  // The runtime-hydration half of the uplink-types-out-of-core plan's Unit
  // guard: a widget/decode test, not just the generated-file type
  // check. Drives the REAL TelemetryClient/StubTransport pipeline
  // (setupStreamFixture), so this proves registerTopicUnits (topics.ts)
  // actually reaches wrapTopicPayload's decode-time lookup. Without that
  // call, fieldOfView/panYaw/panPitch (and their min/max pairs) would arrive
  // as bare numbers here even though ../__generated__/contract.ts still
  // types them Value<"deg">: see AvionicsRtConfig.Configure's/topics.ts's
  // doc comments for the exact gap this closes.
  it('hydrates fieldOfView into a Value<"°"> at decode time, not a bare number', async () => {
    const fixture = setupStreamFixture();
    const { result } = renderHook(
      () => observedValue(useTelemetry(KERBCAST_CAMERAS_TOPIC)),
      {
        wrapper: fixture.Provider,
      },
    );

    fixture.emit(KERBCAST_CAMERAS_TOPIC, [
      { cameraId: 7, fieldOfView: 45, panYaw: 12.5 },
    ]);

    await waitFor(() => {
      expect(result.current?.[0]?.fieldOfView).toBeDefined();
    });

    const camera = result.current?.[0];
    // A plain number would fail both assertions below (no `.magnitude`/`.unit`
    // own properties): this is the non-vacuous proof the field actually
    // decoded through wrapTopicPayload rather than passing through bare.
    expect(camera?.fieldOfView).toMatchObject({ magnitude: 45, unit: "°" });
    expect(camera?.panYaw).toMatchObject({ magnitude: 12.5, unit: "°" });
    // cameraId is Units.Id (a non-quantity token): stays a bare number, never
    // wrapped, the same contrast AvionicsStatus's Flag fields drew.
    expect(camera?.cameraId).toBe(7);
  });
});

describe("kerbcast.craftKnowledge Topic", () => {
  it("registers the same string the C# Uplink declares", () => {
    const src = readFileSync(join(MOD_ROOT, "KerbcastManifest.cs"), "utf8");
    const m = src.match(/const\s+string\s+CraftKnowledgeTopic\s*=\s*"([^"]+)"/);
    expect(m?.[1]).toBe(KERBCAST_CRAFT_KNOWLEDGE_TOPIC);
    expect(isTopicId(KERBCAST_CRAFT_KNOWLEDGE_TOPIC)).toBe(true);
  });

  it('hydrates lastKnownUt into a Value<"ut"> at decode time', async () => {
    const fixture = setupStreamFixture();
    const { result } = renderHook(
      () => observedValue(useTelemetry(KERBCAST_CRAFT_KNOWLEDGE_TOPIC)),
      { wrapper: fixture.Provider },
    );

    fixture.emit(KERBCAST_CRAFT_KNOWLEDGE_TOPIC, [
      { centre: "ground:KSC", craftId: 7, knowledge: "modelled", lastKnownUt: 40 },
    ]);

    await waitFor(() => {
      expect(result.current?.[0]?.lastKnownUt).toBeDefined();
    });
    expect(result.current?.[0]?.lastKnownUt).toMatchObject({ magnitude: 40 });
    expect(result.current?.[0]?.knowledge).toBe("modelled");
  });
});

describe("kerbcast.flownCraft Topic", () => {
  it("registers the same string the C# Uplink declares", () => {
    const src = readFileSync(join(MOD_ROOT, "KerbcastManifest.cs"), "utf8");
    const m = src.match(/const\s+string\s+FlownCraftTopic\s*=\s*"([^"]+)"/);
    expect(m?.[1]).toBe(KERBCAST_FLOWN_CRAFT_TOPIC);
    expect(isTopicId(KERBCAST_FLOWN_CRAFT_TOPIC)).toBe(true);
  });
});

describe("kerbcast.recordEnds Topic", () => {
  it("registers the same string the C# Uplink declares", () => {
    const src = readFileSync(join(MOD_ROOT, "KerbcastManifest.cs"), "utf8");
    expect(src).toContain(
      `const string RecordEndsTopic = "${KERBCAST_RECORD_ENDS_TOPIC}"`,
    );
  });
});

describe("kerbcast.cameraSites Topic", () => {
  it("registers the same string the C# Uplink declares, with its delay in seconds", () => {
    const src = readFileSync(join(MOD_ROOT, "KerbcastManifest.cs"), "utf8");
    expect(src).toContain(`const string CameraSitesTopic = "${KERBCAST_CAMERA_SITES_TOPIC}"`);
    expect(isTopicId(KERBCAST_CAMERA_SITES_TOPIC)).toBe(true);
    expect(GENERATED_TOPIC_UNITS[KERBCAST_CAMERA_SITES_TOPIC]?.delaySeconds).toBe("s");
  });
});

describe("kerbcast.networks Topic", () => {
  it("registers the same string the C# Uplink declares", () => {
    const src = readFileSync(join(MOD_ROOT, "KerbcastManifest.cs"), "utf8");
    expect(src).toContain(
      `const string NetworksTopic = "${KERBCAST_NETWORKS_TOPIC}"`,
    );
  });
});
