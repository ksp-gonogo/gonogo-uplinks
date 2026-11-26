/** The name of the body a craft is about, from its `vessel.identity` body index and the body catalogue, or `undefined` where either is not known. */
export function bodyNameOf(
  parentBodyIndex: number | null | undefined,
  bodies: readonly { index: number; name?: string | null }[] | undefined,
): string | undefined {
  if (parentBodyIndex == null) return undefined;
  return bodies?.find((b) => b.index === parentBodyIndex)?.name ?? undefined;
}

/**
 * Whether the plan's heat is drawn on the map's body: the plan has runs, and
 * the body the plan flies about, which is the one its craft starts about, is the
 * body the map shows. A body not known on either side draws nothing.
 */
export function heatDrawnOn(
  planBody: string | undefined,
  mapBody: string | undefined,
  runs: number,
): boolean {
  return runs > 0 && planBody !== undefined && planBody === mapBody;
}
