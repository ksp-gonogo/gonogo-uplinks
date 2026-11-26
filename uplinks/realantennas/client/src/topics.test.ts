import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  getAllKnownTopicIds,
  isTopicId,
  isUnit,
  lookupUnit,
  unitsForTopic,
  unitsForType,
  useTelemetry,
  wrapTypePayload,
} from "@ksp-gonogo/sitrep-sdk";
import {
  renderHook,
  setupStreamFixture,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { describe, expect, it } from "vitest";
// Side-effect import: registers the RA-only Topics into the SDK's runtime
// registry and feeds this Uplink's own generated unit/shape maps into BOTH
// halves of the relocated unit registry.
import {
  COMMS_DATA_RATE_TOPIC,
  COMMS_LINK_MARGIN_TOPIC,
  REALANTENNAS_AVAILABLE_TOPIC,
} from "./topics.js";

// src -> client -> GonogoRealAntennasUplink
const UPLINK_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The value of a `const string <name>` in RealAntennasManifest.cs, as the C# declares it. */
function csTopic(constName: string): string {
  const src = readFileSync(join(UPLINK_ROOT, "mod", "RealAntennasManifest.cs"), "utf8");
  const m = src.match(
    new RegExp(`const\\s+string\\s+${constName}\\s*=\\s*"([^"]+)"`),
  );
  if (!m) {
    throw new Error(`${constName} constant not found in RealAntennasManifest.cs`);
  }
  return m[1];
}

describe("the RA-only link Topics (relocated out of Sitrep.Contract)", () => {
  it.each([
    ["DataRateTopic", COMMS_DATA_RATE_TOPIC],
    ["LinkMarginTopic", COMMS_LINK_MARGIN_TOPIC],
  ])("%s registers the same string the C# Uplink declares", (name, topic) => {
    expect(topic).toBe(csTopic(name));
  });

  // These used to be static members of the SDK's own TOPIC_IDS, because their
  // payload types lived in Sitrep.Contract and carried [SitrepTopic]. They are
  // now runtime registrations from this client, so this assertion is what stands
  // between the relocation and `isTopicId("comms.linkMargin")` silently going
  // false for every consumer.
  it("are known TopicIds once this client's topics module has loaded", () => {
    for (const topic of [COMMS_DATA_RATE_TOPIC, COMMS_LINK_MARGIN_TOPIC]) {
      expect(isTopicId(topic), `${topic} is not a known TopicId`).toBe(true);
      expect(getAllKnownTopicIds()).toContain(topic);
    }
  });
});

describe("the realantennas.available presence gate", () => {
  it("registers the same string the C# Uplink declares", () => {
    expect(REALANTENNAS_AVAILABLE_TOPIC).toBe(csTopic("AvailableTopic"));
  });

  // The RA augments bind `requires: "realantennas"`, which the host resolves to
  // this Topic; if it were not a known TopicId the gate would never open and the
  // detail would never render.
  it("is a known TopicId once this client's topics module has loaded", () => {
    expect(isTopicId(REALANTENNAS_AVAILABLE_TOPIC)).toBe(true);
    expect(getAllKnownTopicIds()).toContain(REALANTENNAS_AVAILABLE_TOPIC);
  });
});

// The relocated unit registry, proved by DECODE.
//
// The slice before this one had nothing for a Value to be (identifiers and state
// names only) and had to assert the registry instead. This one is the opposite:
// four of its five declared units name a real dimension, so the registration has
// a visible decode-time effect and the honest proof is to drive a frame through
// the REAL TelemetryClient/StubTransport pipeline and look at what comes out.
//
// Non-vacuous by construction: delete the registerTopicUnits loop in topics.ts and
// every `toMatchObject({ magnitude, unit })` below fails with a bare number.
describe("registerTopicUnits: hydration at decode time", () => {
  it('hydrates the margin into a Value<"dB">, not a bare number', async () => {
    const fixture = setupStreamFixture();
    /**
     * The hook returns the payload rather than the reading: a `Reading` is
     * always defined, so a `waitFor` on the reading itself passes on the first
     * tick and every hydration assertion below would then read `undefined` off
     * the wrapper.
     */
    const { result } = renderHook(
      () => {
        const reading = useTelemetry(COMMS_LINK_MARGIN_TOPIC);
        return reading.state === "observed" ? reading.value : undefined;
      },
      {
        wrapper: fixture.Provider,
      },
    );

    fixture.emit(COMMS_LINK_MARGIN_TOPIC, {
      decibelMargin: 3.5,
      closesLink: true,
      meta: { source: "vessel:1", quality: 1 },
    });

    await waitFor(() => {
      expect(result.current?.decibelMargin).toBeDefined();
    });

    // A plain number would fail this (no `.magnitude`/`.unit` own properties).
    expect(result.current?.decibelMargin).toMatchObject({
      magnitude: 3.5,
      unit: "dB",
    });
    // closesLink declares Units.Flag, a non-quantity token, so it stays a bare
    // boolean: the contrast that ties the wrapping to the TOKEN rather than to
    // "this field was annotated".
    expect(result.current?.closesLink).toBe(true);
  });

  it("hydrates both data-rate directions", async () => {
    const fixture = setupStreamFixture();
    const { result } = renderHook(
      () => {
        const reading = useTelemetry(COMMS_DATA_RATE_TOPIC);
        return reading.state === "observed" ? reading.value : undefined;
      },
      {
        wrapper: fixture.Provider,
      },
    );

    fixture.emit(COMMS_DATA_RATE_TOPIC, {
      upBitsPerSec: 1000,
      downBitsPerSec: 2000,
      meta: { source: "vessel:1", quality: 1 },
    });

    await waitFor(() => {
      expect(result.current?.upBitsPerSec).toBeDefined();
    });

    expect(result.current?.upBitsPerSec).toMatchObject({
      magnitude: 1000,
      unit: "bit/s",
    });
    expect(result.current?.downBitsPerSec).toMatchObject({
      magnitude: 2000,
      unit: "bit/s",
    });
  });

  it('hydrates the quality ratio into a Value<"ratio">', async () => {
    const fixture = setupStreamFixture();
    const { result } = renderHook(
      () => {
        const reading = useTelemetry(COMMS_LINK_MARGIN_TOPIC);
        return reading.state === "observed" ? reading.value : undefined;
      },
      { wrapper: fixture.Provider },
    );

    fixture.emit(COMMS_LINK_MARGIN_TOPIC, {
      decibelMargin: 6,
      closesLink: true,
      quality: 0.9,
      meta: { source: "vessel:1", quality: 1 },
    });

    await waitFor(() => {
      expect(result.current?.quality).toBeDefined();
    });

    expect(result.current?.quality).toMatchObject({
      magnitude: 0.9,
      unit: "ratio",
    });
  });

  // The lookup itself, alongside the decode. The decode above would still pass if
  // the loop registered only the two topics it exercises richly, and a Topic
  // silently dropping out of the registry is the regression a widened contract is
  // most likely to introduce.
  it("restores unitsForTopic for both relocated Topics", () => {
    expect(unitsForTopic(COMMS_DATA_RATE_TOPIC)).toEqual({
      upBitsPerSec: "bit/s",
      downBitsPerSec: "bit/s",
    });
    expect(unitsForTopic(COMMS_LINK_MARGIN_TOPIC)).toEqual({
      decibelMargin: "dB",
      closesLink: "flag",
      quality: "ratio",
    });
  });
});

describe("registerTypeUnits: the type-keyed half", () => {
  // Nothing in this slice nests, so no Topic's shape map reaches these entries
  // today and no decode goes through them. They are registered anyway, by the
  // same generic loop, and this is what would catch that loop being dropped as
  // "unused" by a future reader who checked only the decode.
  it("restores unitsForType for both relocated types", () => {
    expect(unitsForType("CommsDataRate").upBitsPerSec).toBe("bit/s");
    expect(unitsForType("CommsLinkMargin").decibelMargin).toBe("dB");
    expect(unitsForType("CommsLinkMargin").quality).toBe("ratio");
  });
});

describe("the Stefan-Boltzmann constant", () => {
  it("is carried in W/m²/K⁴ and hydrates as a figure in that unit", () => {
    expect(unitsForType("RealAntennasModelThermal").stefanBoltzmann).toBe("W/m²/K⁴");
    expect(lookupUnit("W/m²/K⁴")?.dim).toEqual({ kg: 1, s: -3, K: -4 });
    const thermal = wrapTypePayload<{ stefanBoltzmann: unknown }>(
      "RealAntennasModelThermal",
      { stefanBoltzmann: 5.670374e-8 } as never,
    );
    expect(isUnit(thermal.stefanBoltzmann as never, "W/m²/K⁴")).toBe(true);
  });
});
