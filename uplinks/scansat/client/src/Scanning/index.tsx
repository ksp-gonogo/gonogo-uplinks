import type { ComponentProps, TopicReading } from "@ksp-gonogo/sitrep-sdk";
import {
  getBody,
  observedValue,
  registerComponent,
  useStream,
  useTelemetry,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  Card,
  Cluster,
  EmptyState,
  Grid,
  LockScope,
  type LockSummary,
  Meter,
  magnitudeOf,
  NULL_DISPLAY,
  Panel,
  Section,
  Stack,
  Text,
  Unit,
  WidgetScopeProvider,
} from "@ksp-gonogo/ui-kit";
import { useMemo } from "react";
import {
  useScanAnomalies,
  useScanningVessels,
} from "../ScanCoverage/useScanLayers.js";
import type { SCANType } from "../schema.js";
import { SCAN_TYPE } from "../schema.js";
import { SCANSAT } from "../uplink.js";
import { MinimapForActiveVessel } from "./Minimap.js";

// ---------------------------------------------------------------------------
// Augment slots.
//
// Scanning is a SCANsat-OWNED widget that nonetheless exposes slots OTHER
// Uplinks fill (a cross-Uplink example) even before the package
// itself moves to `@ksp-gonogo/gonogo-scansat-uplink`. Two slots:
//
// `scanning.sections`: a body/section slot appended to the per-scan-type
// coverage list. The flagship future filler is another scanning mod
// contributing its OWN scan-type coverage row alongside SCANsat's altimetry/
// biome/anomaly rows. NOTE: SCANsat's own
// custom map LAYERS route to `ground-track.overlay`, NOT here, this slot is for
// extra COVERAGE ROWS only.
//
// It carries the widget's current body focus as slot props so an augment scopes
// its coverage rows to the body the operator is actually looking at. No augment
// ships here yet: the slot renders nothing until one registers.
// ---------------------------------------------------------------------------

/**
 * What this widget is currently looking at, published for every augment bound
 * to any of its slots. Read with `useWidgetScope("scanning")`.
 *
 * It was `scanning.sections`'s slot props, which is what kept that slot from
 * being the universal `sections` segment: the body is a scope, not something a
 * coverage-row augment's own job needs handing to it.
 */
export interface ScanningScope {
  /**
   * The body the widget's body-scoped sections (coverage, anomalies) are
   * currently following: the config override when set, else the active
   * vessel's body. `undefined` before any active body is known. Lets an
   * augment scope its coverage row to the same body.
   */
  bodyName: string | undefined;
}

// Declaration-merge the slot ids → props types into the sdk facade's
// `SlotRegistry`. Co-located here (not centralised in
// `mod/sitrep-sdk/src/api/slots.ts`, unlike packages/components-owned
// slots) because Scanning is this Uplink's OWN widget, this file is
// always part of scansat's own compiled program, so there is no
// cross-package reachability problem for the slot's OWNER (only for a
// FOREIGN filler in a different package, which isn't the case here today;
// see slots.ts's header comment for the full reasoning). This is what
// types `registerAugment({ augments: "scanning.sections", ... })` and this
// widget's published scope against their real shapes rather than the loose
// fallback.
declare module "@ksp-gonogo/sitrep-sdk" {
  interface SlotRegistry {
    // Mounted by `Panel`'s universal `sections` segment rather than by this
    // widget. Declared so a binder types against the propless contract rather
    // than the loose fallback.
    "scanning.sections": Record<string, never>;
  }

  interface WidgetScopeRegistry {
    scanning: ScanningScope;
  }
}

export interface ScanningConfig {
  /**
   * When set, restrict the body-scoped sections (coverage, anomalies)
   * to this body name. When unset, follows the active vessel's body.
   */
  bodyName?: string;
}

/** Listed in the order the kinds of a multi-type scanner are named in. */
const SCAN_TYPE_LABELS = new Map<number, string>([
  [SCAN_TYPE.AltimetryHiRes, "Altimetry (Hi)"],
  [SCAN_TYPE.AltimetryLoRes, "Altimetry (Lo)"],
  [SCAN_TYPE.Biome, "Biome"],
  [SCAN_TYPE.VisualHiRes, "Visual (Hi)"],
  [SCAN_TYPE.VisualLoRes, "Visual (Lo)"],
  [SCAN_TYPE.Anomaly, "Anomaly"],
  [SCAN_TYPE.AnomalyDetail, "Anomaly detail"],
  [SCAN_TYPE.ResourceHiRes, "Resource (Hi)"],
  [SCAN_TYPE.ResourceLoRes, "Resource (Lo)"],
]);

/**
 * A scanner's type is a bitmask with one bit per kind of data it reads. Bits
 * with no name here are shown together as one `type=N`.
 */
function sensorTypeLabel(mask: number): string {
  const names: string[] = [];
  let unnamed = mask;
  for (const [bit, name] of SCAN_TYPE_LABELS) {
    if ((mask & bit) === 0) continue;
    names.push(name);
    unnamed &= ~bit;
  }
  if (unnamed !== 0 || names.length === 0) names.push(`type=${unnamed}`);
  return names.join(", ");
}

const DISPLAY_SCAN_TYPES: SCANType[] = [
  SCAN_TYPE.AltimetryHiRes,
  SCAN_TYPE.AltimetryLoRes,
  SCAN_TYPE.Biome,
  SCAN_TYPE.Anomaly,
  SCAN_TYPE.ResourceHiRes,
];

/**
 * The value of a fact: something that stays true until an event changes it, and no
 * event can reach us down a link that is not delivering. `whenConfirmedNothing` is
 * what an `absent` tombstone means here, which is a different answer from `pending`
 * and must not collapse into it.
 *
 * Typed on `TopicReading`, which is what `useTelemetry` answers with. `Reading`
 * is the per-FIELD companion and only ever matched here structurally.
 */
function stillTrue<T, A>(
  reading: TopicReading<T>,
  whenConfirmedNothing: A,
): T | A | undefined {
  if (reading.state === "observed") return reading.value;
  // `held` covers the modelled reading too, and takes its OBSERVATION rather
  // than its `reckoned`: a fact is what was last really seen, and a forward
  // model has nothing to add to one.
  if (reading.state === "held") return reading.value;
  if (reading.state === "absent") return whenConfirmedNothing;
  return undefined;
}

/**
 * Resolve the active vessel's current body name. `vessel.identity` only
 * carries the stable `trackingStation.bodies` index (`parentBodyIndex`), the same
 * index/name split `AnomalyOverlay/index.tsx`'s `useBodyIndexByName` and
 * `packages/components/src/GroundTrack/vanillaPoiProvider.ts`'s
 * `useBodyNameByIndex` resolve elsewhere; this is the single-body variant of
 * that lookup (the widget only ever needs the active vessel's own body, not
 * a full index->name table).
 */
function useActiveVesselBodyName(): string | undefined {
  // Both facts: a vessel's parent body and the body catalogue change by event.
  const identity = stillTrue(useTelemetry("vessel.identity"), undefined);
  const systemBodies = stillTrue(useTelemetry("trackingStation.bodies"), undefined);
  return useMemo(() => {
    const index = identity?.parentBodyIndex;
    if (index == null) return undefined;
    return (
      systemBodies?.bodies.find((b) => b.index === index)?.name ?? undefined
    );
  }, [identity, systemBodies]);
}

function ScanningComponent({
  config,
}: Readonly<ComponentProps<ScanningConfig>>) {
  const activeBody = useActiveVesselBodyName();
  const bodyName = config?.bodyName ?? activeBody;
  // The biome under the craft is the opposite of the facts `stillTrue` reads
  // below: it changes as the craft moves, and a held one would label a scan
  // with the wrong terrain, so only an observation will do.
  const surface = observedValue(useTelemetry("vessel.surface"));
  const biome = surface?.biome;
  // A presence gate, so a fact: a domain that reported and went quiet is still
  // installed.
  const scanAvailable = stillTrue(useTelemetry("scansat.available"), undefined);
  const scanningVessels = useScanningVessels();
  const anomalies = useScanAnomalies(bodyName);
  const detectedAnomalies = (anomalies ?? []).filter((a) => a.known);

  // Stable so an unchanged body focus doesn't churn mounted augments. Declared
  // before any early return so the hook order stays stable across the
  // SCANsat-absent / present paths.
  const scope = useMemo<ScanningScope>(() => ({ bodyName }), [bodyName]);

  if (scanAvailable === false) {
    return (
      <Panel
        panelTitle="Scanning"
        sections={
          <Section>
            <EmptyState>
              SCANsat is not installed. Install it for scanned terrain, biome
              imaging, anomaly tracking, and the per-vessel scanner readouts
              this widget surfaces.
            </EmptyState>
          </Section>
        }
      />
    );
  }

  const body = bodyName ? getBody(bodyName) : undefined;

  return (
    <WidgetScopeProvider widget="scanning" scope={scope}>
      <Panel
        panelTitle="Scanning"
        sections={[
          body || biome ? (
            <Section key="live" title="Live view">
              {body ? (
                <MinimapForActiveVessel
                  body={body}
                  biome={biome ?? undefined}
                />
              ) : (
                <Text size="sm">Biome: {biome}</Text>
              )}
            </Section>
          ) : null,

          /*
           * Scanning vessels comes second so that, once the panel lays its
           * sections out in columns, it sits beside the map: a row is as tall as
           * its tallest cell, and a short section in the map's row leaves an empty
           * block under it.
           */
          <Section key="vessels" title="Scanning vessels">
            {scanningVessels && scanningVessels.length > 0 ? (
              <Stack gap="related-comfortable">
                {scanningVessels.map((v) => (
                  <Card key={v.vesselId}>
                    <Stack gap="caption">
                      <Cluster>
                        {/* Three answers, not two: a name, a craft the player
                            left unnamed, and a craft whose name was never read
                            because SCANsat is tracking a KSP Vessel that does
                            not resolve. The third used to arrive as "" and be
                            drawn as "(unnamed)". */}
                        <Text
                          size="sm"
                          level={v.vesselName == null ? "muted" : undefined}
                        >
                          {v.vesselName == null
                            ? NULL_DISPLAY
                            : v.vesselName || "(unnamed)"}
                        </Text>
                        <Text size="xs" level="muted">
                          {v.body}
                        </Text>
                      </Cluster>
                      <Text size="xs" level="muted">
                        sub-point <Unit value={v.subLatitude} decimals={2} />,{" "}
                        <Unit value={v.subLongitude} decimals={2} /> · alt{" "}
                        {/* Pinned to km rather than left to the ladder: this
                          widget has three altitude readouts and a range
                          below whose two ends share one symbol, and a rung
                          that moves under any of them reads as a different
                          measurement. */}
                        <Unit value={v.altitude} format="km" decimals={0} />
                      </Text>
                      <Stack gap="related">
                        {v.sensors.length === 0 ? (
                          <EmptyState>No scanners.</EmptyState>
                        ) : (
                          v.sensors.map((s, i) => (
                            <Stack
                              // biome-ignore lint/suspicious/noArrayIndexKey: sensors don't have a stable id; index is the natural order
                              key={i}
                              gap="caption"
                            >
                              <Cluster>
                                <Text size="xs">
                                  {sensorTypeLabel(s.type)}
                                </Text>
                                <Badge
                                  size="sm"
                                  tone={
                                    s.bestRange
                                      ? "go"
                                      : s.inRange
                                        ? "info"
                                        : undefined
                                  }
                                >
                                  {s.bestRange
                                    ? "best"
                                    : s.inRange
                                      ? "scanning"
                                      : "out of range"}
                                </Badge>
                              </Cluster>
                              <Text size="xs" level="muted">
                                FoV <Unit value={s.fov} decimals={1} /> · alt{" "}
                                <Unit
                                  value={s.minAlt}
                                  format="km"
                                  decimals={0}
                                />
                                –
                                <Unit
                                  value={s.maxAlt}
                                  format="km"
                                  decimals={0}
                                />
                              </Text>
                            </Stack>
                          ))
                        )}
                      </Stack>
                    </Stack>
                  </Card>
                ))}
              </Stack>
            ) : (
              <EmptyState>No vessels tracked by SCANsat yet.</EmptyState>
            )}
          </Section>,

          <Section key="coverage" title={`Coverage: ${bodyName ?? "?"}`}>
            {bodyName ? (
              <Stack gap="caption">
                {DISPLAY_SCAN_TYPES.map((type) => (
                  <LockScope
                    key={type}
                    fallback={(lock) => (
                      <LockedCoverageRow scanType={type} lock={lock} />
                    )}
                  >
                    <CoverageRow bodyName={bodyName} scanType={type} />
                  </LockScope>
                ))}
              </Stack>
            ) : (
              <EmptyState>No active body.</EmptyState>
            )}
          </Section>,

          /*
           * Only anomalies the save has detected are listed: an undiscovered
           * one has no position to show, and with none detected the section is
           * left out rather than printing a placeholder.
           * The body is NAMED only when there is one: "Anomalies: ?" told an
           * operator nothing a bare "Anomalies" does not, and those four
           * characters are what pushed the title past the widget's own declared
           * 3-column minimum: the heading clipped by 3px with no body focused,
           * which is the state it is in most often.
           */
          ...(detectedAnomalies.length > 0
            ? [
                <Section
                  key="anomalies"
                  title={bodyName ? `Anomalies: ${bodyName}` : "Anomalies"}
                >
                  <Stack gap="caption">
                    {detectedAnomalies.map((a) => (
                      <Grid
                        key={`${a.name}-${magnitudeOf(a.latitude)}`}
                        cols="1fr auto"
                      >
                        <Text size="xs">{a.detail ? a.name : "(unknown)"}</Text>
                        <Text size="xs" level="muted">
                          <Unit value={a.latitude} decimals={2} />,{" "}
                          <Unit value={a.longitude} decimals={2} />
                        </Text>
                      </Grid>
                    ))}
                  </Stack>
                </Section>,
              ]
            : []),
        ]}
      />
    </WidgetScopeProvider>
  );
}

/** A scan type the save has not unlocked: its label, then the sentence every lock notice reads. */
function LockedCoverageRow({
  scanType,
  lock,
}: Readonly<{ scanType: SCANType; lock: LockSummary }>) {
  return (
    <Grid cols="120px 1fr" gap="related-comfortable">
      <Text size="xs">{SCAN_TYPE_LABELS.get(scanType)}</Text>
      <Text size="xs" level="muted">
        {lock.hint === undefined ? lock.reason : `${lock.reason}. ${lock.hint}`}
      </Text>
    </Grid>
  );
}

function CoverageRow({
  bodyName,
  scanType,
}: Readonly<{ bodyName: string; scanType: SCANType }>) {
  const reading = useStream<number>(`scansat.coverage.${bodyName}.${scanType}`);
  const pct =
    reading.state === "observed" || reading.state === "held"
      ? reading.value
      : undefined;
  // Null, not 0. "0% scanned" says this body is untouched, and it is the
  // figure an operator plans a whole mapping campaign around: read off a scan
  // type whose percentage never arrived, it sends them to fly a survey that
  // was already done.
  const coverage = typeof pct === "number" ? pct : null;
  return (
    <Grid cols="120px 1fr 60px" gap="related-comfortable">
      <Text size="xs">{SCAN_TYPE_LABELS.get(scanType)}</Text>
      {/* No bar for an unread coverage: a progress `Meter` takes a number, and the
          only number available would be the 0 that reads as "nothing scanned
          here". An empty cell says nothing, which is the truth. */}
      {coverage == null ? (
        <Text size="xs" level="muted">
          {NULL_DISPLAY}
        </Text>
      ) : (
        <Meter
          hideLabel
          label={`${SCAN_TYPE_LABELS.get(scanType)} coverage: ${bodyName}`}
          value={value("ratio", coverage / 100)}
        />
      )}
      <Text size="xs" level="muted">
        <Unit
          value={coverage == null ? null : value("%", coverage)}
          decimals={1}
        />
      </Text>
    </Grid>
  );
}

registerComponent<ScanningConfig>({
  id: "scanning",
  name: "Scanning",
  description:
    "SCANsat coverage of the current body, with your scanning vessels and anomalies.",
  tags: ["scan", "fleet"],
  defaultSize: { w: 6, h: 10 },
  minSize: { w: 4, h: 4 },
  component: ScanningComponent,
  openConfigOnAdd: false,
  dataRequirements: [
    "scansat.available",
    "scansat.scanningVessels",
    "vessel.identity",
    "trackingStation.bodies",
    "vessel.surface",
    // The minimap's own read, and it was missing: the app carries
    // `vessel.flight` by default so the widget worked, while the declaration a
    // stream-status badge and a render harness both derive from said the widget
    // did not need it, and the minimap rendered "no active vessel" forever.
    "vessel.flight",
  ],
  defaultConfig: {},
  actions: [],
  // Augment slot. `sections`: extra coverage rows appended to the
  // per-scan-type coverage list (a resource-scanning Uplink's own coverage is
  // the canonical filler). Renders nothing until an Uplink registers. Custom
  // map LAYERS go to ground-track.overlay.
  augmentSlots: ["scanning.sections"],
  pushable: true,
  owner: SCANSAT,
});

export { ScanningComponent };
