import {
  CommandErrorCode,
  describeErrorCode,
  getActiveTelemetryClient,
  type TelemetryClient,
} from "@ksp-gonogo/sitrep-sdk";

/** Seconds a request to the kOS simulation waits for its answer before the run is stopped. */
const ANSWER_SECONDS = 30;
/** The most requests one command carries, and the most characters of them. */
const BATCH_MOST = 64;
const BATCH_CHARACTERS = 500_000;
/** How the game's refusal of an open ends when every simulation it can hold is in use. */
const ALL_IN_USE = "simulation sessions are open and all are in use";
/** Seconds between two tries at an open the game refused for want of a free simulation, and the most of those tries. */
const OPEN_RETRY_SECONDS = 1;
const OPEN_TRIES = 30;

interface Queued {
  requestId: string;
  body: string;
}

let nextRequest = 1;
/* `batches` and `sessions` are what the game's simulation last said of itself when it opened one. */
let listening: { client: TelemetryClient; stop: () => void; batches: boolean; sessions: boolean } | undefined;
const waiting = new Map<string, { resolve: (body: unknown) => void; reject: (e: Error) => void; opens: boolean }>();
const queued: Queued[] = [];
let sending = false;
/*
 * The opens no run waits on any more, by request id: the run was closed, or
 * the answer came too late for it. The simulation each opens is closed as
 * soon as the game says which it is.
 */
const unwanted = new Set<string>();
/* The opens still to be answered, by the key their run gave them, with the request each is waiting on now. */
const opening = new Map<string, { requestId?: string; closed: boolean }>();
/* The simulations opened and not yet closed, by the key of the run each is for. */
const opened = new Map<string, unknown>();

/* One subscription to the answers per stream, shared by every request. */
function listen(client: TelemetryClient): { batches: boolean; sessions: boolean } {
  if (listening?.client === client) return listening;
  listening?.stop();
  const heard = { client, stop: () => {}, batches: false, sessions: false };
  heard.stop = client.subscribe("kos.sim.result", (payload) => {
    const answer = payload as { requestId?: string; body?: string } | null;
    const pending = answer?.requestId ? waiting.get(answer.requestId) : undefined;
    if (answer?.requestId && unwanted.delete(answer.requestId)) {
      closeUnwanted(answer.body);
      return;
    }
    if (!answer?.requestId || !pending) return;
    waiting.delete(answer.requestId);
    try {
      const body = JSON.parse(answer.body ?? "{}") as { error?: string; batches?: boolean; sessions?: boolean };
      if (pending.opens) {
        heard.batches = body.batches === true;
        heard.sessions = body.sessions === true;
      }
      if (body.error) pending.reject(new Error(body.error));
      else pending.resolve(body);
    } catch (e) {
      pending.reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
  listening = heard;
  return heard;
}

/* Closes the simulation an open nobody waits on has opened. */
function closeUnwanted(body: string | undefined): void {
  let session: unknown;
  try {
    session = (JSON.parse(body ?? "{}") as { session?: unknown }).session;
  } catch {
    return;
  }
  if (typeof session === "number") relay({ op: "close", session }).catch(() => {});
}

/** Why the game refused a request, in words the operator reads rather than the refusal's code. A script check is named as one, anything else as the simulation. */
function refusal(e: unknown, check: boolean): string {
  const field = (name: string): string | undefined => {
    const v = typeof e === "object" && e !== null ? Reflect.get(e, name) : undefined;
    return typeof v === "string" && v !== "" ? v : undefined;
  };
  const code = field("errorCode");
  if (code === CommandErrorCode.NotUnlocked)
    return check
      ? "kOS is not researched in this save, so scripts are not checked"
      : "kOS is not researched in this save, so its steps are not predicted";
  const reason = field("reason");
  const why =
    field("detail") ??
    (reason ? describeErrorCode(reason)?.sentence : undefined) ??
    (code ? describeErrorCode(code)?.sentence : undefined);
  if (check) return `kOS refused the check: ${why ?? "the game would not say why"}`;
  return why ? `kOS refused the simulation: ${why}` : "kOS refused the simulation";
}

/*
 * Sends one command and stops the requests it carried, each with why, where
 * the game refuses it. `kos.sim.session` steps simulations already open and
 * is taken without the wait for a frame that `kos.sim` has.
 */
async function dispatch(
  client: TelemetryClient,
  command: "kos.sim" | "kos.sim.session",
  requestId: string,
  body: string,
  carried: readonly string[],
  check = false,
): Promise<void> {
  const refuse = (e: unknown) => {
    const why = refusal(e, check);
    for (const id of carried) {
      const pending = waiting.get(id);
      waiting.delete(id);
      pending?.reject(new Error(why));
    }
  };
  try {
    const ack: unknown = await client.dispatch(command, { requestId, body }).result;
    if (typeof ack === "object" && ack !== null && Reflect.get(ack, "success") === false) refuse(ack);
  } catch (e) {
    refuse(e);
  }
}

/*
 * The game takes one command at a time, so the requests that come
 * while one command waits for the game to take it go together in the next.
 * Each is still answered under its own id.
 */
async function sendQueued(): Promise<void> {
  if (sending) return;
  sending = true;
  /* The requests of one tick go in the same command. */
  await Promise.resolve();
  while (queued.length > 0) {
    const client = getActiveTelemetryClient();
    let characters = 0;
    let count = 0;
    while (count < queued.length && count < BATCH_MOST && (count === 0 || characters + queued[count].body.length <= BATCH_CHARACTERS))
      characters += queued[count++].body.length;
    const batch = queued.splice(0, count);
    const ids = batch.map((q) => q.requestId);
    if (!client) {
      for (const id of ids) {
        const pending = waiting.get(id);
        waiting.delete(id);
        pending?.reject(new Error("No game is connected"));
      }
      continue;
    }
    const requests = batch.map((q) => `{"requestId":${JSON.stringify(q.requestId)},"body":${q.body}}`);
    await dispatch(
      client,
      listen(client).sessions ? "kos.sim.session" : "kos.sim",
      `kos-sim-${nextRequest++}`,
      `{"op":"batch","requests":[${requests.join(",")}]}`,
      ids,
    );
  }
  sending = false;
}

/**
 * Sends one request from a predicted run's kOS pilot to the kOS simulation in
 * the game, over the `kos.sim` and `kos.sim.session` commands, and answers with what it answered on
 * `kos.sim.result`. Requests made while the game has yet to take the last
 * command share the next one, where the game's simulation takes them so.
 * Rejects with why, when there is no stream, the command is refused or no
 * answer comes.
 *
 * An open may carry a `key` of the run's own. A close that carries the same
 * `key` then closes the simulation that open asked for, whether or not the
 * game has answered it yet. An open the game refuses
 * because every simulation it can hold is in use is asked again, once a
 * second, until one is free.
 */
export async function relay(message: unknown): Promise<unknown> {
  const field = (name: string): unknown =>
    typeof message === "object" && message !== null ? Reflect.get(message, name) : undefined;
  const key = field("key");
  if (field("op") === "open") return open(typeof key === "string" ? key : undefined);
  if (field("op") !== "close" || typeof key !== "string") return send(message);
  const asked = opening.get(key);
  if (asked) {
    asked.closed = true;
    if (asked.requestId !== undefined) abandon(asked.requestId, "the run was closed");
  }
  const session = field("session") ?? opened.get(key);
  opened.delete(key);
  return session === undefined ? {} : send({ op: "close", session });
}

/* Stops waiting on an open, whose simulation is closed when the game answers it. */
function abandon(requestId: string, why: string): void {
  const pending = waiting.get(requestId);
  if (!pending) return;
  waiting.delete(requestId);
  unwanted.add(requestId);
  pending.reject(new Error(why));
}

async function open(key: string | undefined): Promise<unknown> {
  const asked = { requestId: undefined as string | undefined, closed: false };
  if (key !== undefined) opening.set(key, asked);
  try {
    for (let tries = 1; ; tries++) {
      try {
        const answer = await send({ op: "open" }, (requestId) => {
          asked.requestId = requestId;
        });
        const session = typeof answer === "object" && answer !== null ? Reflect.get(answer, "session") : undefined;
        if (key !== undefined && session !== undefined) opened.set(key, session);
        return answer;
      } catch (e) {
        const full = e instanceof Error && e.message.endsWith(ALL_IN_USE);
        if (!full || asked.closed || tries >= OPEN_TRIES) throw e;
        await new Promise((resolve) => setTimeout(resolve, OPEN_RETRY_SECONDS * 1000));
        if (asked.closed) throw e;
      }
    }
  } finally {
    if (key !== undefined && opening.get(key) === asked) opening.delete(key);
  }
}

async function send(message: unknown, sent?: (requestId: string) => void): Promise<unknown> {
  const client = getActiveTelemetryClient();
  if (!client) throw new Error("No game is connected");
  const heard = listen(client);
  const requestId = `kos-sim-${nextRequest++}`;
  const opens = sent !== undefined;
  sent?.(requestId);
  const answered = new Promise<unknown>((resolve, reject) => {
    waiting.set(requestId, { resolve, reject, opens });
    setTimeout(() => {
      if (!waiting.delete(requestId)) return;
      /* An open answered after this still opened a simulation, which nobody would close. */
      if (opens) unwanted.add(requestId);
      reject(new Error("Could not reach kOS"));
    }, ANSWER_SECONDS * 1000);
  });
  /*
   * The answer can be rejected, by a close of the run or by the wait running out, while the dispatch below is still
   * awaited and nothing yet holds the promise. The caller still gets the rejection from the returned promise.
   */
  answered.catch(() => {});
  const body = JSON.stringify(message);
  const op = typeof message === "object" && message !== null ? Reflect.get(message, "op") : undefined;
  /*
   * An open reads the craft in the editor, which the game does as it takes
   * the command, so it goes alone. So does anything that is not a step of a
   * simulation already open, a `check` among them: the queued requests may go
   * over `kos.sim.session`, which takes a review and a close and refuses the rest.
   */
  if (opens || !heard.batches || (op !== "review" && op !== "close")) {
    await dispatch(client, "kos.sim", requestId, body, [requestId], op === "check");
    return answered;
  }
  queued.push({ requestId, body });
  void sendQueued();
  return answered;
}
