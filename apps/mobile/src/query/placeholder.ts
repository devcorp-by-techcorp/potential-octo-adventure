/** The part of TanStack's previous query that placeholderData isolation needs. */
type PreviousQuery = { queryKey: readonly unknown[] } | undefined;

/**
 * Placeholder data only ever comes from a query under the same identity root. The observer keeps
 * its last query with data even after queryClient.clear(), so a bare `keepPreviousData` would show
 * the previous identity's data under the new identity's key for a frame. A function placeholder is
 * therefore applied only when the previous query's root is `root`; otherwise there is none. A plain
 * value is the caller's own constant, not cached data, and passes through.
 */
export function isolatePlaceholder<P>(root: string, placeholder: P): P {
  if (typeof placeholder !== "function") return placeholder;
  const fn = placeholder as unknown as (previousData: unknown, previousQuery: PreviousQuery) => unknown;
  const isolated = (previousData: unknown, previousQuery: PreviousQuery) =>
    previousQuery !== undefined && previousQuery.queryKey[0] === root ? fn(previousData, previousQuery) : undefined;
  return isolated as unknown as P;
}
