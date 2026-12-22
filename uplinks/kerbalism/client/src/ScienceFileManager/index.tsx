import type {
  ExperimentEntry,
  Reading,
  SlotProps,
  TopicReading,
  Value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  readingOf,
  registerAugment,
  useCommand,
  useTelemetry,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  type BoundControlCommand,
  Button,
  Cluster,
  CommandedPaddle,
  ControlLine,
  ControlLineGroup,
  Section,
  Text,
  Unit,
  useCommandControl,
} from "@ksp-gonogo/ui-kit";
import {
  type KerbalismScienceExperimentExt,
  readKerbalismScienceExperimentExt,
} from "../science.js";
import { KERBALISM } from "../uplink.js";
import { useTransferRailEntry } from "./useTransferRailEntry.js";

/** The file and/or sample entry a subject holds, joined out of the raw
 *  `science.experiments` array. Either may be absent; a subject that has
 *  been fully transmitted keeps only its sample (and vice versa). */
interface DriveEntries {
  file?: KerbalismScienceExperimentExt;
  sample?: KerbalismScienceExperimentExt;
}

/**
 * The value of a fact: something that stays true until an event changes it, and no
 * event can reach us down a link that is not delivering. `whenConfirmedNothing` is
 * what an `absent` tombstone means here, which is a different answer from `pending`
 * and must not collapse into it.
 */
function stillTrue<T, A>(
  reading: TopicReading<T>,
  whenConfirmedNothing: A,
): T | A | undefined {
  if (reading.state === "observed") return reading.value;
  if (reading.state === "held") return reading.value;
  if (reading.state === "absent") return whenConfirmedNothing;
  return undefined;
}

/**
 * Joins Kerbalism's drive rows against one Aboard subject. Aboard groups by
 * subject; the drive itself is per FILE/SAMPLE, so a subject with both still
 * shows as two `science.experiments` entries sharing the same `subjectId`,
 * distinguished by `kind`.
 */
function findDriveEntries(
  experiments: ExperimentEntry[] | undefined,
  subjectId: string,
): DriveEntries {
  const out: DriveEntries = {};
  if (!experiments) return out;
  for (const entry of experiments) {
    if (entry.subjectId !== subjectId) continue;
    const ext = readKerbalismScienceExperimentExt(entry);
    if (!ext) continue;
    if (ext.kind === "file") out.file = ext;
    else if (ext.kind === "sample") out.sample = ext;
  }
  return out;
}

/** The title of the part whose drive holds the subject's file or sample, for the drive line. */
function drivePartName(
  experiments: ExperimentEntry[] | undefined,
  subjectId: string,
  kind: string | null | undefined,
): string | undefined {
  return (
    experiments?.find(
      (e) =>
        e.subjectId === subjectId &&
        readKerbalismScienceExperimentExt(e)?.kind === kind &&
        e.partName,
    )?.partName ?? undefined
  );
}

/**
 * A drive figure on the arm of the reading it was read from, so `Unit` marks
 * one that is held and says when it was read.
 */
type Dated = <U extends string>(
  figure: Value<U> | null | undefined,
) => Reading<Value<U>> | null;

/** Per-drive capacity/slots readout: the stock model has no concept of
 *  either, so this is enrichment Kerbalism alone can show. Reads off
 *  whichever entry carries the fields (file and sample on the same subject
 *  normally share one drive, so either suffices). */
function DriveCapacity({
  ext,
  dated,
  partName,
}: {
  ext: KerbalismScienceExperimentExt;
  dated: Dated;
  partName: string | undefined;
}) {
  /* `!= null`, not `!== undefined`: the mod writes an unread figure as JSON
     null and the key stays on the wire, so the strict-undefined form let a null
     through and rendered "Drive  / " with two empty readouts. */
  const hasStorage = ext.storageCapacityMB != null && ext.storageUsedMB != null;
  const hasSlots = ext.sampleSlotsTotal != null && ext.sampleSlotsUsed != null;
  if (!hasStorage && !hasSlots) return null;
  return (
    <Text size="xs" level="muted">
      {partName ? `Stored in ${partName}` : "Stored on drive"}
      {hasStorage && (
        <>
          {" · files "}
          <Unit value={dated(ext.storageUsedMB)} /> used of{" "}
          <Unit value={dated(ext.storageCapacityMB)} />
        </>
      )}
      {hasSlots && (
        <>
          {" · sample slots "}
          <Unit value={dated(ext.sampleSlotsUsed)} /> used of{" "}
          <Unit value={dated(ext.sampleSlotsTotal)} />
        </>
      )}
    </Text>
  );
}

const UNREAD_FLAG_TITLE =
  "Kerbalism did not report this flag, so its current state is unknown";

/** What both flag commands take: the subject, and the value to set the flag to. */
interface FlagArgs {
  subjectId: string;
  flag: boolean;
}

/**
 * One of a drive entry's flags as a named switch, each side sending its own
 * value. Both flags come off reflection that returns null on failure
 * (`Drive.GetFileSend`, `Sample.analyze`), so a null is "we could not read it",
 * never "it is off": the switch then lights neither side, sends nothing and
 * says "Unknown" beside itself.
 */
function FlagSwitch({
  label,
  name,
  flag,
  on,
  off,
}: {
  label: string;
  /** What the switch is called in the sentences it speaks ("Send file sent, not yet received"). */
  name: string;
  flag: boolean | null | undefined;
  on: BoundControlCommand<FlagArgs>;
  off: BoundControlCommand<FlagArgs>;
}) {
  const control = useCommandControl({
    command: on,
    toggle: {
      state: flag,
      name,
      word: (shown) => (shown == null ? "" : shown ? "ON" : "OFF"),
      words: ["ON", "OFF"],
      unavailable: flag == null ? UNREAD_FLAG_TITLE : null,
      // The paddle's sides send `on` and `off` themselves; this only says an unread flag has nothing to send.
      args: (base) => {
        if (base == null) return undefined;
        const command = base ? off : on;
        return typeof command.args === "function"
          ? command.args()
          : command.args;
      },
    },
  });
  return (
    <ControlLine label={label}>
      <Cluster wrap justify="start">
        <CommandedPaddle
          control={control}
          on={on}
          off={off}
          aria-label={label}
        />
        {flag == null && (
          <Text size="xs" level="muted">
            Unknown
          </Text>
        )}
      </Cluster>
    </ControlLine>
  );
}

/**
 * The `science-data.aboard-row` augment: Kerbalism's File Manager, one
 * instance per Aboard subject. Joins its own `science.experiments` read
 * against the row's `subjectId` (the base widget hands over identity only,
 * never the drive data itself, matching `crew-status.row-badges`'s pattern),
 * and renders the applicable verbs per kind: a file gets the "Queued to send"
 * switch (`sendFlagged`) and Delete (irreversible); a sample gets the "Flagged
 * for analysis" switch (the `analyze` flag), Dump (irreversible), and Move to
 * lab (one-shot, disabled when no lab part is aboard to relocate onto).
 *
 * Renders nothing when the subject backs neither a file nor a sample (a
 * stock-only subject, or one Kerbalism has already fully consumed).
 */
function ScienceDataAboardRowAugment({
  subjectId,
}: SlotProps<"science-data.aboard-row">) {
  // A drive's file list is a fact: it changes when an experiment runs or a file is
  // moved, and a quiet link cannot have moved one. Before this the raw `Reading`
  // reached `findDriveEntries` and threw "experiments is not iterable", which `tsc`
  // could not see because that helper takes `unknown`.
  const experimentsReading = useTelemetry("science.experiments");
  const experiments = stillTrue(experimentsReading, undefined);
  /* The list is a fact, but a size, a rate and whether a file is transmitting
     are the drive as it was last read, so each is drawn dated and a held one
     is marked. */
  const held = experimentsReading.state === "held";
  const dated: Dated = (figure) =>
    figure == null ? null : readingOf(experimentsReading, () => figure);
  const labs = stillTrue(useTelemetry("science.lab"), undefined);

  // Every command is dispatched from this row regardless of which verbs it
  // ends up rendering, so all five hooks (and their panel-delay handles)
  // stay unconditional: an early `return null` below must come AFTER them.
  const sendCmd = useCommand("kerbalism.file.send");
  const deleteCmd = useCommand("kerbalism.file.delete");
  const analyzeCmd = useCommand("kerbalism.sample.analyze");
  const dumpCmd = useCommand("kerbalism.sample.dump");
  const moveCmd = useCommand("kerbalism.sample.moveToLab");

  const { file, sample } = findDriveEntries(experiments, subjectId);
  useTransferRailEntry(
    experimentsReading,
    file,
    subjectId,
    experiments?.find((e) => e.subjectId === subjectId)?.title || subjectId,
  );
  if (!file && !sample) return null;

  // At least one lab part is aboard: the best client-side proxy for "a
  // lab-capable destination exists" (the wire carries no per-drive
  // adjacency; the live handler resolves the actual destination and fails
  // soft if none has room). With no lab aboard at all there is nothing to
  // relocate onto, so the control is disabled rather than dispatched to
  // fail every time.
  const hasLab = (labs?.length ?? 0) > 0;
  const driveExt = file ?? sample;

  return (
    <Section
      style={{ paddingLeft: "var(--indent-row)" }}
      aria-label="Kerbalism file manager"
    >
      {/* One group for both, so the two switches start at the same left edge. */}
      <ControlLineGroup>
        {file && (
          <>
            <Cluster wrap justify="start">
              {file.dataSizeMB != null && (
                <Text size="xs">
                  File <Unit value={dated(file.dataSizeMB)} />
                </Text>
              )}
              {file.dataSizeMB != null && file.sciencePerMB != null && (
                <Text size="xs" level="muted">
                  Worth{" "}
                  <Unit
                    value={dated(
                      value(
                        "science",
                        file.dataSizeMB.magnitude * file.sciencePerMB.magnitude,
                      ),
                    )}
                  />
                </Text>
              )}
              {file.transmitRateMBps?.isPositive() && (
                <Text size="xs" level="muted">
                  Sending at <Unit value={dated(file.transmitRateMBps)} />
                </Text>
              )}
              {file.transmitting === true && (
                <Badge
                  tone={held ? "info" : "go"}
                  size="sm"
                  role="status"
                  aria-live="polite"
                >
                  {held ? "Transmitting · held" : "Transmitting"}
                </Badge>
              )}
              {/* Derived from `transmitRate`, so it is null whenever that read
                failed. Drawing nothing there claimed "not transmitting". */}
              {file.transmitting == null && (
                <Badge tone="warn" size="sm">
                  Transmit unknown
                </Badge>
              )}
            </Cluster>
            <FlagSwitch
              label="Queued to send"
              name="Send file"
              flag={file.sendFlagged}
              on={sendCmd.with({ subjectId, flag: true }, { label: "Send" })}
              off={sendCmd.with(
                { subjectId, flag: false },
                { label: "Cancel send" },
              )}
            />
            <Cluster wrap justify="start">
              <Button
                command={deleteCmd.with(
                  { subjectId },
                  { label: "Delete file" },
                )}
                variant="ghost"
                size="sm"
                confirmLabel="Confirm"
                confirmTone="nogo"
                aria-label="Delete file"
                confirmAriaLabel="Confirm delete file"
              >
                Delete
              </Button>
            </Cluster>
          </>
        )}
        {sample && (
          <>
            <Cluster wrap justify="start">
              {sample.sampleMass != null && (
                <Text size="xs">
                  Sample <Unit value={dated(sample.sampleMass)} />
                </Text>
              )}
              {sample.dataSizeMB != null && sample.sciencePerMB != null && (
                <Text size="xs" level="muted">
                  Worth{" "}
                  <Unit
                    value={dated(
                      value(
                        "science",
                        sample.dataSizeMB.magnitude *
                          sample.sciencePerMB.magnitude,
                      ),
                    )}
                  />
                </Text>
              )}
            </Cluster>
            <FlagSwitch
              label="Flagged for analysis"
              name="Analyze sample"
              flag={sample.analyze}
              on={analyzeCmd.with(
                { subjectId, flag: true },
                { label: "Analyze" },
              )}
              off={analyzeCmd.with(
                { subjectId, flag: false },
                { label: "Cancel analyze" },
              )}
            />
            <Cluster wrap justify="start">
              <Button
                command={moveCmd.with({ subjectId }, { label: "Move to lab" })}
                variant="ghost"
                size="sm"
                unavailable={hasLab ? null : "No lab part aboard this vessel"}
                aria-label="Move sample to lab"
              >
                Move to lab
              </Button>
              <Button
                command={dumpCmd.with({ subjectId }, { label: "Dump sample" })}
                variant="ghost"
                size="sm"
                confirmLabel="Confirm"
                confirmTone="nogo"
                aria-label="Dump sample"
                confirmAriaLabel="Confirm dump sample"
              >
                Dump
              </Button>
            </Cluster>
          </>
        )}
      </ControlLineGroup>
      {driveExt && (
        <DriveCapacity
          ext={driveExt}
          dated={dated}
          partName={drivePartName(experiments, subjectId, driveExt.kind)}
        />
      )}
    </Section>
  );
}

registerAugment({
  id: "science-data-aboard-row-file-manager",
  augments: "science-data.aboard-row",
  component: ScienceDataAboardRowAugment,
  requires: "kerbalism",
  owner: KERBALISM,
});

export { findDriveEntries, ScienceDataAboardRowAugment };
