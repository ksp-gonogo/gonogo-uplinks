import { CommandErrorCode, value } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  screen,
  setupStreamFixture,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { NULL_DISPLAY } from "@ksp-gonogo/ui-kit";
import {
  renderWithRail as render,
  visibleText,
} from "@ksp-gonogo/ui-kit/testing";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type {
  PrincipiaPlan,
  PrincipiaPlanIntegrator,
  PrincipiaPlannedBurn,
} from "../__generated__/contract.js";
import { PrincipiaWriteOutcome } from "../__generated__/contract.js";
import { PrincipiaErrorCodes } from "../__generated__/error-codes.js";
import { axe } from "../test/axe.js";
import { MAX_STEPS_OPTIONS, PlanIntegrationBlock } from "./index.js";

/** A commanded button by its visible word: its accessible name is the reason while it is blocked. */
function control(word: string): HTMLElement {
  const button = screen.getByText(word).closest("button");
  if (!button) throw new Error(`no button reads ${word}`);
  return button;
}

/** The step limits sent on `principia.plan.integrator`, in order. */
function sentSteps(stream: ReturnType<typeof mount>): unknown[] {
  return stream.transport.sentCommands
    .filter((c) => c.command === "principia.plan.integrator")
    .map((c) => (c.args as { maxSteps?: number }).maxSteps);
}

const renderedTrees: Array<() => void> = [];

afterEach(() => {
  for (const unmount of renderedTrees) unmount();
  renderedTrees.length = 0;
});

const VIEW_UT = 1_000_000;

/**
 * A plan write's answer as the mod actually sends it: a `CommandResult` whose
 * `payload` is the receipt. See `JsonWriter.AppendCommandResult`, and
 * `PlanCommands.Settle`/`Ok`, which is what puts the receipt there.
 */
function planWriteReply(receipt: Record<string, unknown>) {
  return { success: true, payload: receipt };
}

/**
 * Rendered from a plain payload rather than through the stream.
 *
 * <p>This block takes its plan as a prop from the section around it, so a stream
 * fixture would be exercising that section's reading rather than this block's
 * decisions. What is under test here is which numbers appear and what the
 * control offers.</p>
 *
 * <p>The stream is here anyway, and only for the two CommandButtons: they
 * dispatch through a real handle, so the receipt a write comes back with is
 * reachable only from inside a provider.</p>
 */
function mount(plan: PrincipiaPlan | null) {
  const stream = setupStreamFixture();
  const result = render(
    <stream.Provider>
      <PlanIntegrationBlock plan={plan} />
    </stream.Provider>,
  );
  renderedTrees.push(result.unmount);
  stream.transport.setCommandHandler(() =>
    planWriteReply({
      requestId: "written",
      replayed: false,
      outcome: PrincipiaWriteOutcome.Written,
      refusal: null,
    }),
  );
  return { ...stream, ...result };
}

/**
 * A plan with the write surface armed, because both controls in this block are
 * frozen without one and the mod refuses either by name. A fixture that left it
 * out would exercise the read-only rendering while reading as the ordinary case.
 */
function plan(overrides: Partial<PrincipiaPlan> = {}): PrincipiaPlan {
  return {
    vesselId: "vessel-1",
    sampledAtUt: VIEW_UT,
    planExists: true,
    initialTimeUt: VIEW_UT,
    desiredFinalTimeUt: VIEW_UT + 144_000,
    actualFinalTimeUt: VIEW_UT + 144_000,
    // Both verdicts STATED. `armed` and `integratorLayoutVerified` are
    // independent on the wire, and the step-limit write is the one the second
    // gates: `PlanCommands.SetIntegrator` refuses `LayoutUnverified` on it
    // whatever the arm says. A fixture omitting the field leaves it
    // `undefined`, which is neither verdict.
    writeSurface: {
      available: true,
      armed: true,
      burnLayoutVerified: true,
      integratorLayoutVerified: true,
    },
    integrator: {
      maxSteps: 1024,
      lengthToleranceMetres: 1,
      speedToleranceMetresPerSecond: 1,
    },
    burns: [],
    ...overrides,
  } as PrincipiaPlan;
}

/**
 * The plan's integrator with its step limit unread and the two tolerances
 * intact, which is the shape one failed decode leaves: the mod withholds the
 * field it could not read and the rest of the payload is unaffected.
 *
 * <p>Real `Value`s rather than bare numbers, because this one is typed: the two
 * tolerances have to be present and readable for the assertions to be about the
 * step limit alone.</p>
 */
function integratorWithoutStepLimit(): PrincipiaPlanIntegrator {
  return {
    lengthToleranceMetres: value("m", 1),
    speedToleranceMetresPerSecond: value("m/s", 1),
  };
}

/**
 * One burn in the plan, for the row that counts what a shorter plan drops.
 *
 * <p>Bare numbers where the payload declares `Value`s, the same way `plan()`
 * above does: this block renders from a prop rather than through the stream, so
 * nothing has hydrated the units and `magnitudeOf` reads either shape.</p>
 */
function burn(ignitionUt: number, index = 0): PrincipiaPlannedBurn {
  return { index, ignitionUt, deltaV: 120 } as unknown as PrincipiaPlannedBurn;
}

describe("PlanIntegrationBlock", () => {
  it("renders nothing at all without a plan to bound", () => {
    const { container } = mount(null);
    expect(container.textContent).toBe("");
  });

  /**
   * The pair is the point. A plan that stopped short of where it was asked to
   * end is a plan in trouble, and neither instant alone says so.
   */
  it("says how far short a truncated plan stopped", async () => {
    const { container } = mount(
      plan({ actualFinalTimeUt: (VIEW_UT + 100_000) as never }),
    );
    expect(await visibleText(container)).toContain("SHORT OF END BY");
  });

  it("shows no shortfall row when the plan reached its end", async () => {
    const { container } = mount(plan());
    expect(await visibleText(container)).not.toContain("SHORT OF END BY");
  });

  /**
   * A step limit that was not read shows the absent token, exactly as position
   * tol and speed tol in the same block do.
   *
   * <p>It used to fall back to `MAX_STEPS_OPTIONS[0]`, which is 64: the lowest
   * member of the set and three orders of magnitude under Principia's own
   * default, presented as the plan's current limit with "Raise this when the
   * plan stops short of its requested end" directly underneath. So the operator
   * read a catastrophically under-integrated plan and went and fixed a setting
   * nobody had read.</p>
   */
  it("shows the absent token for a step limit that was not read", async () => {
    mount(plan({ integrator: integratorWithoutStepLimit() }));

    const spin = screen.getByRole("spinbutton", {
      name: "Max integration steps per segment",
    });
    expect(spin).not.toHaveAttribute("aria-valuetext");
    expect(spin.textContent).toContain(NULL_DISPLAY);
    expect(spin.textContent).not.toContain("64");
    /*
     * Nothing is announced as the held index either: an unread limit is not a
     * member of the set, and `aria-valuenow` claiming one would put the
     * fabrication back for a screen reader only.
     */
    expect(spin).not.toHaveAttribute("aria-valuenow");
  });

  /**
   * The operator can still act. Stepping onto a value makes it theirs, which is
   * why the control holds the null rather than being replaced by a bare
   * readout: hiding it would leave the one remedy for an under-integrated plan
   * unreachable on exactly the plan that needs it.
   */
  it("lets the operator step onto a value and send it", async () => {
    const stream = mount(plan({ integrator: integratorWithoutStepLimit() }));

    await userEvent.click(
      screen.getByRole("button", {
        name: "Increase Max integration steps per segment",
      }),
    );

    expect(
      screen.getByRole("spinbutton", {
        name: "Max integration steps per segment",
      }),
    ).toHaveAttribute(
      "aria-valuetext",
      MAX_STEPS_OPTIONS[0].toLocaleString("en-GB"),
    );
    expect(sentSteps(stream)).toEqual([MAX_STEPS_OPTIONS[0]]);
  });

  /**
   * The step count is a closed set of eight, so the control over it steps
   * through that set. A free numeric field would let an operator send a value
   * the producer's own write gate refuses.
   */
  it("steps through the producer's own eight step counts, sending each step", async () => {
    const stream = mount(plan());
    const spin = screen.getByRole("spinbutton", {
      name: "Max integration steps per segment",
    });
    expect(spin).toHaveAttribute("aria-valuetext", "1,024");
    expect(spin).toHaveAttribute(
      "aria-valuemax",
      String(MAX_STEPS_OPTIONS.length - 1),
    );

    await userEvent.click(
      screen.getByRole("button", {
        name: "Increase Max integration steps per segment",
      }),
    );
    expect(spin).toHaveAttribute("aria-valuetext", "4,096");
    expect(sentSteps(stream)).toEqual([4096]);
  });

  it("lets go of this screen's press once its round trip has passed, and follows the limit Principia reports", async () => {
    const stream = mount(plan());
    stream.subscribe("principia.plan");
    act(() => {
      stream.emit("principia.plan", plan(), {
        validAt: VIEW_UT,
        deliveredAt: 0,
      });
      stream.store.beginFrame();
    });
    const spin = screen.getByRole("spinbutton", {
      name: "Max integration steps per segment",
    });

    await userEvent.click(
      screen.getByRole("button", {
        name: "Increase Max integration steps per segment",
      }),
    );
    expect(spin).toHaveAttribute("aria-valuetext", "4,096");

    // Another screen sets 256 ten seconds later, well past the no-delay round trip.
    act(() => {
      stream.wall.advanceBy(10);
      stream.emit("principia.plan", plan(), {
        validAt: VIEW_UT + 10,
        deliveredAt: 10,
      });
      stream.store.beginFrame();
    });
    stream.rerender(
      <stream.Provider>
        <PlanIntegrationBlock
          plan={plan({
            integrator: { ...plan().integrator, maxSteps: value("count", 256) },
          })}
        />
      </stream.Provider>,
    );

    await waitFor(() => expect(spin).toHaveAttribute("aria-valuetext", "256"));
  });

  it("does not carry this screen's press onto another craft's plan", async () => {
    const stream = mount(plan());
    stream.subscribe("principia.plan");
    act(() => {
      stream.emit("principia.plan", plan(), {
        validAt: VIEW_UT,
        deliveredAt: 0,
      });
      stream.store.beginFrame();
    });
    const spin = screen.getByRole("spinbutton", {
      name: "Max integration steps per segment",
    });

    await userEvent.click(
      screen.getByRole("button", {
        name: "Increase Max integration steps per segment",
      }),
    );
    expect(spin).toHaveAttribute("aria-valuetext", "4,096");

    stream.rerender(
      <stream.Provider>
        <PlanIntegrationBlock
          plan={plan({
            vesselId: "vessel-2",
            integrator: { ...plan().integrator, maxSteps: value("count", 256) },
          })}
        />
      </stream.Provider>,
    );

    expect(spin).toHaveAttribute("aria-valuetext", "256");
  });

  it("sends nothing until the step count has been moved", async () => {
    const stream = mount(plan());
    expect(sentSteps(stream)).toEqual([]);
  });

  /**
   * An arm is not a step-parameter verdict, and the step-limit write needs the
   * verdict.
   *
   * `PlanCommands.SetIntegrator` refuses `LayoutUnverified` whenever
   * `IntegratorLayoutVerified` is false, whatever the arm says, and that state
   * is reachable beside `armed: true`: `PrincipiaLayoutProbe.Run` records both
   * verdicts and returns null whatever they were, and `Arm` refuses only when
   * neither struct survived. The end instant is not gated with it, because
   * `SetHorizon` writes no step parameters and takes no verdict.
   */
  it("freezes the step limit when the step parameters were never verified", async () => {
    const stepStream = mount(
      plan({
        writeSurface: {
          available: true,
          armed: true,
          burnLayoutVerified: true,
          integratorLayoutVerified: false,
        },
      }),
    );

    const stream = stepStream;
    await userEvent.click(
      screen.getByRole("button", { name: "Plan end later by 1h" }),
    );
    const increase = screen.getByRole("button", {
      name: "Increase Max integration steps per segment",
    });
    await userEvent.click(increase);

    expect(increase).toHaveAttribute("aria-disabled", "true");
    expect(increase).toHaveAccessibleDescription(
      /step parameters have not survived/,
    );
    expect(sentSteps(stream)).toEqual([]);
    expect(control("SET END")).not.toHaveAttribute("aria-disabled", "true");
  });

  /**
   * The plan's end and its step budget are the only two answers to a plan that
   * stopped short, so they are one block. Split across panels and an operator
   * finds one of the two.
   */
  it("offers the plan's end as the other remedy, beside the step budget", async () => {
    mount(plan());

    expect(control("SET END")).toBeInTheDocument();
    expect(screen.getByLabelText("Plan end YEAR")).toBeInTheDocument();
  });

  /** Sending the end the plan already holds is a delayed round trip that
   *  changes nothing. */
  it("offers no dispatch until the end instant has been moved", async () => {
    mount(plan());
    const set = control("SET END");
    expect(set).toHaveAttribute("aria-disabled", "true");

    await userEvent.click(
      screen.getByRole("button", { name: "Plan end later by 1h" }),
    );
    expect(set).not.toHaveAttribute("aria-disabled", "true");
  });

  /**
   * The trap Principia's own doc names: shortening the plan makes every burn
   * beyond the new end vanish, the write reports success, and a burn that
   * disappeared reads exactly like a burn that was deleted. Said before the
   * press, off the burn list this block already holds.
   */
  it("counts the burns a shorter plan would drop", async () => {
    const { container } = mount(
      plan({
        burns: [
          burn(VIEW_UT + 1_000),
          burn(VIEW_UT + 100_000, 1),
          burn(VIEW_UT + 130_000, 2),
        ],
      }),
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Plan end earlier by 1d" }),
    );

    expect(await visibleText(container)).toContain("BURNS DROPPED");
    expect(await visibleText(container)).toContain("REMOVED ON SET");
    expect(screen.getByText("REMOVED ON SET")).toHaveAccessibleDescription(
      /Every burn igniting at or after this end is removed/,
    );
  });

  /**
   * Both controls, on the mod's own precondition. Every plan write is persisted
   * into the player's save and re-integrates on the game's own thread, so it
   * takes an arm first; a control that spent a delay round trip to be told that
   * would be telling the operator nothing until they tried.
   */
  it("freezes both remedies until the write surface is armed", async () => {
    mount(
      plan({
        writeSurface: {
          available: true,
          armed: false,
          reason:
            "Not armed. Arming runs a round trip of Principia's own burn.",
        },
      }),
    );

    expect(control("SET END")).toHaveAttribute("aria-disabled", "true");
    /*
     * `aria-disabled`, not `disabled`: the kit keeps a dark control in the
     * assistive-technology walk so an operator using one finds it where a
     * sighted operator sees it.
     */
    expect(
      screen.getByRole("spinbutton", {
        name: "Max integration steps per segment",
      }),
    ).toHaveAttribute("aria-disabled", "true");
    // The mod's own sentence, passed through rather than reworded.
    expect(screen.getByText("WRITES HELD")).toHaveAccessibleDescription(
      /Arming runs a round trip/,
    );
  });

  /**
   * The other half of the same gate, and the one an arm badge cannot show: a
   * write made while Principia is optimising is reverted without being
   * reported, because the optimiser publishes a fresh candidate plan and the
   * producer's own planner swaps it over the live one every frame.
   */
  it("freezes both remedies while Principia is optimising", async () => {
    mount(plan({ optimisationRunning: true }));

    expect(control("SET END")).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("spinbutton", {
        name: "Max integration steps per segment",
      }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("WRITES HELD")).toHaveAccessibleDescription(
      /Principia is optimising this plan/,
    );
  });

  /**
   * A step limit the mod answered from its own store is not a step limit.
   *
   * The request id is composed from the vessel and the chosen count, so an
   * operator who steps to 4096, sends it, steps away and steps back sends the id
   * the first press went under, and `PlanCommands.SetIntegrator` answers it out
   * of `_receipts` before it reaches the plugin. Both resolve, so the control
   * cannot tell them apart; the receipt is the only place they differ.
   */
  it("says a step-limit write answered from an earlier receipt changed nothing", async () => {
    const stream = mount(plan());
    stream.transport.setCommandHandler(() =>
      planWriteReply({
        requestId: "integrator-vessel-1-4096",
        replayed: true,
        outcome: PrincipiaWriteOutcome.Written,
        refusal: null,
      }),
    );

    await userEvent.click(
      screen.getByRole("button", {
        name: "Increase Max integration steps per segment",
      }),
    );
    expect(await screen.findByText("NOTHING WAS WRITTEN")).toBeInTheDocument();
    await act(async () => {});
  });

  /**
   * The receipt reader on the other remedy, and not the refusal path.
   *
   * <p>The other way a receipt can report a write that did not happen: an
   * outcome that is not `Written`, whatever the envelope around it said.
   * `PlanCommands.Settle` answers every non-`Written` outcome with
   * `Success = false`, so this pairing is one the producer never sends, and the
   * banner asserted here can only fire on the replay arm in production. What an
   * operator meets on a real refusal is the test below.</p>
   */
  it("reads a non-Written end-instant outcome off the receipt itself, whatever the envelope claimed", async () => {
    const stream = mount(plan());
    stream.transport.setCommandHandler(() =>
      planWriteReply({
        requestId: "horizon-vessel-1-1144000",
        outcome: PrincipiaWriteOutcome.Refused,
        refusal: PrincipiaErrorCodes.SurfaceUnavailable,
      }),
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Plan end later by 1h" }),
    );
    await userEvent.click(
      screen.getByRole("button", {
        name: "Move the flight plan's end instant",
      }),
    );
    await userEvent.click(
      screen.getByRole("button", {
        name: "Confirm moving the flight plan's end instant",
      }),
    );

    expect(await screen.findByText("NOTHING WAS WRITTEN")).toBeInTheDocument();
    expect(
      screen.getByText(/principia\.surfaceUnavailable/),
    ).toBeInTheDocument();
    await act(async () => {});
  });

  /**
   * The refusal path the end instant actually takes, with the mod's own
   * sentence on it.
   *
   * <p>`Settle` answers a refused horizon write with `Success = false`, the
   * coarse code for the guard and `result.Detail` as the sentence. The spine
   * rejects, `onConfirmed` never runs, and the control is the whole surface: no
   * receipt banner, and the button's accessible name is what the mod said.
   * `FinalTimeInPast` maps onto `Range`, whose general clause is "an argument
   * was outside its valid range", which is what the operator got while ui-kit
   * was rebuilding the refusal without copying `detail`.</p>
   */
  it("shows the mod's own sentence when the end instant is refused", async () => {
    const stream = mount(plan());
    const said =
      "The plan cannot be asked to end before the instant it starts from";
    stream.transport.setCommandHandler(() => ({
      success: false,
      errorCode: CommandErrorCode.Range,
      detail: said,
      payload: {
        requestId: "horizon-vessel-1-1144000",
        replayed: false,
        outcome: PrincipiaWriteOutcome.Refused,
        refusal: PrincipiaErrorCodes.FinalTimeInPast,
        refusalDetail: said,
      },
    }));

    await userEvent.click(
      screen.getByRole("button", { name: "Plan end later by 1h" }),
    );
    await userEvent.click(
      screen.getByRole("button", {
        name: "Move the flight plan's end instant",
      }),
    );
    await userEvent.click(
      screen.getByRole("button", {
        name: "Confirm moving the flight plan's end instant",
      }),
    );

    expect(
      await screen.findByRole("button", {
        name: `Move the flight plan's end instant refused: ${said}.`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /an argument was outside its valid range/,
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("NOTHING WAS WRITTEN")).not.toBeInTheDocument();
    await act(async () => {});
  });

  it("has no accessibility violations", async () => {
    const { container } = mount(plan());
    expect(await axe(container)).toHaveNoViolations();
  });

  it("shows the burns a shorter plan would drop as unread when a burn ignition was not read", async () => {
    const { container } = mount(
      plan({ burns: [{ ...burn(VIEW_UT + 1_000), ignitionUt: null }] }),
    );

    const row = screen.getByText("BURNS DROPPED").parentElement as HTMLElement;
    expect(row).toHaveTextContent(NULL_DISPLAY);
    expect(row).not.toHaveTextContent("0");
    await visibleText(container);
  });
});
