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

/** Returns the isolated placeholder for a root; see placeholderIsolator. */
export type PlaceholderIsolator = <P>(root: string, placeholder: P) => P;

/**
 * The memoised re-wrap that useStudioQuery keeps, one per hook instance. TanStack's observer
 * reuses its previous placeholder result, without calling the function again, whenever
 * `placeholderData` is the same function object as last time (query-core 5.59
 * `queryObserver.js:283`). So each root must get its own wrapped function: the cache is keyed by
 * root, and an entry is reused only while the caller's placeholder is the same object. A plain
 * value passes through.
 */
export function placeholderIsolator(): PlaceholderIsolator {
  const cache = new Map<string, { source: unknown; isolated: unknown }>();
  return <P,>(root: string, placeholder: P): P => {
    if (typeof placeholder !== "function") return placeholder;
    const hit = cache.get(root);
    if (hit && hit.source === placeholder) return hit.isolated as P;
    const isolated = isolatePlaceholder(root, placeholder);
    cache.set(root, { source: placeholder, isolated });
    return isolated;
  };
}
