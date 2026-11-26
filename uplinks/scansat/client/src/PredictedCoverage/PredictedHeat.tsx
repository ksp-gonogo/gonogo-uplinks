import type { PlanningSlotProps } from "@ksp-gonogo/sitrep-sdk";
import { useTelemetry } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf } from "@ksp-gonogo/ui-kit";
import { claimedRuns } from "../Planning/scanSpans.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { surfaceScaleOf } from "../Planning/scanModel.js";
import {
  accumulateHeatAsync,
  type ScannerHeat,
} from "./accumulate.js";
import { drawHeat } from "./drawHeat.js";
import { bodyNameOf, heatDrawnOn } from "./planBody.js";
import { usePlannedScanners } from "./usePlannedScanners.js";

/** The Topic the heat reads of the game besides the plan, which the augment declares so the host subscribes to it. */
export const PREDICTED_HEAT_CHANNELS = ["trackingStation.bodies"] as const;

/** The pattern's tile is `size` device pixels across, so a canvas drawn at the screen's pixel density keeps it crisp. */
function devicePattern(
  size: number,
  dpr: number,
  paint: (g: CanvasRenderingContext2D, scale: number) => void,
  fallback: string,
): CanvasPattern | string {
  const tile = document.createElement("canvas");
  const pixels = Math.max(1, Math.round(size * dpr));
  tile.width = pixels;
  tile.height = pixels;
  const g = tile.getContext("2d");
  if (!g) return fallback;
  paint(g, pixels / size);
  const pattern = g.createPattern(tile, "repeat");
  if (!pattern) return fallback;
  /* The canvas is drawn under a scale of `dpr`, which the tile's own pixels undo. */
  pattern.setTransform(new DOMMatrix().scale(1 / dpr));
  return pattern;
}

/** A hatch of diagonal lines in one colour, for the cells whose coverage is not known. */
function hatch(
  rgb: readonly [number, number, number],
  dpr: number,
): CanvasPattern | string {
  const color = `rgb(${rgb.join(",")})`;
  return devicePattern(
    6,
    dpr,
    (g, k) => {
      g.strokeStyle = color;
      g.lineWidth = 2 * k;
      g.beginPath();
      g.moveTo(-k, 7 * k);
      g.lineTo(7 * k, -k);
      g.stroke();
    },
    color,
  );
}

/** A fine grid of dots in one colour, for the cells covered at or above the scanner's best height. */
function dots(
  rgb: readonly [number, number, number],
  dpr: number,
): CanvasPattern | string {
  const color = `rgb(${rgb.join(",")})`;
  return devicePattern(
    3,
    dpr,
    (g, k) => {
      g.fillStyle = color;
      g.fillRect(0, 0, k, k);
    },
    color,
  );
}

/**
 * The share of the plan's runs that cover each cell of the body with each of
 * the craft's scanners, drawn over the map. It draws nothing while the map shows
 * a body the plan does not fly about, which it tells by the body the plan's
 * craft is about.
 */
export function PredictedHeat(
  props: PlanningSlotProps<"ground-track.predicted">,
) {
  const { plan, ...ctx } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const { craft, scanners, coverage } = usePlannedScanners(ctx.bodyName);
  const bodies = useTelemetry("trackingStation.bodies");
  /* The sphere of influence of the body on the map, which a footprint's lowest height and highest depend on. */
  const soiRadius = useMemo(() => {
    const list =
      bodies.state === "observed" || bodies.state === "held"
        ? bodies.value.bodies
        : undefined;
    const body = list?.find((b) => b.name === ctx.bodyName);
    const soi = magnitudeOf(body?.sphereOfInfluence);
    return soi != null && ctx.bodyRadius !== undefined
      ? soi - ctx.bodyRadius
      : Number.POSITIVE_INFINITY;
  }, [bodies, ctx.bodyName, ctx.bodyRadius]);
  /* The plan flies about the body its craft starts about, which a held identity still states. */
  const identity = useTelemetry("vessel.identity");
  const planBody = bodyNameOf(
    identity.state === "observed" || identity.state === "held"
      ? identity.value.parentBodyIndex
      : undefined,
    bodies.state === "observed" || bodies.state === "held"
      ? bodies.value.bodies
      : undefined,
  );
  const onThisBody = heatDrawnOn(planBody, ctx.bodyName, plan.runs.length);
  const [heats, setHeats] = useState<ScannerHeat[]>([]);

  useEffect(() => {
    if (!onThisBody || !craft || ctx.bodyRadius === undefined) {
      setHeats([]);
      return;
    }
    const controller = new AbortController();
    const radius = ctx.bodyRadius;
    /*
     * Each scanner claims ground only while it is on, as each run states it: inside that run's own steps for a
     * type the scanner takes in, and over the stretches that run has its device on. A run that never reaches
     * such a step claims nothing, and one whose steps are not stated is drawn as not known.
     */
    Promise.all(
      scanners.map((scanner) =>
        accumulateHeatAsync(
          {
            runs: claimedRuns(plan.runs, scanner.types, scanner.device),
            scanners: [scanner],
            body: {
              soiRadius,
              surfaceScale: surfaceScaleOf(radius, craft.homeRadius),
            },
            subsolarAt: plan.subsolarAt,
            daylightCheck: craft.daylightCheck,
            coverage,
          },
          { signal: controller.signal },
        ),
      ),
    ).then((done) => {
      if (controller.signal.aborted || done.some((d) => !d)) return;
      setHeats(done.flatMap((d) => d ?? []));
    });
    return () => controller.abort();
  }, [onThisBody, craft, scanners, coverage, plan, soiRadius, ctx.bodyRadius]);

  useEffect(() => {
    const el = canvas.current;
    const c2d = el?.getContext("2d");
    if (!el || !c2d) return;
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHeat(c2d, heats, {
      width: ctx.width,
      height: ctx.height,
      repeatWidth: ctx.worldW * ctx.camera.zoom,
      project: ctx.project,
      pixelRatio: dpr,
      hatch: (rgb) => hatch(rgb, dpr),
      dots: (rgb) => dots(rgb, dpr),
    });
  }, [
    dpr,
    heats,
    ctx.width,
    ctx.height,
    ctx.worldW,
    ctx.camera.zoom,
    ctx.project,
  ]);

  return (
    <canvas
      ref={canvas}
      data-predicted-coverage={heats.length}
      width={Math.round(ctx.width * dpr)}
      height={Math.round(ctx.height * dpr)}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      }}
      aria-hidden="true"
    />
  );
}
