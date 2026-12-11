import type { QueryClient } from "@tanstack/react-query";

/**
 * What changes in the cache when the signed-in identity changes (sign-in, sign-out, expiry,
 * portal switch). Every query belonging to any other identity is removed, so nothing of one
 * person can be read under another's session. The new identity's own queries are kept: a screen
 * mounted during session restore has usually started its first fetch before this runs (React runs
 * a child's effects before its parent's), and removing that query would cancel it and leave the
 * screen loading. Mutation results are dropped wholesale, since they are not rooted.
 */
export function dropOtherIdentities(client: QueryClient, root: string | null): void {
  const cache = client.getQueryCache();
  for (const query of cache.findAll()) {
    if (root === null || query.queryKey[0] !== root) cache.remove(query);
  }
  client.getMutationCache().clear();
}
