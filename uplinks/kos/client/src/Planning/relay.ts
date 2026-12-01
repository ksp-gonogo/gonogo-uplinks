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

/* One subscription to the answers per stream, shared by every request. */
function listen(client: TelemetryClient): { batches: boolean; sessions: boolean } {
  if (listening?.client === client) return listening;
  listening?.stop();
  const heard = { client, stop: () => {}, batches: false, sessions: false };
  heard.stop = client.subscribe("kos.sim.result", (payload) => {
    const answer = payload as { requestId?: string; body?: string } | null;
    const pending = answer?.requestId ? waiting.get(answer.requestId) : undefined;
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

/** Why the game refused a request, in words the operator reads rather than the refusal's code. */
function refusal(e: unknown): string {
  const field = (name: string): string | undefined => {
    const v = typeof e === "object" && e !== null ? Reflect.get(e, name) : undefined;
    return typeof v === "string" && v !== "" ? v : undefined;
  };
  const code = field("errorCode");
  if (code === CommandErrorCode.NotUnlocked)
    return "kOS is not researched in this save, so its steps are not predicted";
  const reason = field("reason");
  const why =
    field("detail") ??
    (reason ? describeErrorCode(reason)?.sentence : undefined) ??
    (code ? describeErrorCode(code)?.sentence : undefined);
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
): Promise<void> {
  const refuse = (e: unknown) => {
    const why = refusal(e);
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
 */
export async function relay(message: unknown): Promise<unknown> {
  const client = getActiveTelemetryClient();
  if (!client) throw new Error("No game is connected");
  const heard = listen(client);
  const requestId = `kos-sim-${nextRequest++}`;
  const opens = typeof message === "object" && message !== null && Reflect.get(message, "op") === "open";
  const answered = new Promise<unknown>((resolve, reject) => {
    waiting.set(requestId, { resolve, reject, opens });
    setTimeout(() => {
      if (!waiting.delete(requestId)) return;
      reject(new Error("kOS did not answer"));
    }, ANSWER_SECONDS * 1000);
  });
  const body = JSON.stringify(message);
  /* An open reads the craft in the editor, which the game does as it takes the command, so it goes alone. */
  if (opens || !heard.batches) {
    await dispatch(client, "kos.sim", requestId, body, [requestId]);
    return answered;
  }
  queued.push({ requestId, body });
  void sendQueued();
  return answered;
}
