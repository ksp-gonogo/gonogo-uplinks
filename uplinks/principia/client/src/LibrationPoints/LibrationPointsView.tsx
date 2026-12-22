import {
  buildElements,
  CELESTIAL_FACTS,
  type ComponentProps,
  type ControlFrame,
  type OrbitElements,
  type SystemPoses,
  stillTrue,
  useActionInput,
  useProcessor,
  useStream,
  useSystemInstant,
  useTelemetry,
} from "@ksp-gonogo/sitrep-sdk";
import {
  CONTROL_FRAME_TOPIC,
  LIBRATION_REFUSALS,
  type LibrationAnswer,
  librationPairLabel,
  librationPairsOf,
  type OrbitTrajectory,
  systemInstantOf,
  TRAJECTORY_SCALE_CONVENTIONS,
  TrajectoryFrameKindLike,
  trajectoryFrameLabel,
  useOrbitTrajectory,
} from "@ksp-gonogo/sitrep-sdk/frames";
import {
  DeclinedEmptyState,
  derivedMarking,
  ephemerisFigureOf,
  FieldLabel,
  FramedDisplay,
  Panel,
  Section,
  Select,
  Text,
} from "@ksp-gonogo/ui-kit";
import type { CSSProperties } from "react";
import { useMemo, useState } from "react";
import {
  AUTO_PAIR,
  type LibrationPointsActions,
  type LibrationPointsConfig,
} from "./config.js";
import { LibrationDiagram } from "./LibrationDiagram.js";
import { LibrationReadouts } from "./LibrationReadouts.js";
import {
  answersAt,
  autoPair,
  resolveFor,
  vesselInertialAt,
} from "./pairResolution.js";

/** Bucket the instant shown so the points recompute about once a second, not once a render. */
const UT_BUCKET_SECONDS = 1;

/**
 * Which second `poses` are in and how many bodies are placed there, as one
 * string. The count changes when the provider's answer arrives, which on a
 * paused game is the only thing that does.
 */
function instantKey(poses: SystemPoses | undefined): string | null {
  if (poses === undefined || !Number.isFinite(poses.ut)) return null;
  const placed = Object.values(poses.poseByIndex).filter(
    (pose) => pose.position !== null && pose.atUt === poses.ut,
  ).length;
  return `${Math.floor(poses.ut / UT_BUCKET_SECONDS)}|${placed}`;
}

type OrbitReading = ReturnType<typeof useTelemetry<"vessel.orbit">>;

/**
 * The craft's orbit as a claim about now: a current observation, or a held one
 * overlaid by what the conic moved (the phase). A held orbit with no model is
 * not an orbit of now, so there is no craft. `reckoning.value` alone is not an
 * orbit.
 */
function orbitOfNow(reading: OrbitReading) {
  if (reading.state === "observed") {
    return reading.reckoning.status === "available"
      ? { ...reading.value, ...reading.reckoning.value }
      : reading.value;
  }
  if (reading.state === "held" && reading.reckoning.status === "available") {
    return { ...reading.value, ...reading.reckoning.value };
  }
  return undefined;
}

/** The sentence a refusal shows instead of a diagram. */
function refusalCopy(answer: LibrationAnswer): string {
  if (answer.refusal === LIBRATION_REFUSALS.NotAttempted) {
    return "No pair chosen yet, so no libration points have been sought. Pick one above.";
  }
  return answer.because;
}

export function LibrationPointsComponent({
  config,
  id,
}: Readonly<ComponentProps<LibrationPointsConfig>>) {
  // gonogo:reads trackingStation.bodies
  const catalogue = useProcessor(CELESTIAL_FACTS);
  const poses = useSystemInstant();
  const facts =
    catalogue?.state === "observed" || catalogue?.state === "held"
      ? catalogue.value
      : undefined;

  const orbitReading = useTelemetry("vessel.orbit");
  const orbit = orbitOfNow(orbitReading);
  // The craft's figures are derived from this orbit, so they carry its mark: a model carrying it past the received edge marks them modelled.
  const orbitMarking =
    orbitReading.state === "observed" || orbitReading.state === "held"
      ? derivedMarking(orbitReading)
      : null;
  const identityReading = useTelemetry("vessel.identity");
  const identity = stillTrue(identityReading, undefined);

  const candidates = useMemo(() => librationPairsOf(facts), [facts]);

  const frameReading = useStream<ControlFrame>(CONTROL_FRAME_TOPIC);
  // The selected frame is a setting, which a quiet link does not change.
  const controlFrame =
    frameReading.state === "observed" || frameReading.state === "held"
      ? frameReading.value
      : undefined;

  // The one control: the pair is the frame. Seeded from config, switchable live.
  const [chosen, setChosen] = useState<string>(config?.pair ?? AUTO_PAIR);
  const chosenIndex =
    chosen === AUTO_PAIR ? null : (facts?.indexByName[chosen] ?? null);
  const chosenIsMissing = chosen !== AUTO_PAIR && chosenIndex === null;

  useActionInput<LibrationPointsActions>({
    "cycle-pair": (payload) => {
      if (payload.kind === "button" && payload.value !== true) return undefined;
      const order = [
        AUTO_PAIR,
        ...candidates.flatMap((pair) =>
          pair.secondaryName ? [pair.secondaryName] : [],
        ),
      ];
      const next = order[(order.indexOf(chosen) + 1) % order.length];
      setChosen(next);
      return { pair: next };
    },
  });

  const shownAt = instantKey(poses);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shownAt` stands for the poses, which are a new object every frame
  const system = useMemo(
    () =>
      facts === undefined || poses === undefined || shownAt === null
        ? null
        : systemInstantOf(facts, poses),
    [facts, shownAt],
  );
  // The points are solved at the instant the bodies were placed at, so the two never disagree.
  const ut = system?.ut ?? Number.NaN;

  // The SDK's conversion is the one place `vessel.orbit`'s degree/radian mix is normalised.
  const elements = useMemo<OrbitElements | null>(
    () => (orbit?.sma.isFinite() ? buildElements(orbit) : null),
    [orbit],
  );

  const vesselState = useMemo(
    () =>
      system === null
        ? null
        : vesselInertialAt(elements, orbit?.referenceBodyIndex, system),
    [elements, orbit?.referenceBodyIndex, system],
  );

  // The points move with the bucketed instant alone, so the craft's orbit changing every frame does not re-solve them.
  const answerOf = useMemo(
    () => answersAt(facts, ut, system),
    [facts, ut, system],
  );

  const secondaryIndex = useMemo(() => {
    if (chosen !== AUTO_PAIR) return chosenIndex;
    return autoPair(
      facts,
      candidates,
      ut,
      system,
      vesselState,
      identity?.parentBodyIndex,
      controlFrame,
      answerOf,
    );
  }, [
    chosen,
    chosenIndex,
    facts,
    candidates,
    ut,
    system,
    vesselState,
    identity?.parentBodyIndex,
    controlFrame,
    answerOf,
  ]);

  const { answer, offset } = useMemo(
    () =>
      resolveFor(
        facts,
        secondaryIndex,
        ut,
        system,
        vesselState,
        answerOf,
      ),
    [facts, secondaryIndex, ut, system, vesselState, answerOf],
  );

  const drawn = answer.refusal === LIBRATION_REFUSALS.NotRefused;

  // The craft's path sampled in this frame: an ellipse in the orbit's plane is a rosette in this one.
  const readFrame = useMemo(
    () =>
      facts !== undefined && drawn
        ? { readFrame: { choice: answer.frameChoice, facts } }
        : undefined,
    [facts, drawn, answer.frameChoice],
  );
  const trajectory: OrbitTrajectory | null = useOrbitTrajectory(
    orbit,
    readFrame,
  );
  const trajectoryWithheld =
    trajectory !== null && trajectory.shape === "withheld" ? trajectory : null;
  const secondaryBody =
    answer.pair === null
      ? null
      : (facts?.bodies.find((b) => b.index === answer.pair?.secondaryIndex) ??
        null);
  const primaryBody =
    answer.pair?.primaryIndex == null
      ? null
      : (facts?.bodies.find((b) => b.index === answer.pair?.primaryIndex) ??
        null);

  return (
    <Panel
      panelTitle="LIBRATION"
      // The readouts are the panel's aside, as the System view's almanac is, so the picture keeps the body.
      panelSidebar={
        drawn ? (
          <Section as="ul" gap="rows" style={READOUTS}>
            <LibrationReadouts
              answer={answer}
              offset={offset}
              hasCraft={orbit !== undefined}
              craftMarking={orbitMarking}
              ephemerisFigure={ephemerisFigureOf(poses, [
                primaryBody,
                secondaryBody,
              ])}
            />
          </Section>
        ) : undefined
      }
      panelToolbar={
        <div style={PAIR_LABEL}>
          {/* Scoped to the instance so two of these widgets never share a control id. */}
          <FieldLabel htmlFor={`${id}-libration-pair`}>Pair</FieldLabel>
          <Select
            id={`${id}-libration-pair`}
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
          >
            {/* The short form: the toolbar shares its row with the label, and the caption names the resolved pair. */}
            <option value={AUTO_PAIR}>Auto</option>
            {candidates.map((pair) => (
              <option
                key={pair.secondaryIndex}
                value={pair.secondaryName ?? ""}
              >
                {librationPairLabel(pair)}
              </option>
            ))}
            {chosenIsMissing && (
              // The saved pair stays the choice when this save has no such body, so the control never shows a pair not being drawn.
              <option value={chosen}>{chosen} (not in this system)</option>
            )}
          </Select>
        </div>
      }
      sections={[
        <Section key="frame" full>
          <Text level="muted" size="xs">
            {trajectoryFrameLabel(
              {
                kind: TrajectoryFrameKindLike.RotatingPulsating,
                primaryBodyIndex: answer.pair?.primaryIndex ?? undefined,
                secondaryBodyIndex: answer.pair?.secondaryIndex,
                lengthsPulsate: true,
                scaleConvention:
                  TRAJECTORY_SCALE_CONVENTIONS.separationAtPointInstant,
                unitLength: answer.frame?.unitLength,
              },
              facts,
            )}
          </Text>
          {/* Beside the caption, not over the picture: only the craft's curve is refused. */}
          {drawn && trajectoryWithheld && (
            <DeclinedEmptyState declined={trajectoryWithheld.declined} />
          )}
        </Section>,
        <Section key="view" fill>
          {!drawn ? (
            <div style={REFUSAL} role="status" aria-live="polite">
              <Text level="muted" size="sm">
                {refusalCopy(answer)}
              </Text>
            </div>
          ) : (
            <FramedDisplay style={DIAGRAM_FRAME}>
              <LibrationDiagram
                answer={answer}
                offset={offset}
                primaryRadius={primaryBody?.radius ?? null}
                secondaryRadius={secondaryBody?.radius ?? null}
                vesselName={
                  typeof identity?.name === "string" ? identity.name : null
                }
                trajectory={trajectory}
              />
            </FramedDisplay>
          )}
        </Section>,
      ]}
    />
  );
}

const PAIR_LABEL: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-related)",
};

const DIAGRAM_FRAME: CSSProperties = { flex: 1, minWidth: 0, minHeight: 0 };

const READOUTS: CSSProperties = { flex: "0 0 auto" };

const REFUSAL: CSSProperties = {
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  textAlign: "center",
  padding: "var(--inset-refusal)",
};
