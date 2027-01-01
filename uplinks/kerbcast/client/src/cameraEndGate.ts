import { CameraLifecycle, type CameraState } from "@ksp-gonogo/kerbcast";
import { isNetworkCamera } from "@ksp-gonogo/kerbcast-react";

/** One message of Kerbcast's control channel, as far as the gate reads it. */
export interface ControlMessage {
  type?: string;
  content?: unknown;
}

/**
 * One camera whose end Kerbcast has reported and this screen has not shown
 * yet. `ut` is the game time the end was reported at, `null` until one is
 * known. `neverLive` is true for a camera this screen first heard of as
 * destroyed. `heldAtMs` is the wall-clock time the end started being held.
 * `undatable` is true while nothing says when the end may be shown.
 */
export interface HeldEnd {
  flightId: number;
  ut: number | null;
  neverLive: boolean;
  heldAtMs: number;
  undatable: boolean;
}

interface Pending extends HeldEnd {
  /** What Kerbcast now says of the camera, `null` once it has left the list. */
  latest: CameraState | null;
  /** The slot releases Kerbcast sent for the camera, in order. */
  frees: string[];
  /** Kerbcast reported the camera destroyed while its end was held. */
  destroyed: boolean;
}

/** How far back Kerbcast's clock may step before it counts as a new timeline, in game seconds. */
const BACKWARD_JUMP_SECONDS = 1;

const NO_HELD: readonly HeldEnd[] = [];

function destroyed(state: CameraState): boolean {
  return state.lifecycle === CameraLifecycle.Destroyed;
}

/**
 * Whether `next` tells of a camera's end that `shown` does not: the camera is
 * destroyed, or it is now on a craft of another name, as after its craft
 * breaks up. A camera network gives its own name where a craft's camera gives
 * the craft's, so a new name there is a rename and no end.
 */
function endsCamera(shown: CameraState, next: CameraState): boolean {
  if (destroyed(shown)) return false;
  if (destroyed(next)) return true;
  if (isNetworkCamera(shown) && isNetworkCamera(next)) return false;
  return next.vesselName !== shown.vesselName;
}

/**
 * The game time Kerbcast says camera `state`'s part was destroyed at, or `null`
 * when it says nothing of the kind: the part is there, ended another way
 * (unloaded, recovered), or Kerbcast does not send the fact at all.
 */
function partDestroyedUt(state: CameraState): number | null {
  const fields = state as CameraState & {
    partDestroyed?: boolean;
    partEndUt?: number | null;
  };
  if (fields.partDestroyed !== true) return null;
  const ut = fields.partEndUt;
  return typeof ut === "number" && Number.isFinite(ut) ? ut : null;
}

function stateMessage(state: CameraState): string {
  return JSON.stringify({ type: "camera-state-changed", content: { state } });
}

/**
 * Holds back what Kerbcast says of a camera's end until this screen may show
 * it. Kerbcast reports a camera destroyed, gone from its list, moved to another
 * craft or released from its video slot the moment it happens in the game,
 * while the camera's picture is shown one signal delay late. The gate sits
 * between the control channel and Kerbcast's client: every message that tells
 * of an end is kept, and the client goes on seeing the camera as it last was,
 * listed and playing the frames already held for it, until {@link reveal} is
 * called for that camera. Every other message passes straight through.
 *
 * It holds nothing until {@link setHolding} turns it on, so a screen with no
 * signal delay to keep sees each message as it arrives. Used by the Kerbcast
 * data source.
 */
export class CameraEndGate {
  private holding = false;
  private deliver: (raw: string) => void = () => {};
  /** The cameras as Kerbcast's client has been told of them. */
  private readonly shown = new Map<number, CameraState>();
  /** The cameras as Kerbcast reports them. */
  private readonly actual = new Map<number, CameraState>();
  private readonly pending = new Map<number, Pending>();
  private split: { cameras: CameraState[]; remaining: number } | null = null;
  private scene: { ut: number | null } | null = null;
  /** Which camera the client believes holds each video slot. */
  private readonly slotOwner = new Map<string, number>();
  /** Cameras this screen asked Kerbcast to stop sending, whose slot release is its own doing. */
  private readonly letGo = new Set<number>();
  /** Cameras whose shown end is their part's destruction. */
  private readonly partGone = new Set<number>();
  /** Cameras Kerbcast reports kept past their part's destruction, by the game time it happened. */
  private readonly destroyedAt = new Map<number, number>();
  /** The part destructions this screen has shown, by the game time each happened. */
  private readonly destroyedShownAt = new Map<number, number>();
  private captureUt: number | null = null;
  private loadCount: number | null = null;
  private heldSnapshot: readonly HeldEnd[] = NO_HELD;
  private readonly listeners = new Set<() => void>();
  private readonly cameraListeners = new Set<
    (cameras: CameraState[]) => void
  >();
  private readonly sceneListeners = new Set<
    (inFlight: boolean | undefined) => void
  >();

  /** Whether ends are being held. */
  get isHolding(): boolean {
    return this.holding;
  }

  /**
   * Turns holding on or off. Turning it off shows every end held so far, since
   * nothing is left to say when each is due.
   */
  setHolding(on: boolean): void {
    if (this.holding === on) return;
    this.holding = on;
    if (!on) this.revealAll();
  }

  /** The ends being held, one object for as long as none changes. */
  held = (): readonly HeldEnd[] => this.heldSnapshot;

  /** Whether an end of camera `flightId` is being held. */
  holds(flightId: number): boolean {
    return this.pending.has(flightId);
  }

  /**
   * Whether Kerbcast has taken camera `flightId` off its list without reporting
   * it destroyed, while the camera is still being shown here.
   */
  unlisted(flightId: number): boolean {
    const end = this.pending.get(flightId);
    return end !== undefined && end.latest === null && !end.destroyed;
  }

  /** The game leaving flight, held, with the game time it was reported at, or `null` when none is held. */
  heldScene(): { ut: number | null } | null {
    return this.scene;
  }

  /** Calls `cb` whenever the held ends or the held scene change. */
  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  /** Calls `cb` with the cameras as Kerbcast reports them, held ends included, on every change. */
  onActualCameras(cb: (cameras: CameraState[]) => void): () => void {
    this.cameraListeners.add(cb);
    return () => this.cameraListeners.delete(cb);
  }

  /** Calls `cb` whenever Kerbcast reports the game entering or leaving flight. */
  onActualScene(cb: (inFlight: boolean | undefined) => void): () => void {
    this.sceneListeners.add(cb);
    return () => this.sceneListeners.delete(cb);
  }

  /**
   * Gives a held end the game time it happened at, when it has none or `ut` is
   * later. A later time only ever shows the end later.
   */
  date(flightId: number, ut: number): void {
    const end = this.pending.get(flightId);
    if (!end || !Number.isFinite(ut) || (end.ut !== null && end.ut >= ut)) {
      return;
    }
    end.ut = ut;
    this.publish();
  }

  /** Gives the held scene change its game time, on the same rule as {@link date}. */
  dateScene(ut: number): void {
    const scene = this.scene;
    if (!scene || !Number.isFinite(ut) || (scene.ut !== null && scene.ut >= ut)) {
      return;
    }
    this.scene = { ut };
    this.notify();
  }

  /** Records whether anything can say when camera `flightId`'s held end is due. */
  setUndatable(flightId: number, undatable: boolean): void {
    const end = this.pending.get(flightId);
    if (!end || end.undatable === undatable) return;
    end.undatable = undatable;
    this.publish();
  }

  /** Forgets everything, for a client built anew, which starts with no cameras. */
  reset(): void {
    this.shown.clear();
    this.actual.clear();
    this.pending.clear();
    this.split = null;
    this.scene = null;
    this.slotOwner.clear();
    this.letGo.clear();
    this.partGone.clear();
    this.destroyedAt.clear();
    this.destroyedShownAt.clear();
    this.captureUt = null;
    this.publish();
  }

  /** A message this screen sent to Kerbcast. */
  sent(msg: ControlMessage): void {
    const flightId = (msg.content as { flightId?: unknown } | undefined)
      ?.flightId;
    if (typeof flightId !== "number") return;
    if (msg.type === "subscribe") {
      this.letGo.delete(flightId);
      return;
    }
    if (msg.type !== "unsubscribe") return;
    this.letGo.add(flightId);
    const end = this.pending.get(flightId);
    if (!end || end.frees.length === 0) return;
    /* This screen has let the camera go, so nothing is left to play from its slot. */
    const frees = end.frees;
    end.frees = [];
    for (const raw of frees) this.passSlotMap(raw);
  }

  /**
   * A message from Kerbcast, as parsed and as it arrived. `deliver` hands a
   * message on to Kerbcast's client and is kept for the ends shown later.
   */
  receive(
    msg: ControlMessage,
    raw: string,
    deliver: (raw: string) => void,
  ): void {
    this.deliver = deliver;
    /* A split list's cameras arrive back to back; anything else means the rest were lost. */
    if (this.split && msg.type !== "camera-state-changed") {
      const split = this.split;
      this.split = null;
      this.applySnapshot(split.cameras);
    }
    switch (msg.type) {
      case "hello":
        /* A new connection binds every slot afresh. */
        this.slotOwner.clear();
        for (const end of this.pending.values()) end.frees = [];
        this.deliver(raw);
        return;
      case "camera-snapshot": {
        const content = msg.content as {
          cameras: CameraState[];
          follows?: number;
        };
        if (content.follows) {
          this.split = {
            cameras: [...content.cameras],
            remaining: content.follows,
          };
          return;
        }
        this.applySnapshot(content.cameras);
        return;
      }
      case "camera-state-changed": {
        const { state } = msg.content as { state: CameraState };
        if (this.split) {
          this.split.cameras.push(state);
          if (--this.split.remaining > 0) return;
          const split = this.split;
          this.split = null;
          this.applySnapshot(split.cameras);
          return;
        }
        this.applyState(state, raw);
        return;
      }
      case "slot-map":
        this.applySlotMap(msg, raw);
        return;
      case "scene-state-changed":
        this.applyScene(msg, raw);
        return;
      case "settings-state":
        this.followClock(msg.content as { captureUt?: number | null });
        this.deliver(raw);
        return;
      default:
        this.deliver(raw);
    }
  }

  /**
   * Whether the end shown for camera `flightId` is its part's destruction, as
   * opposed to the camera leaving the list or the game leaving flight. Stays
   * true after the camera leaves the list, until it is listed alive again.
   */
  partDestroyed(flightId: number): boolean {
    return this.partGone.has(flightId);
  }

  /**
   * The game time Kerbcast reports camera `flightId`'s part destroyed at, while
   * the camera goes on being listed past it, or `null` when it reports no such
   * thing. It arrives as the part is destroyed, so it must be held until the
   * delayed view of the camera reaches that time. It stays after the camera
   * leaves the list, until the camera is listed with its part there or ended
   * another way.
   */
  partDestroyedAt(flightId: number): number | null {
    return this.destroyedAt.get(flightId) ?? null;
  }

  /**
   * Records that the delayed view of camera `flightId` has reached its part's
   * destruction at `ut`, so a feed opened later on the same camera knows it too.
   */
  notePartDestroyedShown(flightId: number, ut: number): void {
    if (this.destroyedShownAt.get(flightId) === ut) return;
    this.destroyedShownAt.set(flightId, ut);
    this.notify();
  }

  /** Whether the destruction {@link partDestroyedAt} reports for camera `flightId` has been shown on this screen. */
  partDestroyedShown(flightId: number): boolean {
    const ut = this.destroyedAt.get(flightId);
    return ut !== undefined && this.destroyedShownAt.get(flightId) === ut;
  }

  /** Shows the held end of camera `flightId`: Kerbcast's client is told what Kerbcast last said of it. */
  reveal(flightId: number): void {
    const end = this.pending.get(flightId);
    if (!end) return;
    this.pending.delete(flightId);
    if (end.destroyed) this.partGone.add(flightId);
    if (end.latest === null) {
      this.shown.delete(flightId);
      this.deliverSnapshot();
    } else {
      this.shown.set(flightId, end.latest);
      this.deliver(stateMessage(end.latest));
    }
    for (const raw of end.frees) this.passSlotMap(raw);
    this.publish();
  }

  /** Shows the game leaving flight, when that is held. */
  revealScene(): void {
    if (!this.scene) return;
    this.scene = null;
    this.deliver(
      JSON.stringify({
        type: "scene-state-changed",
        content: { inFlight: false },
      }),
    );
    this.notify();
  }

  /** Shows every held end and the held scene change. */
  revealAll(): void {
    for (const flightId of [...this.pending.keys()]) this.reveal(flightId);
    this.revealScene();
  }

  /**
   * The game time of Kerbcast's last clock sample, or `null` before one. The
   * sample is the floor of when an end happened; whoever shows the end moves it
   * later with {@link date}, from the clock the frames are released against.
   */
  private now(): number | null {
    return this.captureUt;
  }

  private hold(
    flightId: number,
    latest: CameraState | null,
    neverLive = false,
  ): Pending {
    const end: Pending = {
      flightId,
      ut: this.now(),
      neverLive,
      heldAtMs: Date.now(),
      undatable: false,
      latest,
      frees: [],
      destroyed: latest !== null && destroyed(latest),
    };
    this.pending.set(flightId, end);
    return end;
  }

  /**
   * Takes one camera's state as Kerbcast reports it and returns the state its
   * client is to see: the reported one, or the one already shown while the
   * report tells of an end.
   */
  private take(state: CameraState): CameraState {
    const flightId = state.flightId;
    const end = this.pending.get(flightId);
    const shown = this.shown.get(flightId);
    if (end) {
      end.latest = state;
      if (destroyed(state)) end.destroyed = true;
      const stillEnded =
        end.neverLive || !shown ? destroyed(state) : endsCamera(shown, state);
      if (stillEnded || end.frees.length > 0) {
        if (!shown || destroyed(state)) return shown ?? state;
        /* Still a camera, on a craft of another name: everything else it
           reports is shown, so its zoom and aim go on answering. */
        const kept = { ...state, vesselName: shown.vesselName };
        this.shown.set(flightId, kept);
        return kept;
      }
      /* The camera is back as it was shown, so there is no end left to show. */
      this.pending.delete(flightId);
      this.shown.set(flightId, state);
      return state;
    }
    if (!this.holding) {
      if (destroyed(state)) this.partGone.add(flightId);
      else this.partGone.delete(flightId);
      this.shown.set(flightId, state);
      return state;
    }
    if (!shown) {
      if (!destroyed(state)) {
        this.shown.set(flightId, state);
        return state;
      }
      /* First heard of as destroyed: it may have ended within the signal
         delay, so it is listed as a camera until its end is due. */
      this.hold(flightId, state, true);
      const live = { ...state, lifecycle: CameraLifecycle.Active };
      this.shown.set(flightId, live);
      return live;
    }
    if (endsCamera(shown, state)) {
      this.hold(flightId, state);
      if (destroyed(state)) return shown;
      const kept = { ...state, vesselName: shown.vesselName };
      this.shown.set(flightId, kept);
      return kept;
    }
    if (!destroyed(state)) this.partGone.delete(flightId);
    this.shown.set(flightId, state);
    return state;
  }

  private notePartEnd(state: CameraState): void {
    const ut = partDestroyedUt(state);
    if (ut === (this.destroyedAt.get(state.flightId) ?? null)) return;
    if (ut === null) {
      this.destroyedAt.delete(state.flightId);
      this.destroyedShownAt.delete(state.flightId);
    } else this.destroyedAt.set(state.flightId, ut);
    this.notify();
  }

  private applyState(state: CameraState, raw: string): void {
    this.actual.set(state.flightId, state);
    this.notePartEnd(state);
    this.emitActual();
    const before = this.pending.get(state.flightId);
    const shownBefore = this.shown.get(state.flightId);
    const out = this.take(state);
    const after = this.pending.get(state.flightId);
    if (out === state) this.deliver(raw);
    else if (out !== shownBefore) this.deliver(stateMessage(out));
    if ((before === undefined) !== (after === undefined)) this.publish();
  }

  private applySnapshot(cameras: readonly CameraState[]): void {
    this.actual.clear();
    for (const state of cameras) {
      this.actual.set(state.flightId, state);
      this.notePartEnd(state);
    }
    this.emitActual();
    const listed = new Set<number>();
    for (const state of cameras) {
      listed.add(state.flightId);
      this.take(state);
    }
    for (const [flightId, state] of [...this.shown]) {
      if (listed.has(flightId)) continue;
      const end = this.pending.get(flightId);
      if (end) {
        end.latest = null;
        continue;
      }
      /* A camera already shown as destroyed has no end left to hold. */
      if (!this.holding || destroyed(state)) this.shown.delete(flightId);
      else this.hold(flightId, null);
    }
    this.deliverSnapshot();
    this.publish();
  }

  private deliverSnapshot(): void {
    const cameras = [...this.shown.values()].sort(
      (a, b) => a.flightId - b.flightId,
    );
    this.deliver(
      JSON.stringify({ type: "camera-snapshot", content: { cameras } }),
    );
  }

  private applySlotMap(msg: ControlMessage, raw: string): void {
    const { mid, flightId } = (msg.content ?? {}) as {
      mid?: string;
      flightId?: number | null;
    };
    if (mid === undefined) {
      this.deliver(raw);
      return;
    }
    if (flightId != null) {
      /* The slot now carries another camera, so a release held for it has nothing left to protect. */
      for (const end of this.pending.values()) {
        end.frees = end.frees.filter((held) => slotOf(held) !== mid);
      }
      this.letGo.delete(flightId);
      this.slotOwner.set(mid, flightId);
      this.deliver(raw);
      return;
    }
    const owner = this.slotOwner.get(mid);
    if (owner === undefined || !this.holding || this.letGo.has(owner)) {
      if (owner !== undefined) this.letGo.delete(owner);
      this.slotOwner.delete(mid);
      this.deliver(raw);
      return;
    }
    /* Kerbcast released the slot of a camera this screen still shows: the
       frames held for it are still to play. */
    const shown = this.shown.get(owner);
    const end = this.pending.get(owner) ?? this.hold(owner, shown ?? null);
    end.frees.push(raw);
    this.publish();
  }

  private passSlotMap(raw: string): void {
    const mid = slotOf(raw);
    if (mid !== undefined) this.slotOwner.delete(mid);
    this.deliver(raw);
  }

  private applyScene(msg: ControlMessage, raw: string): void {
    const inFlight = (msg.content as { inFlight?: boolean } | undefined)
      ?.inFlight;
    for (const cb of [...this.sceneListeners]) cb(inFlight);
    if (inFlight === false && this.holding) {
      if (this.scene) return;
      this.scene = { ut: this.now() };
      this.notify();
      return;
    }
    if (this.scene) {
      /* Back in flight before leaving it was shown: the client never saw it leave. */
      this.scene = null;
      this.notify();
      return;
    }
    this.deliver(raw);
  }

  /**
   * Follows the game's count of loads and reverts. When it changes, the ends
   * held belong to a timeline that is gone, so they are shown at once. The
   * first count heard shows nothing.
   */
  followLoads(count: number): void {
    const changed = this.loadCount !== null && count !== this.loadCount;
    this.loadCount = count;
    if (changed) this.revealAll();
  }

  /**
   * Follows Kerbcast's clock. A capture time that steps back is a new timeline.
   * Its capture epoch is not read: a switch to a craft far away raises it too,
   * and the ends held at that switch are still on their way.
   */
  private followClock(content: { captureUt?: number | null }): void {
    const ut = content.captureUt ?? null;
    if (ut === null) return;
    const steppedBack =
      this.captureUt !== null &&
      ut < this.captureUt - BACKWARD_JUMP_SECONDS;
    this.captureUt = ut;
    if (steppedBack) this.revealAll();
  }

  private emitActual(): void {
    if (this.cameraListeners.size === 0) return;
    const cameras = [...this.actual.values()].sort(
      (a, b) => a.flightId - b.flightId,
    );
    for (const cb of [...this.cameraListeners]) cb(cameras);
  }

  private publish(): void {
    this.heldSnapshot =
      this.pending.size === 0
        ? NO_HELD
        : [...this.pending.values()].map(
            ({ flightId, ut, neverLive, heldAtMs, undatable }) => ({
              flightId,
              ut,
              neverLive,
              heldAtMs,
              undatable,
            }),
          );
    this.notify();
  }

  private notify(): void {
    for (const cb of [...this.listeners]) cb();
  }
}

function slotOf(raw: string): string | undefined {
  try {
    return (JSON.parse(raw) as { content?: { mid?: string } }).content?.mid;
  } catch {
    return undefined;
  }
}
