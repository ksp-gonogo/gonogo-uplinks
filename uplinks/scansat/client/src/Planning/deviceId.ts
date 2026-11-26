/**
 * The device id every Uplink computes for one SCANsat module, by part, module
 * class and the module's place among that class on the part: the scanner rows
 * are the part's SCANsat modules in module order.
 */
export const scannerDevice = (partId: string, ordinal: number): string =>
  `device:${partId}:SCANsat:${ordinal}`;

/** The device id of each scanner of a craft, in the craft's own order of scanners. */
export function scannerDevices(
  scanners: readonly { partId: string }[],
): string[] {
  const seen = new Map<string, number>();
  return scanners.map((s) => {
    const n = seen.get(s.partId) ?? 0;
    seen.set(s.partId, n + 1);
    return scannerDevice(s.partId, n);
  });
}
