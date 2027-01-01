import type { NetworkDefinition } from "@ksp-gonogo/kerbcast";

/**
 * Which camera networks have been deleted while this screen was watching, by
 * the camera each ran as. Useful for telling a deleted network from one that
 * cannot be seen just now. Used by the Kerbcast data source.
 *
 * A network counts as deleted only when one whole list names it and a later
 * whole list from the same connection does not. A list the game cannot yet
 * change (a scene loading, or no scene with cameras) and a new connection both
 * forget what was listed, so a load or a restart deletes nothing. A list cut
 * short to fit its message is not read.
 */
export class DeletedNetworks {
  /* The camera of each listed network, by network id. */
  private readonly listed = new Map<string, number>();
  private readonly deleted = new Map<string, number>();
  private readonly listeners = new Set<() => void>();

  /** Takes a list of the networks: `editable` and `omitted` are what Kerbcast said of it. */
  note(definitions: readonly NetworkDefinition[], editable: boolean | null, omitted: number): void {
    if (editable === false) {
      this.listed.clear();
      return;
    }
    if (editable !== true || omitted > 0) return;
    const present = new Set(definitions.map((d) => d.networkId));
    let changed = false;
    for (const [networkId, flightId] of this.listed) {
      if (present.has(networkId)) continue;
      this.listed.delete(networkId);
      this.deleted.set(networkId, flightId);
      changed = true;
    }
    for (const { networkId, flightId } of definitions) {
      if (this.deleted.delete(networkId)) changed = true;
      if (flightId !== undefined) this.listed.set(networkId, flightId);
    }
    if (changed) for (const listener of [...this.listeners]) listener();
  }

  /** Forgets what was listed, for a new connection. What is already deleted stays so until it is listed again. */
  forgetListed(): void {
    this.listed.clear();
  }

  /** Whether the network that ran as camera `flightId` has been deleted. */
  has = (flightId: number): boolean => [...this.deleted.values()].includes(flightId);

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}
