import type { TelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { Button, Inline, Stack, Text } from "@ksp-gonogo/ui-kit";
import { useState } from "react";
import { type LoadoutCpu, setLoadoutFile } from "../dataSource/kosLoadout.js";
import { messageFor } from "../ScriptEditor/messages.js";

/** The question the dialog asks, as its title, naming the Archive file and the CPU by its name tag. */
export const copyQuestion = (file: string, cpu: string) => `Copy ${file} to ${cpu} at launch?`;

export const COPY_AT_LAUNCH = "Copy at launch";
export const NOT_NOW = "Not now";
const COPYING = "Copying";

/**
 * The answers to {@link copyQuestion}: whether to add an Archive file to a
 * CPU's launch files, for a kOS script step that runs a file the CPU does not
 * carry. The dialog it sits in carries the question as its title. Confirming
 * sends `kos.loadout.file`, as the kOS CPUs section's Add file does, and a
 * refusal is shown in the dialog with the Script Editor's words for it.
 * `onDone` is called with true once the file is added and with false when the
 * operator declines, which leaves the CPU as it was.
 */
export function CopyAtLaunch({
  client,
  cpu,
  file,
  onDone,
}: {
  client: TelemetryClient;
  cpu: LoadoutCpu;
  file: string;
  onDone: (copied: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = async () => {
    setBusy(true);
    setError(null);
    try {
      await setLoadoutFile(client, cpu.partId, file, true);
    } catch (e) {
      setError(messageFor(e));
      setBusy(false);
      return;
    }
    onDone(true);
  };
  return (
    <Stack gap="related">
      {error ? (
        <Text size="sm" tone="caution" role="alert">
          {error}
        </Text>
      ) : null}
      <Inline gap="related">
        <Button variant="ghost" disabled={busy} disabledReason={COPYING} onClick={() => onDone(false)}>
          {NOT_NOW}
        </Button>
        <Button variant="primary" disabled={busy} disabledReason={COPYING} onClick={() => void copy()}>
          {COPY_AT_LAUNCH}
        </Button>
      </Inline>
    </Stack>
  );
}
