import type {
  CommsDelay,
  ComponentProps,
  ConfigComponentProps,
} from "@ksp-gonogo/sitrep-sdk";
import {
  registerComponent,
  useLatestValue,
  useStream,
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  Button,
  ConfigForm,
  EmptyState,
  Field,
  FieldHint,
  FieldLabel,
  FormActions,
  Input,
  Panel,
  Section,
  Select,
  Spinner,
  Unit,
  useModalSaveBar,
} from "@ksp-gonogo/ui-kit";
import { useEffect, useId, useMemo, useRef, useState } from "react";
// Named, not default: `styled-components@6` ships no `exports` map, so under
// nodenext the default import binds to the CJS namespace and `styled.div` is a
// type error. The named export binds in both modes.
import { styled } from "styled-components";
import type {
  KosLogEntry,
  KosProcessorInfo,
} from "../__generated__/contract.js";
import { kosSource } from "../dataSource/kos.js";
import { cpuPickerLabels } from "../shared/cpuLabels.js";
import { isKosScriptError } from "../shared/KosScriptError.js";
import type { KosData } from "../shared/kos-data.js";
import { KOS } from "../uplink.js";
import { parseScriptArgs } from "./args.js";
import { LogStream, withEntry } from "./LogStream.js";
import { ResultFields } from "./ResultFields.js";

interface KosScriptRunnerConfig {
  /**
   * Tagname of the CPU to run on. When set and present in the live
   * `kos.processors` list it pins the target; the in-widget CPU selector is
   * hidden. Left blank, the widget auto-targets the sole CPU or offers a
   * picker when several are present.
   */
  cpuName?: string;
  /** Script path pre-filled into the path field (free-text, e.g. `0:/boot.ks`). */
  scriptPath?: string;
}

/**
 * The outcome of the most recent dispatch. A kOS run rides the telemetry
 * stream like everything else, so the result only arrives after the full
 * round-trip: `running` holds for exactly that long (the widget never fakes
 * an instant result), then resolves to `ok` with the fields the script handed
 * back with `ADDONS:GONOGO:RETURN`, or `error` with the message. `scriptFault`
 * distinguishes an error kOS stopped the script on from a transport or
 * dispatch error, mirroring `KosDataSource`'s own `KosScriptError` split.
 */
type RunState =
  | { status: "idle" }
  | { status: "running"; cpu: string }
  | { status: "ok"; cpu: string; data: KosData }
  | { status: "error"; cpu: string; message: string; scriptFault: boolean };

/**
 * Resolve which CPU the widget will dispatch to, as its `coreId`. An explicit
 * in-widget pick wins; then a config-pinned `cpuName` (only if it is actually
 * present in the live list); then, when exactly one CPU exists, that sole CPU.
 * Returns null when the choice is still ambiguous (several CPUs, none picked)
 * or no CPU has appeared yet.
 */
export function resolveSelectedCpu(
  processors: readonly KosProcessorInfo[],
  cpuName: string | undefined,
  picked: number | null,
): number | null {
  if (picked !== null && processors.some((p) => p.coreId === picked)) return picked;
  const pinned = cpuName ? processors.find((p) => p.tag === cpuName) : undefined;
  if (pinned) return pinned.coreId;
  if (processors.length === 1) return processors[0].coreId;
  return null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function KosScriptRunnerComponent({
  config,
}: Readonly<ComponentProps<KosScriptRunnerConfig>>) {
  /*
   * Absent is a THIRD state, not an empty list. `useStream` yields nothing
   * until a push lands, while the mod publishes an explicit EMPTY list when
   * it knows there is no kOS, and only the second of those is evidence about
   * the vessel. `?? []` alone told the operator to go boot a processor on the
   * strength of a channel that had not spoken.
   */
  // The CPUs aboard change only with the craft's parts, so a held list holds.
  const processorsReading = useStream<KosProcessorInfo[]>("kos.processors");
  const reportedProcessors =
    processorsReading.state === "observed" || processorsReading.state === "held"
      ? processorsReading.value
      : undefined;
  const reported = reportedProcessors != null;
  const processors = reportedProcessors ?? [];
  const labels = cpuPickerLabels(processors);

  const [pickedCpu, setPickedCpu] = useState<number | null>(null);
  const selectedCpu = resolveSelectedCpu(processors, config?.cpuName, pickedCpu);
  const selectedIndex = processors.findIndex((p) => p.coreId === selectedCpu);
  const selectedLabel = selectedIndex < 0 ? null : labels[selectedIndex];
  const fixedTarget =
    selectedCpu !== null &&
    (processors.length === 1 || processors[selectedIndex]?.tag === config?.cpuName);

  const [scriptPath, setScriptPath] = useState(config?.scriptPath ?? "");
  const [argsText, setArgsText] = useState("");
  const [run, setRun] = useState<RunState>({ status: "idle" });
  const [logs, setLogs] = useState<KosLogEntry[]>([]);
  const [dropped, setDropped] = useState(0);

  // Guards against a stale dispatch (an earlier run that resolves after a
  // newer one was started) clobbering the latest result, and against a
  // setState after unmount.
  const runIdRef = useRef(0);
  // True from the press until the run settles. The button's own disabled state
  // follows a render, so two presses in one tick would both pass it.
  const runningRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The one-way signal delay, if the comms model is publishing one. Read via
  // `useLatestValue` (comms.delay is TrueNow command-centre bookkeeping, not a
  // reveal-gated stream): surfaced as a round-trip readout so the operator
  // understands why the result is a wait, not an instant reply.
  //
  // `CommsDelay`, not a hand-written `{ oneWaySeconds: number | null }`. The
  // hook hands back the WRAPPED payload, so `oneWaySeconds` is a `Value<"s">`,
  // not a number. The old local shape read correctly only because a wrapped
  // value coerces through `valueOf` and every arm below went through
  // arithmetic or a comparison; it typechecked `2 * oneWay` as arithmetic on
  // an object and was one prototype-losing hop from quietly reading NaN.
  // Stay in the algebra (`isPositive`, `times`) rather than unwrapping.
  const commsDelay = useLatestValue<CommsDelay>("comms.delay");
  const oneWay = commsDelay?.oneWaySeconds ?? null;

  const noCpu = processors.length === 0;
  const trimmedPath = scriptPath.trim();
  const canRun =
    !noCpu &&
    selectedCpu !== null &&
    trimmedPath !== "" &&
    run.status !== "running";

  const pathId = useId();
  const argsId = useId();
  const cpuId = useId();

  const dispatch = () => {
    if (!canRun || selectedCpu === null || selectedLabel === null || runningRef.current) return;
    runningRef.current = true;
    const cpu = selectedLabel;
    const args = parseScriptArgs(argsText);
    const id = ++runIdRef.current;
    setRun({ status: "running", cpu });
    setLogs([]);
    setDropped(0);
    const live = () => mountedRef.current && runIdRef.current === id;
    kosSource
      .executeScript(selectedCpu, trimmedPath, args, {
        onLog: (entry) => {
          if (live()) setLogs((held) => withEntry(held, entry));
        },
        onLogged: (counts) => {
          if (live()) setDropped(counts.dropped);
        },
      }, { untimed: true })
      .then(
      (data) => {
        runningRef.current = false;
        if (!mountedRef.current || runIdRef.current !== id) return;
        setRun({ status: "ok", cpu, data });
      },
      (err: unknown) => {
        runningRef.current = false;
        if (!mountedRef.current || runIdRef.current !== id) return;
        setRun({
          status: "error",
          cpu,
          message: errorMessage(err),
          scriptFault: isKosScriptError(err),
        });
      },
    );
  };

  return (
    <Panel
      panelTitle="kOS SCRIPT RUNNER"
      sections={[
        /* One section per field, so a landscape tile runs CPU, path and
           arguments side by side. The button row and the result span, because
           they belong to all three. */
        <Section key="cpu">
          <Field>
            <FieldLabel htmlFor={cpuId}>CPU</FieldLabel>
            {noCpu ? (
              <NoCpuNotice id={cpuId} role="status" aria-live="polite">
                {reported
                  ? "No kOS CPU available. Boot a kOS processor in flight."
                  : "Waiting on kos.processors: the CPU list has not been reported yet. Check the telemetry stream is connected."}
              </NoCpuNotice>
            ) : fixedTarget ? (
              <StaticCpu id={cpuId}>{selectedLabel}</StaticCpu>
            ) : (
              <Select
                id={cpuId}
                value={selectedCpu ?? ""}
                onChange={(e) => setPickedCpu(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="" disabled>
                  Select a CPU...
                </option>
                {processors.map((p, i) => (
                  <option key={p.coreId} value={p.coreId}>
                    {labels[i]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </Section>,
        <Section key="path">
          <Field>
            <FieldLabel htmlFor={pathId}>Script path</FieldLabel>
            <Input
              id={pathId}
              type="text"
              value={scriptPath}
              onChange={(e) => setScriptPath(e.target.value)}
              placeholder="e.g. 0:/deltav.ks"
            />
            <FieldHint>Path to the kerboscript on the CPU's volume.</FieldHint>
          </Field>
        </Section>,
        <Section key="args">
          <Field>
            <FieldLabel htmlFor={argsId}>Arguments</FieldLabel>
            <Input
              id={argsId}
              type="text"
              value={argsText}
              onChange={(e) => setArgsText(e.target.value)}
              placeholder="e.g. 100 true"
            />
            <FieldHint>
              Optional, space-separated. Numbers and true/false are passed
              typed, anything else as a string.
            </FieldHint>
          </Field>
        </Section>,
        <Section key="actions" full>
          <FormActions>
            <Button
              variant="primary"
              type="button"
              onClick={dispatch}
              disabled={!canRun}
            >
              {run.status === "running" ? "Running..." : "Run"}
            </Button>
          </FormActions>
        </Section>,
        <Section key="result" full>
          <ResultRegion role="status" aria-live="polite">
            {(run.status !== "idle" || oneWay !== null) && (
              <ResultHead>
                <ResultState>
                  {run.status === "running" && (
                    <>
                      <Spinner size={14} />
                      <Badge size="sm">Running</Badge>
                    </>
                  )}
                  {run.status === "ok" && (
                    <Badge size="sm" tone="go">
                      OK
                    </Badge>
                  )}
                  {run.status === "error" && (
                    <Badge size="sm" tone="nogo">
                      {run.scriptFault ? "Script error" : "Dispatch error"}
                    </Badge>
                  )}
                  {run.status !== "idle" && <Faint>on {run.cpu}</Faint>}
                </ResultState>
                {/*
                Three rungs, because a missing reading and a measured zero are
                different facts. No reading at all (no comms model publishing,
                or no measurable ControlPath) draws nothing, there is nothing to
                quote. A measured zero says the link is instant and says so, so
                the operator can tell "the round-trip is nil" from "we could not
                tell you". Anything above zero quotes the doubled figure.
              */}
                {oneWay !== null && (
                  <RoundTrip aria-label="Signal round-trip">
                    {oneWay.isPositive() ? (
                      <>
                        round-trip ~
                        <Unit
                          value={oneWay.times(2)}
                          scale="never"
                          decimals={1}
                        />
                      </>
                    ) : (
                      "round-trip instant"
                    )}
                  </RoundTrip>
                )}
              </ResultHead>
            )}
            <LogStream entries={logs} dropped={dropped} />
            {run.status === "idle" && <EmptyState>No run yet</EmptyState>}
            {run.status === "ok" && <ResultFields data={run.data} />}
            {run.status === "error" && <ErrorText>{run.message}</ErrorText>}
          </ResultRegion>
        </Section>,
      ]}
    />
  );
}

function KosScriptRunnerConfigComponent({
  config,
  onSave,
}: Readonly<ConfigComponentProps<KosScriptRunnerConfig>>) {
  const [cpuName, setCpuName] = useState(config?.cpuName ?? "");
  const [scriptPath, setScriptPath] = useState(config?.scriptPath ?? "");

  const candidate = useMemo<KosScriptRunnerConfig>(
    () => ({
      cpuName: cpuName.trim() ? cpuName.trim() : undefined,
      scriptPath: scriptPath.trim() ? scriptPath.trim() : undefined,
    }),
    [cpuName, scriptPath],
  );

  useModalSaveBar({
    onSave: () => onSave(candidate),
    value: candidate,
    saved: config ?? {},
  });

  return (
    <ConfigForm>
      <Field>
        <FieldLabel htmlFor="kos-runner-cpu">Pin to CPU</FieldLabel>
        <Input
          id="kos-runner-cpu"
          type="text"
          value={cpuName}
          onChange={(e) => setCpuName(e.target.value)}
          placeholder="e.g. lander"
        />
        <FieldHint>
          Tagname of the kOS CPU to run on. Leave blank to auto-target when
          there is one CPU, or pick from the list when there are several.
        </FieldHint>
      </Field>

      <Field>
        <FieldLabel htmlFor="kos-runner-path">Default script path</FieldLabel>
        <Input
          id="kos-runner-path"
          type="text"
          value={scriptPath}
          onChange={(e) => setScriptPath(e.target.value)}
          placeholder="e.g. 0:/deltav.ks"
        />
        <FieldHint>
          Pre-fills the path field. The operator can still edit it.
        </FieldHint>
      </Field>

      <Field>
        <FieldLabel as="span">Returning a result</FieldLabel>
        <FieldHint>
          A script hands its result back with{" "}
          <Code>ADDONS:GONOGO:RETURN(value)</Code>. A LEXICON shows one row per
          key; any other value shows as one row named value. Numbers, booleans
          and strings show as they are. LIST, nested LEXICON, VECTOR, DIRECTION,
          TIMESPAN, TIMESTAMP, GEOPOSITION, PART and VESSEL keep their
          structure, and anything else shows as the text kOS prints for it.
        </FieldHint>
        <FieldHint>
          <Code>ADDONS:GONOGO:LOG(value)</Code> hands a value back while the
          script runs, without ending it. The widget shows the latest value and
          the last 10 as lines. Past 10 a second, values are dropped and counted.
        </FieldHint>
      </Field>
    </ConfigForm>
  );
}

registerComponent<KosScriptRunnerConfig>({
  id: "kos-script-runner",
  name: "Script Runner",
  description: "Run a kerboscript on a kOS CPU and see the result.",
  tags: ["kos", "control"],
  defaultSize: { w: 10, h: 9 },
  minSize: { w: 6, h: 7 },
  openConfigOnAdd: false,
  component: KosScriptRunnerComponent,
  configComponent: KosScriptRunnerConfigComponent,
  // The CPU discovery channel this widget picks its target from. Same
  // under-declaration the terminal beside it carried: the app carries
  // `kos.processors` by default so nothing broke, while the declaration a
  // stream-status badge and a render harness both derive from said the widget
  // needed no data at all, and it rendered its no-CPU notice forever.
  dataRequirements: ["kos.processors"],
  defaultConfig: {},
  owner: KOS,
});

export { KosScriptRunnerComponent };

const Code = styled.code`
  font-family: var(--font-family-mono, monospace);
  color: var(--color-text-primary);
`;

const NoCpuNotice = styled.div`
  font-size: var(--font-size-compact);
  color: var(--color-text-muted);
`;

const StaticCpu = styled.div`
  font-family: monospace;
  font-size: var(--font-size-value);
  color: var(--color-text-primary);
`;

const RoundTrip = styled.span`
  font-size: var(--font-size-compact);
  color: var(--color-text-muted);
`;

const ResultRegion = styled.div`
  display: flex;
  flex-direction: column;
  gap: var(--gap-related);
  min-height: 0;
  padding: var(--gap-related);
  background: var(--color-surface-sunken);
  border: 1px solid var(--color-border-subtle);
`;

const ResultHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--gap-related);
  min-height: var(--control-height, 24px);
`;

const ResultState = styled.div`
  display: flex;
  align-items: center;
  gap: var(--gap-related);
`;

const Faint = styled.span`
  font-size: var(--font-size-compact);
  color: var(--color-text-muted);
`;

const ErrorText = styled.div`
  font-family: monospace;
  font-size: var(--font-size-compact);
  color: var(--color-nogo-text);
  word-break: break-word;
`;
