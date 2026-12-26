import type { Mode } from "./credentialTypes";

export type ApiErrorKind = "unauthorized" | "forbidden" | "not_found" | "conflict" | "invalid" | "rate_limited" | "unavailable" | "other";

export class ApiError extends Error {
  status: number;
  kind: ApiErrorKind;
  constructor(status: number, kind: ApiErrorKind, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.kind = kind;
  }
}

export function kindFor(status: number): ApiErrorKind {
  switch (status) {
    case 401: return "unauthorized";
    case 403: return "forbidden";
    case 404: return "not_found";
    case 409: return "conflict";
    case 422: return "invalid";
    case 429: return "rate_limited";
    case 503: return "unavailable";
    default: return "other";
  }
}

/** A FastAPI 422 list: each `msg` without pydantic's "Value error, " prefix, as sentences. */
function validationMessage(detail: unknown[]): string {
  return detail
    .map((item) => (item && typeof (item as { msg?: unknown }).msg === "string" ? (item as { msg: string }).msg : ""))
    .map((msg) => msg.replace(/^Value error, /, "").trim())
    .filter((msg) => msg.length > 0)
    .map((msg) => (/[.!?]$/.test(msg) ? msg : msg + "."))
    .join(" ");
}

export interface RequestOptions {
  /** A 401 still throws, but neither calls onUnauthorized nor arms the one-shot guard (sign-in requests). */
  skipUnauthorized?: boolean;
  /** Aborting rejects the request as "unavailable", ahead of the client's own deadline. */
  signal?: AbortSignal;
  /** How long this request may take, where the client's own limit is too short. */
  timeoutMs?: number;
}

export interface ApiClient {
  request<T>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  /** The address and sign-in headers of a file, for the platform's own downloader (saveFile). */
  file(path: string): { url: string; headers: Record<string, string> };
  /**
   * Marks a new session: called once a sign-in, sign-out or restore has settled who is signed in, just
   * before the app learns of it. It clears the one-shot guard on onUnauthorized, and a 401 for a
   * request sent before the call no longer calls onUnauthorized.
   */
  resetUnauthorized(): void;
}

export interface ApiClientDeps {
  base: string;
  mode: Mode;
  fetch: typeof fetch;
  getToken(): string | null;
  getCsrf(): string | null;
  /**
   * The current session was refused (401). Called at most once until resetUnauthorized, and never for
   * a request sent before it: that 401 is about an earlier session, and only rejects the request.
   */
  onUnauthorized(message: string): void;
  /** How long one request may take, its body included; REQUEST_TIMEOUT_MS unless given. */
  timeoutMs?: number;
}

/**
 * A request that has not finished by now is given up as "unavailable". A write given up this way may
 * still have reached the server, so nothing here or on screen may say that it was not sent; every
 * write is safe to send again (the same request id, a revision check, or an idempotent change).
 */
export const REQUEST_TIMEOUT_MS = 20_000;

export function createApiClient(deps: ApiClientDeps): ApiClient {
  let unauthorizedFired = false;
  /** How many times resetUnauthorized has been called; a request belongs to the count it started under. */
  let sessionCount = 0;

  /**
   * The exchange, ended early by the deadline or by the caller's own signal. The race ends it even
   * where a runtime does not stop a body read on abort. AbortSignal.any and AbortSignal.timeout are
   * not used: React Native 0.74 may lack them.
   */
  async function request<T>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    const caller = options?.signal;
    if (caller?.aborted) throw new ApiError(0, "unavailable", "Could not reach the server");
    const controller = new AbortController();
    let stop = () => {};
    const stopped = new Promise<never>((_, reject) => {
      stop = () => {
        reject(new ApiError(0, "unavailable", "Could not reach the server"));
        controller.abort();
      };
    });
    const timer = setTimeout(stop, options?.timeoutMs ?? deps.timeoutMs ?? REQUEST_TIMEOUT_MS);
    caller?.addEventListener("abort", stop);
    try {
      return await Promise.race([exchange<T>(method, path, body, options, controller.signal), stopped]);
    } finally {
      clearTimeout(timer);
      caller?.removeEventListener("abort", stop);
    }
  }

  async function exchange<T>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body: unknown, options: RequestOptions | undefined, signal: AbortSignal): Promise<T> {
    const sentUnder = sessionCount;
    const headers: Record<string, string> = { Accept: "application/json" };
    const init: RequestInit = { method, headers, signal };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    if (deps.mode === "cookie") {
      init.credentials = "include";
      const csrf = deps.getCsrf();
      if (method !== "GET" && csrf) headers["X-CSRF-Token"] = csrf;
    } else {
      const token = deps.getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    let response: Response;
    try {
      response = await deps.fetch(deps.base + path, init);
    } catch {
      throw new ApiError(0, "unavailable", "Could not reach the server");
    }

    if (!response.ok) {
      let detail = "";
      try {
        const data = JSON.parse(await response.text());
        if (data && typeof data.detail === "string") detail = data.detail;
        else if (data && Array.isArray(data.detail)) detail = validationMessage(data.detail);
      } catch {
        // non-JSON error body
      }
      // Given up while this was being read: a late 401 must not sign anyone out.
      if (signal.aborted) throw new ApiError(0, "unavailable", "Could not reach the server");
      const kind = kindFor(response.status);
      const message = detail || `Request failed (${response.status})`;
      if (kind === "unauthorized" && !options?.skipUnauthorized && sentUnder === sessionCount && !unauthorizedFired) {
        unauthorizedFired = true;
        deps.onUnauthorized(message);
      }
      throw new ApiError(response.status, kind, message);
    }

    if (response.status === 204) return undefined as T;
    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new ApiError(0, "unavailable", "Could not reach the server"); // includes an abort mid-body
    }
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      // Such as a proxy's own page. A write may have been saved, so the message must not deny it.
      throw new ApiError(0, "unavailable", "The server's reply could not be read");
    }
  }

  return {
    request,
    file(path) {
      const token = deps.mode === "bearer" ? deps.getToken() : null;
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      return { url: deps.base + path, headers };
    },
    resetUnauthorized() {
      unauthorizedFired = false;
      sessionCount += 1;
    },
  };
}
