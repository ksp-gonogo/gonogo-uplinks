// SCANsat per-scan-type coverage readout for GroundTrack.
//
// Fills Ground Track's `ground-track.sections` slot with the compact below-map
// coverage panel. It lives here rather than in core GroundTrack so that GroundTrack
// reads neither `scansat.coverage.<body>.<type>` nor `scansat.scanningVessels`
// itself: augment, do not embed. The rows are sourced from this Uplink's own
// scan schema (`../schema`) rather than the shared core copy.
//
// `ground-track.sections` is a below-content panel slot: GroundTrack passes down
// only the mapped body name (plus per-namespace augment settings, unused
// here): this augment reads its own `scansat.coverage.<body>.<type>` and
// `scansat.scanningVessels` Topics directly, through `useStream` and
// `useScanningVessels`.
//
// Presence-gated on `requires: "scansat"`: renders only while
// `scansat.available` is live, so an install without SCANsat never mounts
// it: zero impact on GroundTrack for non-SCANsat users.

import {
  registerAugment,
  SettingKind,
  useStream,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ContainerBreak,
  LockScope,
  type LockSummary,
  NULL_DISPLAY,
  speakQuantity,
  Tooltip,
  Unit,
  useAugmentSettings,
  useWidgetScope,
} from "@ksp-gonogo/ui-kit";
import type { CSSProperties, ReactNode } from "react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useScanningVessels } from "../ScanCoverage/useScanLayers.js";
import { useSavedLayer } from "../ScanCoverage/useSavedLayer.js";
import type { SCANType } from "../schema.js";
import { SCAN_TYPE } from "../schema.js";
import { CoverageGrid } from "../Planning/scanModel.js";
import { SCANSAT } from "../uplink.js";

const COVERAGE_PANEL_ID = "scansat-coverage-panel";

const COVERAGE_TYPES: { type: SCANType; label: string; name: string }[] = [
  { type: SCAN_TYPE.AltimetryHiRes, label: "Alt Hi", name: "Altimetry (Hi)" },
  { type: SCAN_TYPE.AltimetryLoRes, label: "Alt Lo", name: "Altimetry (Lo)" },
  { type: SCAN_TYPE.Biome, label: "Biome", name: "Biome" },
  { type: SCAN_TYPE.ResourceHiRes, label: "Res Hi", name: "Resource (Hi)" },
  { type: SCAN_TYPE.ResourceLoRes, label: "Res Lo", name: "Resource (Lo)" },
];

/** The most scanned types the collapsed chip names before it folds the rest into "+N". */
const MAX_NAMED_SCANNING = 2;

/**
 * Compact per-scan-type coverage readout for the mapped body, plus a
 * summary of which scan types currently have an in-range / best-range
 * scanner. Driven entirely by `scansat.coverage.<body>.<type>` and the
 * sensors on `scansat.scanningVessels` for this body.
 */
function coveragePanel(read: CoverageRead) {
  const scanningVessels = useScanningVessels();
  // The mapped body comes from the host widget's published SCOPE, not from slot
  // props: `ground-track.sections` is the framework's universal segment now, and a
  // universal segment carries no props.
  const bodyName = useWidgetScope("ground-track")?.bodyName;
  const show = useAugmentSettings(COVERAGE_PANEL_ID).values.show !== false;
  const [open, setOpen] = useState(false);
  const [reads, setReads] = useState<ReadonlyMap<SCANType, number>>(new Map());
  const report = useCallback((type: SCANType, pct: number | null) => {
    setReads((prev) => {
      if (prev.get(type) === (pct ?? undefined)) return prev;
      const next = new Map(prev);
      if (pct == null) next.delete(type);
      else next.set(type, pct);
      return next;
    });
  }, []);
  const rowsId = useId();

  // Aggregate per-type range state across every scanning vessel on this
  // body: a type is "best" if any sensor is bestRange, "scanning" if any
  // is inRange. Vessels on other bodies are excluded.
  const rangeByType = useMemo(() => {
    const map = new Map<number, { inRange: boolean; bestRange: boolean }>();
    if (!bodyName || !Array.isArray(scanningVessels)) return map;
    for (const v of scanningVessels) {
      if (v.body !== bodyName) continue;
      for (const s of v.sensors) {
        const cur = map.get(s.type) ?? { inRange: false, bestRange: false };
        map.set(s.type, {
          inRange: cur.inRange || s.inRange,
          bestRange: cur.bestRange || s.bestRange,
        });
      }
    }
    return map;
  }, [scanningVessels, bodyName]);

  // The types a scanner on this body is mapping now, in the order SCANsat
  // lists them, each with the figure its row reports.
  const scanningTypes = COVERAGE_TYPES.flatMap(({ type, name }) => {
    const range = rangeByType.get(type);
    const pct = reads.get(type);
    return (range?.inRange || range?.bestRange) && pct !== undefined
      ? [{ name, pct }]
      : [];
  });

  if (!bodyName || !show) return null;

  return (
    // `<section>` for its implicit role="region" (a plain `<div role="region">`
    // trips biome's useSemanticElements; the styled.div this replaced hid the
    // intrinsic element from that rule).
    // The section is the size container each row's layout is measured against.
    <section
      aria-label={`Scan coverage for ${bodyName}`}
      style={COVERAGE_COLUMN}
    >
      <CoverageSummary
        reads={reads}
        scanning={scanningTypes}
        open={open}
        controls={rowsId}
        onToggle={() => setOpen((o) => !o)}
      />
      {/* The rows stay mounted while collapsed: each one reports its figure up
          for the summary, and a row is where a locked scan type is caught, so
          the summary cannot read the Topics itself without locking the panel. */}
      <div
        id={rowsId}
        style={open ? COVERAGE_ROWS : COVERAGE_ROWS_HIDDEN}
      >
        {/* One lock scope per row: a scan type the save has not unlocked
            (Alt Hi wants Advanced Electrics) replaces its own row, and the
            others keep drawing. */}
        {COVERAGE_TYPES.map(({ type, label }) => (
          <LockScope
            key={type}
            fallback={(lock) => <LockedCoverageRow label={label} lock={lock} />}
          >
            <CoverageRow
              bodyName={bodyName}
              scanType={type}
              label={label}
              range={rangeByType.get(type)}
              read={read}
              onRead={report}
            />
          </LockScope>
        ))}
      </div>
    </section>
  );
}

/** Reads one scan type's coverage of a body, in percent, or `undefined` where it is not known. */
type CoverageRead = (bodyName: string, scanType: SCANType) => number | undefined;

/** The live read: a held or observed reading of the Topic, nothing otherwise. */
const readStreamCoverage: CoverageRead = (bodyName, scanType) => {
  // biome-ignore lint/correctness/useHookAtTopLevel: a stable function chosen per component, always the same hook order
  const reading = useStream<number>(`scansat.coverage.${bodyName}.${scanType}`);
  return reading.state === "observed" || reading.state === "held"
    ? reading.value
    : undefined;
};

/**
 * The read in Planning: the percentage of the save's own plane (`scansat.saved`, delivered now, which is all the editor
 * has, or the live `scansat.mask` of a flight), worked out as the scan step's card works it out; the scalar Topic where
 * no plane has come. A planning screen answers a Topic about the game as pending, so these are read off the stream
 * client. A type with neither is not known, never 0.
 */
const readSavedCoverage: CoverageRead = (bodyName, scanType) => {
  // biome-ignore lint/correctness/useHookAtTopLevel: a stable function chosen per component, always the same hook order
  const plane = useSavedLayer<{ bits?: unknown } | null>([
    `scansat.saved.${bodyName}.${scanType}`,
    `scansat.mask.${bodyName}.${scanType}`,
  ]);
  // biome-ignore lint/correctness/useHookAtTopLevel: a stable function chosen per component, always the same hook order
  const saved = useSavedLayer<number>(`scansat.coverage.${bodyName}.${scanType}`);
  // biome-ignore lint/correctness/useHookAtTopLevel: a stable function chosen per component, always the same hook order
  const fromPlane = useMemo(() => {
    if (typeof plane?.bits !== "string") return undefined;
    const text = atob(plane.bits);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return CoverageGrid.fromBits(bytes).percent();
  }, [plane]);
  if (fromPlane !== undefined) return fromPlane;
  return typeof saved === "number" ? saved : undefined;
};

const CoveragePanel = () => coveragePanel(readStreamCoverage);

/** The same panel in Planning, reading the save's coverage. */
const CoveragePanelPlanning = () => coveragePanel(readSavedCoverage);

/**
 * The collapsed face of the coverage readout, with a button that shows or hides
 * the per-type rows. While a scanner on the mapped body is mapping, it names
 * each such scan type with its percentage (`scanning`), folding any beyond the
 * first two into "+N". With none in range it shows the mean of the scan types
 * whose percentage is known (`reads`): locked and unread types are left out of
 * the mean, and with none known it draws the null token.
 */
function CoverageSummary({
  reads,
  scanning,
  open,
  controls,
  onToggle,
}: Readonly<{
  reads: ReadonlyMap<SCANType, number>;
  scanning: ReadonlyArray<{ name: string; pct: number }>;
  open: boolean;
  controls: string;
  onToggle: () => void;
}>) {
  const known = [...reads.values()];
  const mean =
    known.length === 0
      ? null
      : Math.max(
          0,
          Math.min(100, known.reduce((a, b) => a + b, 0) / known.length),
        );
  return (
    <button
      type="button"
      style={SUMMARY_BUTTON}
      aria-expanded={open}
      aria-controls={controls}
      aria-label={
        scanning.length === 0
          ? "Mean coverage"
          : `Coverage: ${scanning
              .slice(0, MAX_NAMED_SCANNING)
              .map(({ name, pct }) => `${name} ${speakQuantity(value("%", pct), { decimals: 0 })}`)
              .join(", ")}${
              scanning.length > MAX_NAMED_SCANNING
                ? ` +${scanning.length - MAX_NAMED_SCANNING}`
                : ""
            }`
      }
      onClick={onToggle}
    >
      <span style={CHEVRON}>
        {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
      </span>
      {scanning.length === 0 ? (
        <>
          <span style={LABEL}>Mean coverage</span>
          <span style={COVERAGE_VALUE}>
            <Unit value={mean == null ? null : value("%", mean)} decimals={0} />
          </span>
        </>
      ) : (
        <>
          {scanning.slice(0, MAX_NAMED_SCANNING).map(({ name, pct }) => (
            <span key={name} style={SCANNING_ITEM}>
              <span style={LABEL}>{name}</span>
              <span style={COVERAGE_VALUE}>
                <Unit value={value("%", Math.max(0, Math.min(100, pct)))} decimals={0} />
              </span>
            </span>
          ))}
          {scanning.length > MAX_NAMED_SCANNING ? (
            <span style={LABEL}>+{scanning.length - MAX_NAMED_SCANNING}</span>
          ) : null}
        </>
      )}
    </button>
  );
}

function CoverageRow({
  bodyName,
  scanType,
  label,
  range,
  read,
  onRead,
}: Readonly<{
  bodyName: string;
  scanType: SCANType;
  label: string;
  range: { inRange: boolean; bestRange: boolean } | undefined;
  read: CoverageRead;
  onRead: (type: SCANType, pct: number | null) => void;
}>) {
  const pct = read(bodyName, scanType);
  const known = typeof pct === "number" ? pct : null;
  useEffect(() => {
    onRead(scanType, known);
    return () => onRead(scanType, null);
  }, [onRead, scanType, known]);
  // Null, not 0. "0% scanned" says this body is untouched, and it is the
  // figure an operator plans a whole mapping campaign around: read off a scan
  // type whose percentage never arrived, it sends them to fly a survey that
  // was already done.
  const coverage = typeof pct === "number" ? pct : null;
  const filled = coverage == null ? null : Math.max(0, Math.min(100, coverage));
  return (
    <CoverageRowLayout>
      <span style={LABEL}>{label}</span>
      {/* Track: a stadium rail with a filled sub-bar. The fill was a
          `::after` pseudo in styled-components; as an inline style it becomes
          a real child element instead (inline `style` can't express a
          pseudo). An unread coverage draws NO rail: an empty rail is exactly
          what a real 0% renders, so drawing one would put the absent reading
          straight back at the value it is not. The empty cell holds the
          column. */}
      {filled == null ? (
        <div style={IN_BAR_AREA} />
      ) : (
        <div style={TRACK}>
          <div style={{ ...TRACK_FILL, width: `${filled}%` }} />
        </div>
      )}
      <span style={COVERAGE_VALUE}>
        {/* The wire carries 0..100, so the unit is `%` and not `ratio`:
            handing a percent to the ratio kind would multiply it again.
            `<Unit>` draws its own null token for an absent value. */}
        <Unit
          value={coverage == null ? null : value("%", coverage)}
          decimals={0}
        />
      </span>
      {range?.bestRange ? (
        <span style={{ ...CHIP, color: "var(--color-go-text)" }}>best</span>
      ) : range?.inRange ? (
        <span style={{ ...CHIP, color: "var(--color-info-text)" }}>scan</span>
      ) : (
        <span style={{ ...CHIP, color: "var(--color-text-faint)" }}>
          {NULL_DISPLAY}
        </span>
      )}
    </CoverageRowLayout>
  );
}
/** A scan type the save has not unlocked: its label, then the sentence every lock notice reads. */
function LockedCoverageRow({
  label,
  lock,
}: Readonly<{ label: string; lock: LockSummary }>) {
  const sentence =
    lock.hint === undefined ? lock.reason : `${lock.reason}. ${lock.hint}`;
  return (
    <CoverageRowLayout>
      <span style={LABEL}>{label}</span>
      <Tooltip text={lock.hint === undefined ? null : sentence} focusable>
        <span style={LOCK_REASON}>{lock.reason}</span>
      </Tooltip>
    </CoverageRowLayout>
  );
}

/**
 * One scan type's row: a single line where the panel is wide enough to leave the bar some length, and otherwise the
 * label, then the bar across the full width, then the figure and chip.
 */
function CoverageRowLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ContainerBreak
      at={ONE_LINE_MIN_WIDTH}
      narrow={ROW_STACKED}
      wide={ROW_ONE_LINE}
      data-coverage-row=""
    >
      {children}
    </ContainerBreak>
  );
}

// Structural inline styles (CSS-var tokens): this is a bespoke coverage grid,
// no reusable ui-kit primitive fits, so the layout stays local rather than
// carrying styled-components into a consumer widget.

const COVERAGE_COLUMN: CSSProperties = {
  flexShrink: 0,
  display: "flex",
  flexDirection: "column",
  containerType: "inline-size",
  // A size container has no content width, and a centring host may be narrower than a figure beside its chip
  minWidth: "76px",
  // This 3px and ROW_ONE_LINE's 6px below are one decision, not two: the
  // vertical row gap is deliberately half the horizontal cell gap. Both stay
  // literal because the 3 -> 2 snap alone would turn that 2:1 into 3:1.
  gap: "3px",
  paddingTop: "var(--inset-below-rule)",
  marginTop: "var(--gap-related-compact)",
  borderTop: "1px solid var(--color-surface-raised)",
};

const COVERAGE_ROWS: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "3px",
};

const COVERAGE_ROWS_HIDDEN: CSSProperties = { display: "none" };

const SUMMARY_BUTTON: CSSProperties = {
  display: "flex",
  alignItems: "baseline",
  gap: "6px",
  width: "100%",
  padding: 0,
  background: "none",
  border: "none",
  font: "inherit",
  cursor: "pointer",
  textAlign: "left",
};

const SCANNING_ITEM: CSSProperties = {
  display: "inline-flex",
  alignItems: "baseline",
  gap: "6px",
  marginRight: "6px",
  whiteSpace: "nowrap",
};

const CHEVRON: CSSProperties = {
  display: "inline-flex",
  alignSelf: "center",
  flexShrink: 0,
  color: "var(--color-text-faint)",
};

// 12rem, as the px `ContainerBreak` takes
const ONE_LINE_MIN_WIDTH = 192;

const ROW_STACKED: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  gridTemplateAreas: '"label label" "bar bar" "value chip"',
  alignItems: "center",
  columnGap: "6px",
  rowGap: "2px",
  // Sets one scan type's three lines apart from the next's
  paddingBottom: "var(--gap-related-compact)",
};

const ROW_ONE_LINE: CSSProperties = {
  gridTemplateColumns: "48px 1fr 40px auto",
  gridTemplateAreas: '"label bar value chip"',
  // Half of this is COVERAGE_COLUMN's row gap above; see the note there.
  columnGap: "6px",
  paddingBottom: 0,
};

const IN_BAR_AREA: CSSProperties = { gridArea: "bar" };

const LABEL: CSSProperties = {
  gridArea: "label",
  fontSize: "var(--font-size-2xs)",
  letterSpacing: "0.12em",
  color: "var(--color-text-faint)",
  minWidth: "28px",
  textTransform: "uppercase",
};

// A stadium: 3px already exceeds half this 5px track, so --radius-pill is the
// shape it means and it keeps tracking the height. --radius-sm would render
// the same today and stop tracking it.
const TRACK: CSSProperties = {
  gridArea: "bar",
  height: "5px",
  borderRadius: "var(--radius-pill)",
  background: "var(--color-surface-raised)",
  overflow: "hidden",
  position: "relative",
};

const TRACK_FILL: CSSProperties = {
  position: "absolute",
  inset: "0 auto 0 0",
  background: "var(--color-accent-fg)",
};

const COVERAGE_VALUE: CSSProperties = {
  gridArea: "value",
  // Literal: on one line this sits in a fixed 40px grid column and must never truncate
  // (see below). --font-size-base is 15px under @media (pointer: coarse),
  // i.e. on the tier-1 Steam Deck, which is the wrong direction for a nowrap
  // readout in a fixed track.
  fontSize: "14px",
  fontWeight: 700,
  color: "var(--color-text-primary)",
  fontVariantNumeric: "tabular-nums",
  // Numeric readout: never truncate digits. Shrink to fit the row instead of
  // overflowing the panel edge at the 3-col minimum size.
  minWidth: 0,
  whiteSpace: "nowrap",
};

const LOCK_REASON: CSSProperties = {
  // Everything after the label, on one line or two, wrapping so the reason is never cut
  gridArea: "bar-start / bar-start / chip-end / chip-end",
  minWidth: 0,
  overflowWrap: "anywhere",
  fontSize: "var(--font-size-2xs)",
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: "var(--color-text-muted)",
};

// Per-variant colour is applied inline at the call site (best/in/idle).
const CHIP: CSSProperties = {
  gridArea: "chip",
  fontSize: "var(--font-size-2xs)",
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  textAlign: "right",
  minWidth: "4ch",
};

registerAugment({
  id: COVERAGE_PANEL_ID,
  augments: "ground-track.sections",
  requires: "scansat",
  label: "Scan coverage",
  component: CoveragePanel,
  planning: CoveragePanelPlanning,
  settings: [
    {
      key: "show",
      type: SettingKind.Bool,
      label: "Show scan coverage",
      default: true,
    },
  ],
  owner: SCANSAT,
});

export { CoveragePanel, CoveragePanelPlanning };
