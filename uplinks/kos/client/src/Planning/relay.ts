import {
  CommandErrorCode,
  describeErrorCode,
  getActiveTelemetryClient,
  type TelemetryClient,
} from "@ksp-gonogo/sitrep-sdk";

/** Seconds a request to the kOS simulation waits for its answer before the run is stopped. */
const ANSWER_SECONDS = 30;

let nextRequest = 1;
let listening: { client: TelemetryClient; stop: () => void } | undefined;
const waiting = new Map<string, { resolve: (body: unknown) => void; reject: (e: Error) => void }>();

/* One subscription to the answers per stream, shared by every request. */
function listen(client: TelemetryClient): void {
  if (listening?.client === client) return;
  listening?.stop();
  const stop = client.subscribe("kos.sim.result", (payload) => {
    const answer = payload as { requestId?: string; body?: string } | null;
    const pending = answer?.requestId ? waiting.get(answer.requestId) : undefined;
    if (!answer?.requestId || !pending) return;
    waiting.delete(answer.requestId);
    try {
      const body = JSON.parse(answer.body ?? "{}") as { error?: string };
      if (body.error) pending.reject(new Error(body.error));
      else pending.resolve(body);
    } catch (e) {
      pending.reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
  listening = { client, stop };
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

/**
 * Sends one request from a predicted run's kOS pilot to the kOS simulation in
 * the game, over the `kos.sim` command, and answers with what it answered on
 * `kos.sim.result`. Rejects with why, when there is no stream, the command is
 * refused or no answer comes.
 */
export async function relay(message: unknown): Promise<unknown> {
  const client = getActiveTelemetryClient();
  if (!client) throw new Error("No game is connected");
  listen(client);
  const requestId = `kos-sim-${nextRequest++}`;
  const answered = new Promise<unknown>((resolve, reject) => {
    waiting.set(requestId, { resolve, reject });
    setTimeout(() => {
      if (!waiting.delete(requestId)) return;
      reject(new Error("kOS did not answer"));
    }, ANSWER_SECONDS * 1000);
  });
  let ack: unknown;
  try {
    ack = await client.dispatch("kos.sim", { requestId, body: JSON.stringify(message) }).result;
  } catch (e) {
    waiting.delete(requestId);
    throw new Error(refusal(e));
  }
  if (typeof ack === "object" && ack !== null && Reflect.get(ack, "success") === false) {
    waiting.delete(requestId);
    throw new Error(refusal(ack));
  }
  return answered;
}
