/**
 * One camera's frame stamps, as Kerbcast sent them around the loss of its craft,
 * replayed with a frame each through the real delayed feed.
 */

import { delayedFeedRig } from "./delayedFeedRig.js";

export interface RecordedStamp {
  /** Real milliseconds since the first stamp. */
  wallMs: number;
  rtpTimestamp: number;
  /** Game seconds since the first stamp's instant. */
  captureUt: number;
  restartCounter: number;
  fromRecord?: boolean;
  undrawnReason?: string;
}

/* Seconds of present picture held when the recording starts. */
const HELD = 60;
/* Where the first recorded stamp's instant sits on the rig's clock. */
const FIRST = 170;

export async function replayKeptStamps(stamps: RecordedStamp[]) {
  const presents = stamps.filter((s) => !s.fromRecord && !s.undrawnReason);
  const lastPresent = presents[presents.length - 1];
  const firstRecord = stamps.find((s) => s.fromRecord);
  if (!lastPresent || !firstRecord) throw new Error("no change-over in these stamps");
  const feed = await delayedFeedRig({ delaySeconds: lastPresent.captureUt - firstRecord.captureUt });
  feed.mount();

  let now = 100.9;
  const until = async (rigUt: number) => {
    while (rigUt - now > 0.2) {
      const step = Math.min(0.5, rigUt - now);
      now += step;
      await feed.pass(step);
    }
  };
  const send = (s: RecordedStamp) => {
    const { wallMs: _, captureUt, ...rest } = s;
    const kind = s.undrawnReason ? "black" : s.fromRecord ? "record" : "present";
    return feed.deliver(
      { ...rest, captureUt: FIRST + captureUt, captureEpoch: 1 },
      `${kind} ${s.rtpTimestamp}`,
    );
  };

  for (let back = HELD; back > 0; back -= 0.5) {
    await until(FIRST - back);
    await send({
      wallMs: 0,
      captureUt: -back,
      rtpTimestamp: stamps[0].rtpTimestamp - back * 90000,
      restartCounter: stamps[0].restartCounter,
    });
  }

  let beforeChange: string[] = [];
  let atPartGone: string[] | null = null;
  let changed = false;
  for (const s of stamps) {
    await until(FIRST + s.wallMs / 1000);
    if (s.undrawnReason === "partAbsent") atPartGone ??= [...feed.drawn()];
    if (s.fromRecord && !s.undrawnReason && !changed) {
      changed = true;
      beforeChange = [...feed.drawn()];
    }
    await send(s);
  }
  for (let i = 0; i < 12; i += 1) await feed.pass(0.5);

  return { atPartGone: atPartGone ?? [], beforeChange, drawn: feed.drawn() };
}
