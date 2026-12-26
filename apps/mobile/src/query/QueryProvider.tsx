/**
 * The data layer: one TanStack QueryClient, inside SessionProvider. Every key is rooted at the
 * signed-in identity ("staff:<id>" / "client:<id>"), and every other identity's queries are dropped
 * whenever that identity changes (sign-in, sign-out, expiry, portal switch), so one person's data
 * can never be read under another's session. Studio queries run only for staff, client queries only for clients.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { MutateOptions, UseQueryOptions } from "@tanstack/react-query";
import { useSession } from "~/state/session";
import { invalidationsFor } from "./invalidation";
import { rootedKey } from "./keys";
import { placeholderIsolator } from "./placeholder";
import { dropOtherIdentities } from "./transition";
import type { Mutation } from "./invalidation";
import { shouldRetry } from "./retry";

/** Lists and reporting stay fresh this long, then refetch on focus or mount. */
const STALE_MS = 30_000;

export function useIdentityRoot(): string | null {
  const { status, identity } = useSession();
  if (!identity) return null;
  if (status === "staff") return `staff:${identity.id}`;
  if (status === "client") return `client:${identity.id}`;
  return null;
}

export const QueryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // "always": offline, a request is made and fails at once. By default TanStack holds it back
          // and sends it on reconnect, so a save would hang unexplained and then be written later,
          // with nobody asking for it. "always" also turns refetching on reconnect off unless asked.
          queries: { retry: shouldRetry, staleTime: STALE_MS, networkMode: "always", refetchOnReconnect: true },
          mutations: { retry: false, networkMode: "always" },
        },
      })
  );
  const root = useIdentityRoot();
  const previous = useRef(root);

  useEffect(() => {
    if (previous.current === root) return;
    previous.current = root;
    dropOtherIdentities(client, root);
  }, [client, root]);

  useEffect(() => {
    // Web keeps TanStack's own window focus and online handling. Native has no window focus:
    // follow AppState instead. (No NetInfo in this step: reconnect refetch on native is left to focus.)
    if (Platform.OS === "web") return;
    focusManager.setEventListener((setFocused) => {
      const subscription = AppState.addEventListener("change", (state) => setFocused(state === "active"));
      return () => subscription.remove();
    });
  }, []);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

/** No initialData: seeding a key by hand could put data under the wrong identity. */
export type StudioQueryOptions<T> = Omit<
  UseQueryOptions<T, Error, T, readonly unknown[]>,
  "queryKey" | "queryFn" | "initialData"
>;

/** The root of a query made while nobody is signed in. Never "staff:" or "client:", and disabled. */
const NO_IDENTITY = "signed-out";

/** A studio read, for staff only (see useRoleQuery). */
export function useStudioQuery<T>(key: readonly unknown[], fn: () => Promise<T>, options?: StudioQueryOptions<T>) {
  return useRoleQuery("staff", key, fn, options);
}

/** A read of the signed-in client's own records, for clients only (see useRoleQuery). */
export function useClientQuery<T>(key: readonly unknown[], fn: () => Promise<T>, options?: StudioQueryOptions<T>) {
  return useRoleQuery("client", key, fn, options);
}

/**
 * The key is prefixed with the identity root, and the read runs only for `role`. A placeholderData
 * function only ever sees a previous query under the same root.
 */
function useRoleQuery<T>(role: "staff" | "client", key: readonly unknown[], fn: () => Promise<T>, options?: StudioQueryOptions<T>) {
  const root = useIdentityRoot() ?? NO_IDENTITY;
  const allowed = root.startsWith(`${role}:`);
  // Refused at runtime too, for callers that get past the type.
  const { placeholderData, initialData: _refused, ...rest } = (options ?? {}) as StudioQueryOptions<T> & { initialData?: unknown };
  // A new function per root, so the observer never reuses a placeholder from the previous identity
  // (pinned in e2e/query.js against query-core's observer).
  const [isolate] = useState(placeholderIsolator);
  const isolated = isolate(root, placeholderData);
  return useQuery<T, Error, T, readonly unknown[]>({
    ...rest,
    queryKey: rootedKey(root, key),
    queryFn: fn,
    placeholderData: isolated,
    enabled: allowed && (options?.enabled ?? true),
  });
}

/**
 * A write by the signed-in person. On success it invalidates rootedKey(root, prefix) for every prefix the invalidation
 * map gives. A call made while another is pending (a double click) is ignored: mutate returns
 * false and mutateAsync returns null, and no second request is sent.
 *
 * `refreshOnError` names what to read again after a failure too, for a write that may have landed
 * although its answer was lost. The failure is reported at once; it does not wait for those reads.
 */
export function useStudioMutation<V, R>(
  fn: (v: V) => Promise<R>,
  toMutation: (v: V, r: R) => Mutation,
  options?: { refreshOnError?: (v: V) => Mutation }
) {
  const client = useQueryClient();
  const root = useIdentityRoot();
  const rootRef = useRef(root);
  rootRef.current = root;
  // Set synchronously, so a second call in the same tick is refused before any re-render.
  const pendingRef = useRef(false);
  // The root the pending call started under; invalidation targets that identity's cache.
  const callRootRef = useRef<string | null>(null);

  const invalidate = async (m: Mutation) => {
    const callRoot = callRootRef.current;
    if (!callRoot) return;
    await Promise.all(
      invalidationsFor(m).map((prefix) => client.invalidateQueries({ queryKey: rootedKey(callRoot, prefix) }))
    );
  };

  const mutation = useMutation<R, Error, V>({
    mutationFn: fn,
    onSuccess: (result, variables) => invalidate(toMutation(variables, result)),
    onError: (_error, variables) => {
      if (options?.refreshOnError) void invalidate(options.refreshOnError(variables));
    },
    onSettled: () => {
      pendingRef.current = false;
    },
  });
  const { mutate: run, mutateAsync: runAsync } = mutation;

  const start = useCallback((): boolean => {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    callRootRef.current = rootRef.current;
    return true;
  }, []);

  const mutate = useCallback(
    (variables: V, options?: MutateOptions<R, Error, V>): boolean => {
      if (!start()) return false;
      run(variables, options);
      return true;
    },
    [run, start]
  );

  const mutateAsync = useCallback(
    (variables: V): Promise<R> | null => (start() ? runAsync(variables) : null),
    [runAsync, start]
  );

  return { ...mutation, mutate, mutateAsync };
}
