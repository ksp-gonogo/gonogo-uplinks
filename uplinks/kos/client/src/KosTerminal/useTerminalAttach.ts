import {
  type CommandFound,
  classifyCommandRejection,
  describeErrorCode,
} from "@ksp-gonogo/sitrep-sdk";
import { commandRefusalSentence } from "@ksp-gonogo/ui-kit";
import { useCallback, useEffect, useRef, useState } from "react";
import { KosErrorCodes } from "../__generated__/error-codes.js";

/** First wait between attempts; each retry doubles it up to the cap. */
const RETRY_FIRST_MS = 500;
const RETRY_CAP_MS = 5000;

/**
 * What the terminal tells the operator when it cannot reach the CPU's
 * terminal: `waiting` while an attempt is being retried, `refused` when the
 * game refused for a reason that will not clear by itself, `keystroke` when a
 * typed line was refused. `text` is a sentence in the operator's words.
 */
export interface TerminalNotice {
  kind: "waiting" | "refused" | "keystroke";
  text: string;
  /** True for a line that got no reply in time, which may yet arrive. */
  unconfirmed?: boolean;
}

interface Options {
  readOnly: boolean;
  /** Attach again when the stream this terminal rides returns after being held. */
  streamHeld: boolean;
  /** Whether any line sent from this terminal is still without a reply after its time. */
  awaitingLateReply: boolean;
  /**
   * The lines and script runs sent to this CPU that were called unconfirmed
   * and answered after all.
   */
  lateReplies: readonly CommandFound[];
  /** Imposes the terminal's fixed size on the CPU screen, which repaints it for every viewer. */
  sendResize: () => Promise<unknown>;
}

interface Refusal {
  text: string;
  /** Whether asking again can succeed without anything else changing. */
  transient: boolean;
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function readRefusal(error: unknown): Refusal {
  const rejection = classifyCommandRejection(error);
  if (rejection.kind === "refused") {
    const declared =
      rejection.reason === undefined
        ? undefined
        : describeErrorCode(rejection.reason)?.sentence;
    const text = sentence(declared ?? rejection.detail ?? rejection.message);
    const transient =
      rejection.errorCode === "wrongState" ||
      rejection.errorCode === "notFound" ||
      rejection.errorCode === "noConnection" ||
      rejection.reason === KosErrorCodes.CpuBusy;
    return { text, transient };
  }
  return { text: sentence(rejection.message), transient: true };
}

/** What a late refusal says: the words the same refusal gets on time. */
function lateRefusalText(found: CommandFound & { outcome: "refused" }): string {
  if (found.command !== "kos.keystroke") return commandRefusalSentence(found);
  const declared =
    found.reason === undefined
      ? undefined
      : describeErrorCode(found.reason)?.sentence;
  return sentence(
    declared ??
      found.detail ??
      `command ${JSON.stringify(found.command)} refused: ${found.reason ?? found.errorCode}`,
  );
}

/**
 * Attaches the terminal to its CPU for as long as the widget is mounted: sends
 * the terminal's fixed size, which also repaints the screen, retries a refusal
 * that passes (the flight scene still loading, the CPU not there yet, the CPU
 * busy, no link to the craft yet, no answer), stops at any other refusal that
 * will not clear by itself and says so, and attaches again when the stream
 * returns. Any number of screens attach to the same CPU at once.
 * Used by the kOS terminal widget.
 *
 * `onKeystrokeRefused` takes the error a keystroke's send rejected with and
 * `onKeystrokeAccepted` clears the notice it left. A notice for a line with no
 * reply also goes once the reply arrives, and `dismiss` clears any notice. A
 * late reply that is a refusal, in `lateReplies`, is said like one on time.
 */
export function useTerminalAttach({
  readOnly,
  streamHeld,
  awaitingLateReply,
  lateReplies,
  sendResize,
}: Readonly<Options>) {
  const [attempt, setAttempt] = useState(0);
  const [attach, setAttach] = useState<TerminalNotice | null>(null);
  const [keystroke, setKeystroke] = useState<TerminalNotice | null>(null);
  const [wasStreamHeld, setWasStreamHeld] = useState(streamHeld);

  if (wasStreamHeld !== streamHeld) {
    setWasStreamHeld(streamHeld);
    if (wasStreamHeld) setAttempt((n) => n + 1);
  }

  // `attempt` is the effect's restart switch, so it is read nowhere inside.
  // biome-ignore lint/correctness/useExhaustiveDependencies: restart switch
  useEffect(() => {
    if (readOnly) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const send = (wait: number) => {
      sendResize().then(
        () => {
          if (!cancelled) setAttach(null);
        },
        (error: unknown) => {
          if (cancelled) return;
          const refusal = readRefusal(error);
          if (!refusal.transient) {
            setAttach({ kind: "refused", text: refusal.text });
            return;
          }
          setAttach({ kind: "waiting", text: refusal.text });
          timer = setTimeout(
            () => send(Math.min(wait * 2, RETRY_CAP_MS)),
            wait,
          );
        },
      );
    };
    send(RETRY_FIRST_MS);

    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
      setAttach(null);
    };
  }, [readOnly, sendResize, attempt]);

  const onKeystrokeRefused = useCallback((error: unknown) => {
    setKeystroke({
      kind: "keystroke",
      text: readRefusal(error).text,
      unconfirmed: classifyCommandRejection(error).kind === "lost",
    });
  }, []);

  const onKeystrokeAccepted = useCallback(() => setKeystroke(null), []);

  /* The client keeps answered commands until dismissed, so those already there at mount were said before. */
  const saidRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const said = saidRef.current;
    saidRef.current = new Set(lateReplies.map((f) => f.id));
    if (said === null) return;
    for (const found of lateReplies) {
      if (said.has(found.id) || found.outcome !== "refused") continue;
      setKeystroke({ kind: "keystroke", text: lateRefusalText(found) });
    }
  }, [lateReplies]);

  const dismiss = useCallback(() => {
    setAttach(null);
    setKeystroke(null);
  }, []);

  const answered = keystroke?.unconfirmed === true && !awaitingLateReply;

  return {
    notice: attach ?? (answered ? null : keystroke),
    dismiss,
    onKeystrokeRefused,
    onKeystrokeAccepted,
  };
}
