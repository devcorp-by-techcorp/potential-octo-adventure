/**
 * The data layer: one TanStack QueryClient, inside SessionProvider. Every key is rooted at the
 * signed-in identity ("staff:<id>" / "client:<id>"), and the whole cache is cleared whenever that
 * identity changes (sign-in, sign-out, expiry, portal switch), so one person's data can never be
 * read under another's session. Studio queries run only while the session status is "staff".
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
          queries: { retry: shouldRetry, staleTime: STALE_MS },
          mutations: { retry: false },
        },
      })
  );
  const root = useIdentityRoot();
  const previous = useRef(root);

  useEffect(() => {
    if (previous.current === root) return;
    previous.current = root;
    client.clear();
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

export type StudioQueryOptions<T> = Omit<UseQueryOptions<T, Error, T, readonly unknown[]>, "queryKey" | "queryFn">;

/** A studio read: the key is prefixed with the identity root, and runs only for staff. */
export function useStudioQuery<T>(key: readonly unknown[], fn: () => Promise<T>, options?: StudioQueryOptions<T>) {
  const root = useIdentityRoot();
  const staff = root !== null && root.startsWith("staff:");
  return useQuery<T, Error, T, readonly unknown[]>({
    ...options,
    queryKey: [root, ...key],
    queryFn: fn,
    enabled: staff && (options?.enabled ?? true),
  });
}

/**
 * A studio write. On success it invalidates [root, ...prefix] for every prefix the invalidation
 * map gives. A call made while another is pending (a double click) is ignored: mutate returns
 * false and mutateAsync returns null, and no second request is sent.
 */
export function useStudioMutation<V, R>(fn: (v: V) => Promise<R>, toMutation: (v: V, r: R) => Mutation) {
  const client = useQueryClient();
  const root = useIdentityRoot();
  const rootRef = useRef(root);
  rootRef.current = root;
  // Set synchronously, so a second call in the same tick is refused before any re-render.
  const pendingRef = useRef(false);
  // The root the pending call started under; invalidation targets that identity's cache.
  const callRootRef = useRef<string | null>(null);

  const mutation = useMutation<R, Error, V>({
    mutationFn: fn,
    onSuccess: async (result, variables) => {
      const callRoot = callRootRef.current;
      if (!callRoot) return;
      await Promise.all(
        invalidationsFor(toMutation(variables, result)).map((prefix) =>
          client.invalidateQueries({ queryKey: [callRoot, ...prefix] })
        )
      );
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
