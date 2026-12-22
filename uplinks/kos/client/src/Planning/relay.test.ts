import type { CommandResult, PilotPlanStep, PilotState } from "@ksp-gonogo/sitrep-sdk";
import {
  createTestTelemetryClient,
  setActiveTelemetryClientForTests,
  StubTransport,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../uplink.js";
import { BOOT_FILE_STEP, KosRun } from "./pilot/kosRun.js";
import { relay } from "./relay.js";

type LinkStatus = "connected" | "reconnecting" | "error" | "disconnected";

/** A stub whose link to the game the test drops and restores, announcing each change the way a socket does. */
class LinkTransport extends StubTransport {
  private current: LinkStatus = "connected";
  private readonly listeners = new Set<(status: LinkStatus) => void>();

  constructor() {
    super();
    /* The base class holds `status` as an own field, which a getter on this class would never be asked for. */
    Object.defineProperty(this, "status", { get: () => this.current });
  }

  override onStatusChange(listener: (status: LinkStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setLink(status: LinkStatus): void {
    this.current = status;
    for (const listener of this.listeners) listener(status);
  }
}

const boot: PilotPlanStep = { id: "boot", kind: BOOT_FILE_STEP, inputs: { boots: JSON.stringify([["flight", "boot/launch.ks"]]) } };
const state = { t: 0, body: "Kerbin", status: "prelaunch", stage: 0, stageResources: {} } as unknown as PilotState;

/** A game whose stream refuses every `kos.sim` with this result. */
function refusingGame(result: CommandResult) {
  const transport = new StubTransport();
  transport.setCommandHandler((command) => (command === "kos.sim" ? result : { success: true }));
  setActiveTelemetryClientForTests(createTestTelemetryClient(transport));
}

afterEach(() => {
  vi.useRealTimers();
  setActiveTelemetryClientForTests(undefined);
});

describe("a predicted run whose kOS simulation the game refuses", () => {
  it("goes on with the kOS steps not known, saying kOS is not researched", async () => {
    refusingGame({ success: false, errorCode: "notUnlocked" });
    const run = new KosRun([boot], { send: relay });

    const command = await run.step(state);

    expect(command).toMatchObject({ throttle: 0 });
    expect(run.cannotFollow).toBe("kOS is not researched in this save, so its steps are not predicted");
  });

  it("says why in the game's own words, never the refusal's bare code", async () => {
    refusingGame({ success: false, errorCode: "wrongState", reason: "kos.notInEditor", detail: "the game is not in the VAB or SPH" });
    const run = new KosRun([boot], { send: relay });

    await run.step(state);

    expect(run.cannotFollow).toBe("kOS refused the simulation: the game is not in the VAB or SPH");
  });

  it("says kOS could not be reached when the stream refused the command for want of a connection", async () => {
    const transport = new StubTransport();
    transport.setCommandHandler((command) => {
      if (command === "kos.sim") throw Object.assign(new Error("not sent"), { code: "noClient" });
      return { success: true };
    });
    setActiveTelemetryClientForTests(createTestTelemetryClient(transport));
    const run = new KosRun([boot], { send: relay });

    await run.step(state);

    expect(run.cannotFollow).toBe("Could not reach kOS");
  });

  it("says why in the refusal's sentence when the game gave no words of its own", async () => {
    refusingGame({ success: false, errorCode: "wrongState", reason: "kos.notInEditor" });
    const run = new KosRun([boot], { send: relay });

    await run.step(state);

    expect(run.cannotFollow).toBe("kOS refused the simulation: files are chosen for a CPU only in the VAB or SPH");
  });
});

/**
 * A game whose kOS simulation answers every request with the request's own
 * `n`, and whose open says whether it takes a batch. `commands` is what each
 * `kos.sim` command carried, parsed.
 */
function answeringGame(batches: boolean, sessions = false) {
  const transport = new StubTransport();
  const commands: { by?: string; op?: string; requests?: { requestId: string; body: { n?: number } }[] }[] = [];
  const answer = (requestId: string, body: unknown) =>
    setTimeout(() => transport.emit("kos.sim.result", { requestId, body: JSON.stringify(body) }), 0);
  transport.setCommandHandler((command, args) => {
    if (command !== "kos.sim" && command !== "kos.sim.session") return { success: true };
    const sent = args as { requestId: string; body: string };
    const body = JSON.parse(sent.body) as (typeof commands)[number] & { n?: number };
    commands.push({ ...body, by: command });
    if (body.op === "open") answer(sent.requestId, batches ? { session: 1, batches: true, sessions } : { session: 1 });
    else if (body.op === "batch") for (const one of body.requests ?? []) answer(one.requestId, { n: one.body.n });
    else answer(sent.requestId, { n: body.n });
    return { success: true };
  });
  setActiveTelemetryClientForTests(createTestTelemetryClient(transport));
  return { transport, commands };
}

describe("a script check the game refuses", () => {
  const check = () => relay({ op: "check", path: "launch.ks", text: "print 1." });

  it("says kOS is not researched and that scripts are not checked", async () => {
    refusingGame({ success: false, errorCode: "notUnlocked" });

    await expect(check()).rejects.toThrow(new Error("kOS is not researched in this save, so scripts are not checked"));
  });

  it("says the check was refused and why, in the game's own words", async () => {
    refusingGame({ success: false, errorCode: "wrongState", reason: "kos.notInEditor", detail: "the game is not in the VAB or SPH" });

    await expect(check()).rejects.toThrow(new Error("kOS refused the check: the game is not in the VAB or SPH"));
  });

  it("says the game would not say why when the refusal carries nothing", async () => {
    refusingGame({ success: false });

    await expect(check()).rejects.toThrow(new Error("kOS refused the check: the game would not say why"));
  });

  it("never names the simulation or a prediction", async () => {
    const refusals: CommandResult[] = [{ success: false }, { success: false, errorCode: "notUnlocked" }];
    for (const ack of refusals) {
      refusingGame(ack);
      const said = await check().then(
        () => "",
        (e: Error) => e.message,
      );
      expect(said).not.toMatch(/simulation|predicted/);
    }
  });
});

describe("requests to a kOS simulation that takes a batch", () => {
  it("go together in one command when they are asked together, each answered as its own", async () => {
    const game = answeringGame(true);
    await relay({ op: "open" });

    const answers = await Promise.all([1, 2, 3].map((n) => relay({ op: "review", n })));

    expect(answers).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect(game.commands.map((c) => c.op)).toEqual(["open", "batch"]);
    expect(game.commands[1].requests?.map((r) => r.body.n)).toEqual([1, 2, 3]);
  });

  it("wait for the game to take the last command, then all go in the next", async () => {
    const game = answeringGame(true);
    await relay({ op: "open" });
    game.transport.holdCommands();
    const first = relay({ op: "review", n: 1 });
    await new Promise((r) => setTimeout(r, 0));
    const rest = [2, 3].map((n) => relay({ op: "review", n }));
    await new Promise((r) => setTimeout(r, 0));

    game.transport.answerHeldCommands();

    expect(await Promise.all([first, ...rest])).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect(game.commands.slice(1).map((c) => c.requests?.map((r) => r.body.n))).toEqual([[1], [2, 3]]);
  });

  it("send an open on its own, never inside a batch", async () => {
    const game = answeringGame(true);
    await relay({ op: "open" });

    await Promise.all([relay({ op: "review", n: 1 }), relay({ op: "open" }), relay({ op: "review", n: 2 })]);

    expect(game.commands.filter((c) => c.op === "open")).toHaveLength(2);
    expect(game.commands.filter((c) => c.op === "batch").flatMap((c) => c.requests?.map((r) => r.body.n))).toEqual([1, 2]);
  });

  it("are each stopped with why when the game refuses the command that carried them", async () => {
    const game = answeringGame(true);
    await relay({ op: "open" });
    game.transport.setCommandHandler(() => ({ success: false, errorCode: "notUnlocked" }));

    const answers = await Promise.allSettled([1, 2].map((n) => relay({ op: "review", n })));

    expect(answers.map((a) => (a.status === "rejected" ? (a.reason as Error).message : "answered"))).toEqual([
      "kOS is not researched in this save, so its steps are not predicted",
      "kOS is not researched in this save, so its steps are not predicted",
    ]);
  });
});

describe("requests to a kOS simulation that has a command for the ones already open", () => {
  it("go by that command, and each open by the one that checks the save", async () => {
    const game = answeringGame(true, true);
    await relay({ op: "open" });

    const answers = await Promise.all([relay({ op: "review", n: 1 }), relay({ op: "open" }), relay({ op: "review", n: 2 })]);

    expect(answers).toEqual([{ n: 1 }, { session: 1, batches: true, sessions: true }, { n: 2 }]);
    expect(game.commands.map((c) => `${c.by} ${c.op}`).sort()).toEqual(["kos.sim open", "kos.sim open", "kos.sim.session batch"]);
  });

  it("leave a check to go alone by the command that takes one, while a simulation is open", async () => {
    const game = answeringGame(true, true);
    await relay({ op: "open" });

    await Promise.all([relay({ op: "review", n: 1 }), relay({ op: "check", n: 2 }), relay({ op: "review", n: 3 })]);

    expect(game.commands.map((c) => `${c.by} ${c.op}`).sort()).toEqual(["kos.sim check", "kos.sim open", "kos.sim.session batch"]);
    expect(game.commands.find((c) => c.op === "batch")?.requests?.map((r) => r.body.n)).toEqual([1, 3]);
  });

  it("go by the one command a simulation without it has", async () => {
    const game = answeringGame(true);
    await relay({ op: "open" });

    await relay({ op: "review", n: 1 });

    expect(game.commands.map((c) => `${c.by} ${c.op}`)).toEqual(["kos.sim open", "kos.sim batch"]);
  });
});

describe("requests to a kOS simulation that takes no batch", () => {
  it("each go in a command of their own", async () => {
    const game = answeringGame(false);
    await relay({ op: "open" });

    const answers = await Promise.all([1, 2, 3].map((n) => relay({ op: "review", n })));

    expect(answers).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect(game.commands.map((c) => c.op)).toEqual(["open", "review", "review", "review"]);
  });
});

/**
 * A game whose kOS simulation holds at most `limit` simulations: an open past
 * that is refused in the game's own words, and a close frees one. `open` is
 * the simulations held now, and each open is answered `openAfter`
 * milliseconds on.
 */
function sessionGame(limit: number, openAfter = 0) {
  const transport = new StubTransport();
  const game = { open: new Set<number>(), opens: 0, refused: 0, reviews: 0 };
  let next = 1;
  const answer = (requestId: string, body: unknown, after = 0) =>
    setTimeout(() => transport.emit("kos.sim.result", { requestId, body: JSON.stringify(body) }), after);
  const one = (requestId: string, body: { op?: string; session?: number }) => {
    if (body.op === "close") {
      game.open.delete(body.session ?? 0);
      return answer(requestId, {});
    }
    if (body.op !== "open") {
      game.reviews++;
      return answer(requestId, { events: [], held: 1, running: [] });
    }
    if (game.open.size >= limit) {
      game.refused++;
      return answer(requestId, { error: `${limit} simulation sessions are open and all are in use` }, openAfter);
    }
    const session = next++;
    game.opens++;
    game.open.add(session);
    return answer(requestId, { session, batches: true, sessions: true }, openAfter);
  };
  transport.setCommandHandler((command, args) => {
    if (command !== "kos.sim" && command !== "kos.sim.session") return { success: true };
    const sent = args as { requestId: string; body: string };
    const body = JSON.parse(sent.body) as { op?: string; requests?: { requestId: string; body: object }[] };
    if (body.op === "batch") for (const inner of body.requests ?? []) one(inner.requestId, inner.body);
    else one(sent.requestId, body);
    return { success: true };
  });
  setActiveTelemetryClientForTests(createTestTelemetryClient(transport));
  return game;
}

const later = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

describe("the simulations a prediction's runs hold in the game", () => {
  it("are each closed when their run is, so runs flown one after another never fill the game", async () => {
    const game = sessionGame(4);
    for (let prediction = 0; prediction < 5; prediction++) {
      const runs = Array.from({ length: 3 }, () => new KosRun([boot], { send: relay }));
      await Promise.all(runs.map((run) => run.step(state)));
      expect(runs.map((run) => run.cannotFollow)).toEqual([undefined, undefined, undefined]);
      for (const run of runs) run.close();
      await later(5);
      expect([...game.open]).toEqual([]);
    }
    expect(game.opens).toBe(15);
    expect(game.refused).toBe(0);
  });

  it("are closed for a run closed before the game has answered its open", async () => {
    const game = sessionGame(4, 20);
    const run = new KosRun([boot], { send: relay });
    const stepped = run.step(state);
    await later(5);

    run.close();
    await stepped;
    await later(30);

    expect(game.opens).toBe(1);
    expect([...game.open]).toEqual([]);
  });

  it("leave no unhandled rejection when their run is closed before the game has taken the open's command", async () => {
    const unhandled: unknown[] = [];
    const hear = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", hear);
    try {
      const transport = new StubTransport();
      transport.setCommandHandler(() => ({ success: true }));
      setActiveTelemetryClientForTests(createTestTelemetryClient(transport));
      transport.holdCommands();
      const opened = relay({ op: "open", key: "run-1" }).then(
        () => "opened",
        (e: Error) => e.message,
      );
      await later(5);

      await relay({ op: "close", key: "run-1" });
      await later(5);
      transport.answerHeldCommands();

      expect(await opened).toBe("the run was closed");
      await later(10);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", hear);
    }
  });

  it("are opened and closed with no review, and their runs stopped, when the game answers each open after the 30 second wait", async () => {
    vi.useFakeTimers();
    const game = sessionGame(40, 40_000);
    const runs = Array.from({ length: 8 }, () => new KosRun([boot], { send: relay }));
    const stepped = Promise.all(runs.map((run) => run.step(state)));

    await vi.advanceTimersByTimeAsync(30_000);
    await stepped;
    expect(runs.map((run) => run.cannotFollow)).toEqual(Array.from({ length: 8 }, () => "Could not reach kOS"));
    for (const run of runs) run.close();
    expect(game.open.size).toBe(8);

    await vi.advanceTimersByTimeAsync(10_001);
    expect(game.opens).toBe(8);
    expect([...game.open]).toEqual([]);
    expect(game.reviews).toBe(0);
  });

  it("are closed by the run's key alone, for a run that never heard which simulation the game opened", async () => {
    const game = sessionGame(4);
    await relay({ op: "open", key: "a run" });
    expect(game.open.size).toBe(1);

    await relay({ op: "close", key: "a run" });
    await later(5);

    expect([...game.open]).toEqual([]);
  });

  it("are asked for again when the game has none free, and opened once one is closed", async () => {
    const game = sessionGame(1);
    const first = new KosRun([boot], { send: relay });
    await first.step(state);
    const second = new KosRun([boot], { send: relay });
    const stepped = second.step(state);
    await later(50);
    expect(game.refused).toBe(1);

    first.close();
    await stepped;

    expect(second.cannotFollow).toBeUndefined();
    expect(game.open.size).toBe(1);
    second.close();
  });
});

/**
 * A game whose kOS simulation says when it takes a command, `takenAfter`
 * milliseconds after it came, and then answers the command's requests in
 * turn, each `each` milliseconds after the one before. With `marks` off it
 * says nothing as it takes one. `asked` is whether each command asked to be
 * told.
 */
function queueingGame(takenAfter: number, each: number, marks = true) {
  const transport = new StubTransport();
  const asked: boolean[] = [];
  const emit = (requestId: string, body: unknown, after: number) =>
    setTimeout(() => transport.emit("kos.sim.result", { requestId, body: JSON.stringify(body) }), after);
  transport.setCommandHandler((command, args) => {
    if (command !== "kos.sim" && command !== "kos.sim.session") return { success: true };
    const sent = args as { requestId: string; body: string };
    const body = JSON.parse(sent.body) as { op?: string; taken?: boolean; requests?: { requestId: string }[] };
    asked.push(body.taken === true);
    if (body.op === "open") {
      if (marks) emit(sent.requestId, { taken: true, waited: 0 }, 0);
      emit(sent.requestId, { session: 1, batches: true, sessions: true }, 0);
      return { success: true };
    }
    if (marks) emit(sent.requestId, { taken: true, waited: takenAfter }, takenAfter);
    for (const [i, one] of (body.requests ?? [{ requestId: sent.requestId }]).entries())
      emit(one.requestId, { held: i }, takenAfter + each * (i + 1));
    return { success: true };
  });
  setActiveTelemetryClientForTests(createTestTelemetryClient(transport));
  return { asked };
}

describe("requests to a kOS simulation that says when it takes a command", () => {
  const settled = (asked: Promise<unknown>[]) =>
    Promise.allSettled(asked).then((all) => all.map((a) => (a.status === "rejected" ? (a.reason as Error).message : a.value)));

  it("ask to be told with every command", async () => {
    vi.useFakeTimers();
    const game = queueingGame(0, 0);
    const opened = relay({ op: "open" });
    await vi.advanceTimersByTimeAsync(1);
    await opened;

    const answers = settled([relay({ op: "review" }), relay({ op: "check", path: "a.ks", text: "" })]);
    await vi.advanceTimersByTimeAsync(1);

    expect(await answers).toEqual([{ held: 0 }, { held: 0 }]);
    expect(game.asked).toEqual([true, true, true]);
  });

  it("are answered however long the command sat in the game before it was taken", async () => {
    vi.useFakeTimers();
    queueingGame(90_000, 5_000);
    const opened = relay({ op: "open" });
    await vi.advanceTimersByTimeAsync(1);
    await opened;

    const answers = settled([relay({ op: "review" })]);
    await vi.advanceTimersByTimeAsync(95_001);

    expect(await answers).toEqual([{ held: 0 }]);
  });

  it("are each given the 30 seconds from the answer before theirs, since a command's requests are worked on in turn", async () => {
    vi.useFakeTimers();
    queueingGame(40_000, 20_000);
    const opened = relay({ op: "open" });
    await vi.advanceTimersByTimeAsync(1);
    await opened;

    const answers = settled([1, 2, 3].map(() => relay({ op: "review" })));
    await vi.advanceTimersByTimeAsync(100_001);

    expect(await answers).toEqual([{ held: 0 }, { held: 1 }, { held: 2 }]);
  });

  it("are stopped when no answer comes within 30 seconds of the command being taken", async () => {
    vi.useFakeTimers();
    queueingGame(40_000, 31_000);
    const opened = relay({ op: "open" });
    await vi.advanceTimersByTimeAsync(1);
    await opened;

    const answers = settled([relay({ op: "review" })]);
    await vi.advanceTimersByTimeAsync(69_999);
    let stopped = false;
    void answers.then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);
    await vi.advanceTimersByTimeAsync(2);

    expect(await answers).toEqual(["Could not reach kOS"]);
  });

  it("are stopped 30 seconds after they were sent where the simulation never says it took a command", async () => {
    vi.useFakeTimers();
    queueingGame(40_000, 5_000, false);
    const opened = relay({ op: "open" });
    await vi.advanceTimersByTimeAsync(1);
    await opened;

    const answers = settled([relay({ op: "review" })]);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(await answers).toEqual(["Could not reach kOS"]);
  });
});

describe("requests to a kOS simulation whose stream to the game drops", () => {
  const settled = (asked: Promise<unknown>[]) =>
    Promise.allSettled(asked).then((all) => all.map((a) => (a.status === "rejected" ? (a.reason as Error).message : a.value)));

  /** A game that opens a simulation, then takes a command (when `takes`) and never answers it. */
  function silentGame(takes: boolean) {
    const transport = new LinkTransport();
    transport.setCommandHandler((command, args) => {
      if (command !== "kos.sim" && command !== "kos.sim.session") return { success: true };
      const sent = args as { requestId: string; body: string };
      const body = JSON.parse(sent.body) as { op?: string };
      const emit = (answer: unknown) => transport.emit("kos.sim.result", { requestId: sent.requestId, body: JSON.stringify(answer) });
      if (body.op === "open") {
        emit({ taken: true, waited: 0 });
        emit({ session: 1, batches: true, sessions: true });
      } else if (takes) emit({ taken: true, waited: 0 });
      return { success: true };
    });
    setActiveTelemetryClientForTests(createTestTelemetryClient(transport));
    return transport;
  }

  it("each stop at once with kOS not reached, where the game has yet to take the command", async () => {
    vi.useFakeTimers();
    const transport = silentGame(false);
    await relay({ op: "open" });

    const answers = settled([relay({ op: "review" }), relay({ op: "review" })]);
    await vi.advanceTimersByTimeAsync(1);
    transport.setLink("reconnecting");

    expect(await answers).toEqual(["Could not reach kOS", "Could not reach kOS"]);
  });

  it("each stop at once with kOS not reached, where the game took the command and has yet to answer", async () => {
    vi.useFakeTimers();
    const transport = silentGame(true);
    await relay({ op: "open" });

    const answers = settled([relay({ op: "review" })]);
    await vi.advanceTimersByTimeAsync(5_000);
    transport.setLink("error");

    expect(await answers).toEqual(["Could not reach kOS"]);
  });

  it("are not answered by a stream that came back, whose game has no memory of them", async () => {
    vi.useFakeTimers();
    const transport = silentGame(true);
    await relay({ op: "open" });

    const answers = settled([relay({ op: "review" })]);
    await vi.advanceTimersByTimeAsync(1);
    transport.setLink("reconnecting");
    transport.setLink("connected");

    expect(await answers).toEqual(["Could not reach kOS"]);
  });

  it("stop with kOS not reached for a command refused while the stream is down", async () => {
    const transport = new LinkTransport();
    transport.setLink("reconnecting");
    transport.setCommandHandler(() => {
      throw Object.assign(new Error("not sent"), { code: "noClient" });
    });
    setActiveTelemetryClientForTests(createTestTelemetryClient(transport));

    await expect(relay({ op: "open" })).rejects.toThrow("Could not reach kOS");
  });

  it("keep waiting out the 10 minutes a queue holds a command on a stream that stays up", async () => {
    vi.useFakeTimers();
    queueingGame(590_000, 5_000);
    const opened = relay({ op: "open" });
    await vi.advanceTimersByTimeAsync(1);
    await opened;

    const answers = settled([relay({ op: "review" })]);
    await vi.advanceTimersByTimeAsync(595_001);

    expect(await answers).toEqual([{ held: 0 }]);
  });
});

/** A game that takes every `kos.sim` and answers only what the test sends. */
function listeningGame() {
  const transport = new StubTransport();
  transport.setCommandHandler(() => ({ success: true }));
  setActiveTelemetryClientForTests(createTestTelemetryClient(transport));
  const sent = () => transport.sentCommands.map((c) => (c.args as { requestId: string }).requestId);
  const answer = (requestId: string, from: string) =>
    transport.emit("kos.sim.result", { requestId, body: JSON.stringify({ from }) });
  return { sent, answer };
}

/** The relay as another page, or another screen, loads it. */
async function relayOfAnotherPage() {
  vi.resetModules();
  return (await import("./relay.js")).relay;
}

describe("the answers on kos.sim.result, which every page is sent", () => {
  it("never takes one meant for another page's request", async () => {
    const game = listeningGame();
    const abandoned = await relayOfAnotherPage();
    const reloaded = await relayOfAnotherPage();

    void abandoned({ op: "open" });
    const asked = reloaded({ op: "open" });
    const [theirs, ours] = game.sent();

    expect(ours).not.toBe(theirs);
    game.answer(theirs as string, "the abandoned page");
    game.answer(ours as string, "this page");

    await expect(asked).resolves.toEqual({ from: "this page" });
  });

  it("gives each request of one page an id of its own", async () => {
    const game = listeningGame();

    void relay({ op: "open" });
    void relay({ op: "open" });
    const [first, second] = game.sent();

    expect(second).not.toBe(first);
  });
});
