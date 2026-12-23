import { ApiError } from "~/api/client";

/**
 * Only a temporarily unavailable server (network error, abort, timeout or 503) is retried, at most twice.
 * 401, 403, 404, 409 and 422 never are: each is a real answer.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  return error instanceof ApiError && error.kind === "unavailable" && failureCount < 2;
}
