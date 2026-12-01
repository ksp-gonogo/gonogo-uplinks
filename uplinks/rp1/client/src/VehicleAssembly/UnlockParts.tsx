import {
  magnitudeOf,
  useCommand,
  useTelemetry,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  Button,
  Cluster,
  DataLine,
  NULL_DISPLAY,
  Stack,
  Text,
  Unit,
  useCommandControl,
} from "@ksp-gonogo/ui-kit";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Value } from "@ksp-gonogo/sitrep-sdk";
import type {
  Rp1BuildableCraftEntry,
  Rp1PartUnlockQuote,
} from "../__generated__/contract.js";
import { current } from "../shared/current.js";
import { asFunds } from "./funds.js";

/**
 * Buy the researched parts of a saved craft. Must match
 * `Rp1BuildStartCommands.UnlockCommand`.
 */
export const RP1_PARTS_UNLOCK_COMMAND = "rp1.parts.unlock";

/**
 * Ask what unlocking a craft's researched parts would cost, without unlocking.
 * Must match `Rp1BuildStartCommands.UnlockQuoteCommand`.
 */
export const RP1_PARTS_UNLOCK_QUOTE_COMMAND = "rp1.parts.unlock.quote";

/**
 * The shortest time between two quotes asked because a reading moved. Funds can
 * move on every sample, and each quote loads the craft's parts in the game.
 */
const QUOTE_SPACING_MS = 1000;

/** A quote with its figures carrying their units, ready to draw. */
interface UnlockFigures {
  readonly affordable: boolean;
  readonly balance: Value<"funds"> | null;
  readonly credit: Value<"funds"> | null;
  readonly fundsToPay: Value<"funds"> | null;
  readonly partCount: Value<"count">;
  readonly price: Value<"funds"> | null;
}

/** What the last quote said: its figures, or that RP-1 gave none. */
type Answer = UnlockFigures | "unquoted";

/** A balance to the whole fund, so a fraction moving asks for no new quote. */
function wholeFunds(
  amount: Value<"funds"> | number | null | undefined,
): number | null {
  const funds = magnitudeOf(asFunds(amount));
  return funds === null ? null : Math.round(funds);
}

function unlockFigures(
  quote: Readonly<Rp1PartUnlockQuote> | null | undefined,
): UnlockFigures | null {
  if (quote == null) {
    return null;
  }
  return {
    affordable: quote.affordable === true,
    balance: asFunds(quote.balance),
    credit: asFunds(quote.creditApplied),
    fundsToPay: asFunds(quote.fundsToPay),
    partCount:
      typeof quote.partCount === "number"
        ? value("count", quote.partCount)
        : quote.partCount,
    price: asFunds(quote.price),
  };
}

/**
 * Everything about a quote that decides what a press spends and whether it can,
 * as text, so two quotes can be told apart.
 */
function spendKey(answer: Answer | null): string {
  if (answer === null || answer === "unquoted") {
    return String(answer);
  }
  return JSON.stringify([
    answer.affordable,
    magnitudeOf(answer.partCount),
    magnitudeOf(answer.price),
    magnitudeOf(answer.credit),
    magnitudeOf(answer.fundsToPay),
  ]);
}

/**
 * What unlocking this craft's researched parts costs, and the control that does
 * it, drawn beside the craft's Build buttons. Useful for showing the operator
 * the price before credit, the unlock credit it uses and the funds still to pay
 * before anything is spent, which is what RP-1 asks at its own integrate
 * prompt. Used by the cards of the Vehicle Assembly start a build section.
 *
 * <para>RP-1 charges an unlock in full when it is made, unlock credit first and
 * funds for what the credit does not cover, so "cannot afford" is true here: a
 * funds remainder the career cannot meet is refused, not slowed. The readout is
 * in the card body and not in an aside, which collapses at narrow widths and
 * would take the figures with it. The quote is asked when the card is drawn,
 * again when the funds, the unlock credit or the craft's parts change, and once
 * more at the confirm press. A press whose fresh quote differs from the one the
 * confirm was opened on spends nothing and shows the new figures.</para>
 */
export function UnlockParts({
  children,
  craft,
  file,
  name,
  parts,
}: Readonly<{
  /** The Build controls, drawn in the same row as the unlock control. */
  children: ReactNode;
  craft: Rp1BuildableCraftEntry;
  file: string;
  name: string;
  /** The distinct parts that are researched and not bought. */
  parts: readonly string[];
}>) {
  const unlock = useCommand(RP1_PARTS_UNLOCK_COMMAND);
  const quote = useCommand(RP1_PARTS_UNLOCK_QUOTE_COMMAND, {
    rail: false,
    vantage: "meta",
  });
  const send = useRef(quote.dangerouslySendWithoutInput);
  send.current = quote.dangerouslySendWithoutInput;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const facility = craft.facility;
  const partsKey = parts.join("\u001f");
  const career = current(useTelemetry("career.status"));
  const budget = current(useTelemetry("rp1.budget"));
  const funds = wholeFunds(career?.balances?.funds);
  const unlockCredit = wholeFunds(budget?.unlockCreditBalance);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const askedAt = useRef(0);
  const asked = useRef(0);
  // Only the newest quote is drawn, whatever order the replies land in.
  const ask = useCallback(async (): Promise<Answer> => {
    asked.current += 1;
    const request = asked.current;
    askedAt.current = Date.now();
    let next: Answer = "unquoted";
    try {
      const reply = await send.current({
        craftFile: file,
        facility: facility ?? undefined,
      });
      next = unlockFigures(reply.payload) ?? "unquoted";
    } catch {
      // A refused or lost quote is drawn as unknown.
    }
    if (mounted.current && request === asked.current) {
      setAnswer(next);
    }
    return next;
  }, [file, facility]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a changed parts list or balance is what makes the earlier quote stale
  useEffect(() => {
    const wait = Math.max(0, askedAt.current + QUOTE_SPACING_MS - Date.now());
    const timer = setTimeout(ask, wait);
    return () => clearTimeout(timer);
  }, [ask, partsKey, funds, unlockCredit]);

  const figures = answer === null || answer === "unquoted" ? null : answer;
  const toPay = figures === null ? null : magnitudeOf(figures.fundsToPay);
  const held = figures === null ? null : magnitudeOf(figures.balance);
  const shortBy =
    figures !== null && !figures.affordable && toPay !== null && held !== null
      ? toPay - held
      : null;

  const control = useCommandControl({
    command: unlock.with(
      { craftFile: file, facility: facility ?? undefined },
      { label: `Unlock the researched parts of ${name}` },
    ),
    unavailable:
      shortBy === null
        ? null
        : `Short ${Math.ceil(shortBy).toLocaleString("en-US")}f`,
  });
  const latestControl = useRef(control);
  latestControl.current = control;
  const confirming = useRef({ opened: 0, spend: "", checking: false });

  /*
   * The command carries no price, so the confirm press asks for a fresh quote
   * and sends only if it matches the one on show when the confirm was opened.
   */
  const press = (armable: boolean) => {
    const confirm = confirming.current;
    if (!control.isArmed) {
      confirm.opened += 1;
      confirm.spend = spendKey(answer);
      control.press(armable);
      return;
    }
    if (confirm.checking) {
      return;
    }
    confirm.checking = true;
    const opened = confirm.opened;
    void ask().then((fresh) => {
      confirm.checking = false;
      const spend = spendKey(fresh);
      if (spend !== confirm.spend) {
        confirm.spend = spend;
        return;
      }
      // A confirm that timed out or was reopened meanwhile is not this press's to send.
      if (
        mounted.current &&
        opened === confirm.opened &&
        latestControl.current.isArmed
      ) {
        latestControl.current.press(true);
      }
    });
  };

  return (
    <Stack gap="related-dense">
      {answer === null ? null : (
        <Stack gap="related-dense">
          <DataLine label="Parts to unlock">
            {figures === null ? (
              NULL_DISPLAY
            ) : (
              <Unit value={figures.partCount} />
            )}
          </DataLine>
          <DataLine label="Unlock price">
            {figures === null ? (
              NULL_DISPLAY
            ) : (
              <Unit value={figures.price} decimals={0} />
            )}
          </DataLine>
          <DataLine label="Unlock credit used">
            {figures === null ? (
              NULL_DISPLAY
            ) : (
              <Unit value={figures.credit} decimals={0} />
            )}
          </DataLine>
          <DataLine label="Funds to pay">
            {figures === null ? (
              NULL_DISPLAY
            ) : (
              <>
                <Unit value={figures.fundsToPay} decimals={0} />
                {!figures.affordable && (
                  <>
                    {" "}
                    <Badge tone="caution">SHORT</Badge>
                  </>
                )}
              </>
            )}
          </DataLine>
        </Stack>
      )}
      <Cluster gap="related-dense" justify="start" wrap>
        <Button
          command={{ ...control, press }}
          variant="ghost"
          aria-label={`Unlock ${parts.length} researched ${parts.length === 1 ? "part" : "parts"} of ${name}`}
          confirmAriaLabel={`Confirm unlocking the parts of ${name}`}
          confirmLabel={<SpendWording figures={figures} />}
          size="sm"
        >
          Unlock parts
        </Button>
        {children}
      </Cluster>
    </Stack>
  );
}

/**
 * What the confirm press spends: the credit, then the funds, each only when
 * there is some. A quote that did not arrive says the spend is unknown and the
 * press is still offered, because the command reads the same price itself and
 * refuses in RP-1's own words when it cannot.
 */
function SpendWording({
  figures,
}: Readonly<{ figures: UnlockFigures | null }>) {
  const credit = magnitudeOf(figures?.credit);
  const funds = magnitudeOf(figures?.fundsToPay);
  if (figures === null || credit === null || funds === null) {
    return <>Spend {NULL_DISPLAY}</>;
  }
  if (funds === 0) {
    return (
      <>
        Spend <Unit value={figures.credit} decimals={0} /> of credit
      </>
    );
  }
  if (credit === 0) {
    return (
      <>
        Spend <Unit value={figures.fundsToPay} decimals={0} />
      </>
    );
  }
  return (
    <>
      Spend <Unit value={figures.credit} decimals={0} /> of credit and{" "}
      <Unit value={figures.fundsToPay} decimals={0} />
    </>
  );
}
