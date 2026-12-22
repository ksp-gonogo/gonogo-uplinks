import { value } from "@ksp-gonogo/sitrep-sdk";
import {
  Button,
  type CommandButtonHandle,
  Disclosure,
  Field,
  FieldLabel,
  magnitudeOf,
  MissionDate,
  Row,
  RowName,
  Select,
  Stack,
  Switch,
  Text,
  TextField,
  Unit,
  UnitInput,
} from "@ksp-gonogo/ui-kit";
import { useId, useState } from "react";
import type {
  Rp1CentreEntry,
  Rp1ConstructionRates,
  Rp1LcPricing,
} from "../__generated__/contract.js";
import { quoteNewComplex, quoteNewComplexBuild } from "./lcCost.js";

/** Build a new launch complex. Must match `Rp1ComplexConstructionCommands.NewComplexCommand`. */
export const RP1_COMPLEX_NEW_COMMAND = "rp1.complex.new";

/**
 * Building a launch complex from nothing.
 *
 * <para><b>Every field is required and none is defaulted, which is deliberate
 * rather than strict.</b> The tonnage, the envelope and the human rating are all
 * priced: human rating alone multiplies the pad half by 1.5 and the integration
 * half by 2, so a substituted default would silently halve or double the price of
 * the thing being bought. The tonnage does something worse than cost money, and
 * the form says so: RP-1 records it as `massOrig` and holds every later renovation
 * between half and twice it, for the life of the complex.</para>
 *
 * <para><b>The centre is the one choice RP-1 does not offer.</b> Its own window has
 * no picker and builds wherever the game's camera happens to be. A career under
 * KSCSwitcher has several, and a command dispatched from a remote vantage cannot
 * mean "wherever you are looking", so the wire records which was chosen. With one
 * centre the form picks it and says which.</para>
 *
 * <para><b>The price is quoted live and the press does not spend it.</b> See
 * `lcCost.ts` for why the arithmetic is here, and `PadNewControl` for what a
 * shortfall actually does: RP-1 draws a construction down as it builds and slows
 * rather than refuses, so a balance that does not cover this is a pace problem.</para>
 */
export function NewComplexControl({
  centres,
  existingNames,
  funds,
  handle,
  pricing,
  rates,
}: Readonly<{
  centres: readonly Rp1CentreEntry[];
  /** Complex names already at the chosen centre, which RP-1 refuses a duplicate of. */
  existingNames: (kscName: string) => readonly string[];
  funds: number | null;
  handle: CommandButtonHandle;
  pricing: Rp1LcPricing | undefined;
  /** What a new complex is costed at per centre, for the draw and finish date. */
  rates: Rp1ConstructionRates | undefined;
}>) {
  const [name, setName] = useState("");
  const [massMax, setMassMax] = useState(value("t", 100));
  const [width, setWidth] = useState(value("m", 10));
  const [height, setHeight] = useState(value("m", 20));
  const [depth, setDepth] = useState(value("m", 10));
  const [humanRated, setHumanRated] = useState(false);
  const [staffOnComplete, setStaffOnComplete] = useState(false);
  const centreId = useId();
  const [kscName, setKscName] = useState<string | null>(null);

  const named = centres
    .map((c) => c.kscName)
    .filter((n): n is string => n != null);
  // One centre needs no choosing, but the wire still records which: a command
  // that meant "the only one" would stop meaning anything the day a career has two.
  const chosen = kscName ?? (named.length === 1 ? named[0] : null);

  const trimmed = name.trim();
  const taken = chosen == null ? [] : existingNames(chosen);
  const duplicate = taken.some(
    (existing) => existing.toLowerCase() === trimmed.toLowerCase(),
  );

  const spec = {
    humanRated,
    isHangar: false,
    massMax: magnitudeOf(massMax) ?? 0,
    resources: new Map<string, number>(),
    sizeMaxDepth: magnitudeOf(depth) ?? 0,
    sizeMaxHeight: magnitudeOf(height) ?? 0,
    sizeMaxWidth: magnitudeOf(width) ?? 0,
  };
  const quote = quoteNewComplex(spec, pricing);
  const build =
    quote === null
      ? null
      : quoteNewComplexBuild(
          quote.total,
          rates?.newComplexes?.find((r) => r.centre === chosen),
        );
  const pricedAt = magnitudeOf(rates?.refreshedAt);
  const short = funds !== null && quote !== null && funds < quote.total;
  const massed = spec.massMax > 0;

  return (
    /* A small trailing button rather than a full-width chevron band, matching
       the complex cards' own detail expander: the two are the same primitive and
       had drawn as two different controls. */
    <Disclosure
      aria-label="Build a new launch complex"
      asButton
      buttonSize="sm"
      chevron={false}
      label={(open: boolean) =>
        open ? "Hide new complex" : "Build a new complex"
      }
      panelHeight="auto"
      variant="inline"
    >
      <Stack gap="related-dense">
        {named.length > 1 && (
          <Field>
            <FieldLabel htmlFor={centreId}>Centre</FieldLabel>
            <Select
              fit
              id={centreId}
              onChange={(e) => setKscName(e.target.value || null)}
              value={chosen ?? ""}
            >
              <option value="">Choose a centre</option>
              {named.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {named.length === 1 && (
          <Row as="div">
            <RowName>Centre</RowName>
            <Text size="xs">{named[0]}</Text>
          </Row>
        )}

        <TextField
          invalid={
            duplicate
              ? "a complex at this centre already has that name"
              : undefined
          }
          label="Name"
          maxLength={64}
          onChange={setName}
          placeholder="complex name"
          value={name}
        />

        <UnitInput
          label="Tonnage limit"
          onChange={setMassMax}
          unit="t"
          value={massMax}
        />
        {/*
          RP-1 keeps this as massOrig and holds every later renovation to
          max(3, floor(x2)) above and max(1, ceil(x0.5)) below, permanently. It is
          the one field here whose consequence outlives the purchase.
        */}
        <Text size="xs" level="muted">
          renovations later are held between{" "}
          <Unit
            value={value("t", Math.max(1, Math.ceil(spec.massMax * 0.5)))}
          />{" "}
          and{" "}
          <Unit value={value("t", Math.max(3, Math.floor(spec.massMax * 2)))} />
        </Text>

        <UnitInput label="Width" onChange={setWidth} unit="m" value={width} />
        <UnitInput
          label="Height"
          onChange={setHeight}
          unit="m"
          value={height}
        />
        <UnitInput label="Length" onChange={setDepth} unit="m" value={depth} />

        <Switch
          checked={humanRated}
          label="Human-rated"
          onChange={setHumanRated}
        />
        <Switch
          checked={staffOnComplete}
          label="Assign idle engineers when it is built"
          onChange={setStaffOnComplete}
        />

        {build !== null && pricedAt !== null && (
          <>
            <Row as="div">
              <RowName>Daily draw</RowName>
              <Text
                size="xs"
                title="At the full work rate; a lower rate draws less per day"
              >
                {Math.round(build.costPerDay).toLocaleString("en-US")} f/day
              </Text>
            </Row>
            <Row as="div">
              <RowName>Done if queued now</RowName>
              <Text size="xs">
                <MissionDate value={pricedAt + build.buildSeconds} />
              </Text>
            </Row>
          </>
        )}

        <Row as="div">
          <Text size="xs" tone={short ? "warn" : undefined} level="muted">
            {quote === null ? (
              "no price: RP-1 has not said what this would cost"
            ) : (
              <>
                <Unit value={value("funds", quote.total)} />
                {short && " · more than the balance, so it builds slower"}
              </>
            )}
          </Text>
          <Button
            command={handle.with(
              {
                assignEngineersOnComplete: staffOnComplete,
                humanRated,
                kscName: chosen ?? "",
                massMax: spec.massMax,
                name: trimmed,
                size: {
                  sizeMaxDepth: spec.sizeMaxDepth,
                  sizeMaxHeight: spec.sizeMaxHeight,
                  sizeMaxWidth: spec.sizeMaxWidth,
                },
              },
              { label: `Build ${trimmed} at ${chosen ?? ""}` },
            )}
            variant="ghost"
            aria-label={`Build ${trimmed} at ${chosen}`}
            confirmAriaLabel={`Confirm building ${trimmed}, whose tonnage limit fixes its renovation range for life`}
            confirmLabel="Confirm"
            unavailable={
              trimmed === ""
                ? "Name the complex before building it"
                : duplicate
                  ? "a complex at this centre already has that name"
                  : chosen == null
                    ? "Choose which space centre builds it"
                    : !massed
                      ? "Give the complex a tonnage limit"
                      : quote === null
                        ? "RP-1 has not priced this complex"
                        : null
            }
            size="sm"
          >
            Build
          </Button>
        </Row>
      </Stack>
    </Disclosure>
  );
}
