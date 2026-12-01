import type { useStream } from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  Card,
  EmptyState,
  MissionDate,
  Section,
  Tag,
  Text,
} from "@ksp-gonogo/ui-kit";
import { type ReactNode, useEffect, useState } from "react";
import { styled } from "styled-components";
import type {
  KosCpuScripts,
  KosScriptEnd,
  KosScriptWait,
} from "../__generated__/contract.js";
// Side-effect import: registers `kos.scripts`' units, so `at` arrives as game time.
import "../topics.js";

/** What `useStream` hands over for `kos.scripts`. */
export type ScriptsReading = ReturnType<typeof useStream<KosCpuScripts[]>>;

/** The `kos.scripts` rows as far as they have arrived, held ones included. */
export function scriptRows(
  reading: ScriptsReading,
): readonly KosCpuScripts[] | undefined {
  return reading.state === "observed" || reading.state === "held"
    ? reading.value
    : undefined;
}

function errorKey(coreId: number, end: KosScriptEnd): string {
  return `${coreId}:${end.at.magnitude}:${end.script}:${end.message}`;
}

/**
 * The CPUs, other than the one whose terminal is open, with a script that ended
 * on an error the operator has not yet had in front of them in the terminal
 * menu. Every error counts as seen while the menu shows.
 */
export function useUnseenScriptErrors(
  rows: readonly KosCpuScripts[] | undefined,
  openCoreId: number | null,
  menuShown: boolean,
): number[] {
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const errors = (rows ?? []).flatMap((row) =>
    row.recent
      .filter((end) => end.how === "error")
      .map((end) => ({ coreId: row.coreId, key: errorKey(row.coreId, end) })),
  );
  const unseen = errors.filter((e) => !seen.has(e.key));

  useEffect(() => {
    if (!menuShown || unseen.length === 0) return;
    setSeen((before) => new Set([...before, ...unseen.map((e) => e.key)]));
  });

  if (menuShown) return [];
  return [
    ...new Set(
      unseen.filter((e) => e.coreId !== openCoreId).map((e) => e.coreId),
    ),
  ];
}

/** A file as kOS names it, without the volume: `0:/lib/stage.ks` reads `lib/stage.ks`. */
function fileName(path: string): string {
  return path.replace(/^[^/]*:\//, "");
}

function waitText(wait: KosScriptWait): string {
  if (wait.kind === "time") return "time";
  if (wait.kind === "maneuverNode") return "maneuver node";
  if (wait.kind === "target") return "target";
  if (wait.kind !== "actionGroups" || !wait.actionGroups) return "a condition";
  const noun =
    wait.actionGroups.length === 1 ? "action group" : "action groups";
  return `${noun} ${wait.actionGroups.join(", ")}`;
}

const STATE_BADGES = {
  running: { tone: "neutral", label: "Running" },
  waiting: { tone: "neutral", label: "Waiting" },
  ended: { tone: "neutral", label: "Ended" },
  error: { tone: "nogo", label: "Error" },
  unknown: { tone: "neutral", label: "Not known" },
} as const;

interface ScriptEntry {
  key: string;
  coreId: number;
  state: keyof typeof STATE_BADGES;
  /** Absent for a CPU whose state is not known, which names no script. */
  script?: string | null;
  facts: Array<[label: string, value: ReactNode]>;
  message?: string | null;
  endedAt?: KosScriptEnd["at"];
}

/** What runs now, then the CPUs whose state is not known, then what ended, newest first. */
function scriptEntries(rows: readonly KosCpuScripts[]): ScriptEntry[] {
  const running: ScriptEntry[] = rows
    .filter((r) => r.activity === "running" || r.activity === "waiting")
    .map((r) => {
      const facts: ScriptEntry["facts"] = [];
      if (r.inScript) facts.push(["In", fileName(r.inScript)]);
      if (r.waitingFor) facts.push(["Waiting for", waitText(r.waitingFor)]);
      return {
        key: `now:${r.coreId}`,
        coreId: r.coreId,
        state: r.activity === "waiting" ? "waiting" : "running",
        script: r.script ?? null,
        facts,
      };
    });
  const unknown: ScriptEntry[] = rows
    .filter((r) => r.activity == null)
    .map((r) => ({
      key: `unknown:${r.coreId}`,
      coreId: r.coreId,
      state: "unknown",
      facts: [],
    }));
  const ended: ScriptEntry[] = rows
    .flatMap((r) => r.recent.map((end) => ({ coreId: r.coreId, end })))
    .sort((a, b) => b.end.at.magnitude - a.end.at.magnitude)
    .map(({ coreId, end }) => {
      const facts: ScriptEntry["facts"] = [];
      if (end.errorFile && end.errorFile !== end.script) {
        facts.push(["In", fileName(end.errorFile)]);
      }
      if (end.line != null) facts.push(["Line", String(end.line)]);
      if (end.how === "poweredOff") facts.push(["Power", "Off"]);
      return {
        // One look ends one script at most, so `how` tells apart two ends of a file at one time.
        key: `ended:${end.how}:${errorKey(coreId, end)}`,
        coreId,
        state: end.how === "error" ? "error" : "ended",
        script: end.script ?? null,
        facts,
        message: end.message,
        endedAt: end.at,
      };
    });
  return [...running, ...unknown, ...ended];
}

interface ScriptListProps {
  reading: ScriptsReading;
  /** The name the terminal menu gives a CPU. */
  cpuName: (coreId: number) => string;
}

/** The Scripts section of the terminal menu: each script running on a CPU and how the recent ones ended. */
export function ScriptList({ reading, cpuName }: Readonly<ScriptListProps>) {
  const rows = scriptRows(reading);
  const entries = rows ? scriptEntries(rows) : [];
  return (
    <Section full title="Scripts">
      {!rows && <EmptyState layout="inline">Waiting for kOS</EmptyState>}
      {rows && entries.length === 0 && (
        <EmptyState layout="inline">No scripts yet</EmptyState>
      )}
      {entries.map((entry) => {
        const badge = STATE_BADGES[entry.state];
        return (
          <Card
            key={entry.key}
            title={
              <TitleLine>
                {cpuName(entry.coreId)}
                {entry.script && <Tag label={fileName(entry.script)} name />}
              </TitleLine>
            }
            titleRight={
              <Badge
                size="sm"
                tone={badge.tone}
                held={reading.state === "held" ? reading.grade : undefined}
              >
                {badge.label}
              </Badge>
            }
          >
            {(entry.facts.length > 0 ||
              entry.script === null ||
              entry.endedAt) && (
              <Facts>
                {entry.script === null && (
                  <Fact label="File" value="Not known" />
                )}
                {entry.facts.map(([label, value]) => (
                  <Fact key={label} label={label} value={value} />
                ))}
                {entry.message && <Message>{entry.message}</Message>}
                {entry.endedAt && (
                  <Fact
                    label="At"
                    value={<MissionDate value={entry.endedAt} />}
                  />
                )}
              </Facts>
            )}
          </Card>
        );
      })}
    </Section>
  );
}

function Fact({ label, value }: Readonly<{ label: string; value: ReactNode }>) {
  return (
    <FactLine>
      <Text level="faint" size="sm">
        {label}
      </Text>
      <Text size="sm">{value}</Text>
    </FactLine>
  );
}

const TitleLine = styled.span`
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gap-related);
`;

const Facts = styled.div`
  display: flex;
  flex-direction: column;
  gap: var(--gap-caption);
`;

const FactLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--gap-related);
`;

/* kOS's messages run over several lines, the failing line and a caret under it among them. */
const Message = styled.span`
  font-size: var(--font-size-compact);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;
