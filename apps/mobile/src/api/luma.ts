/**
 * Luma, the public assistant: `POST /api/luma/chat` (backend/entry.py `chat`). No sign-in is needed.
 * The server holds each assistant's instructions, checks every reply against the studio's policy and
 * keeps the conversation; the app sends one message at a time. The reply is streamed
 * in sentences the server has already checked.
 */
import { ApiError, kindFor } from "./client";

/** Two separate assistants. A conversation started with one is refused by the other. */
export type LumaSurface = "studio" | "kids";

/** Facts the visitor gave the studio's Luma, for the enquiry form. Always empty for Kids. */
export interface LumaDraft {
  name?: string;
  email?: string;
  phone?: string;
  venue?: string;
  message?: string;
  /** `YYYY-MM-DD`. */
  preferred_date?: string;
  event_type?: string;
  collection?: string;
}

export interface LumaAnswer {
  session_id: string;
  reply: string;
  draft: LumaDraft;
}

/** entry.py `ChatRequest`. */
export const LUMA_MESSAGE_LIMIT = 2000;
/** The server may ask its provider up to four times, 15 seconds each. */
export const LUMA_TIMEOUT_MS = 75_000;

export const LUMA_EXPIRED_MESSAGE = "Your previous conversation has expired. Send your message again to start a new one.";
export const LUMA_UNREACHABLE_MESSAGE = "We couldn't reach Luma. Please try again.";
const BARE_STATUS = /^Request failed \(\d+\)$/;

const UNREACHABLE = () => new ApiError(0, "unavailable", "Could not reach the server");

type LumaEvent = { type: "delta"; text: string } | ({ type: "done" } & LumaAnswer) | { type: "error"; status: number; detail: string };

/** The whole events in a stream's text from `start`, and where the next one begins. */
export function readLumaEvents(text: string, start: number): { events: LumaEvent[]; next: number } {
  const events: LumaEvent[] = [];
  let next = start;
  for (let end = text.indexOf("\n\n", next); end >= 0; end = text.indexOf("\n\n", next)) {
    events.push(JSON.parse(text.slice(next + "data: ".length, end)) as LumaEvent);
    next = end + 2;
  }
  return { events, next };
}

function checked(answer: Partial<LumaAnswer> | null): LumaAnswer {
  if (typeof answer?.reply !== "string" || !answer.reply.trim() || typeof answer.session_id !== "string") {
    throw new ApiError(0, "unavailable", LUMA_UNREACHABLE_MESSAGE);
  }
  return { session_id: answer.session_id, reply: answer.reply, draft: answer.draft ?? {} };
}

export interface LumaQuestion {
  base: string;
  surface: LumaSurface;
  message: string;
  sessionId: string | null;
  /** Gets each new part of the reply. The answer returned at the end replaces them. */
  onText: (part: string) => void;
  signal?: AbortSignal;
}

/**
 * XMLHttpRequest, not the app's fetch client: React Native's fetch only gives a reply once it is
 * whole. The chat needs no sign-in, so none is sent.
 */
export function askLuma({ base, surface, message, sessionId, onText, signal }: LumaQuestion): Promise<LumaAnswer> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let read = 0;
    const settle = (act: () => void) => {
      try { act(); } catch (e) { reject(e instanceof ApiError ? e : UNREACHABLE()); }
    };
    const readEvents = () => {
      const { events, next } = readLumaEvents(xhr.responseText, read);
      read = next;
      for (const event of events) {
        if (event.type === "delta") onText(event.text);
        else if (event.type === "error") throw new ApiError(event.status, kindFor(event.status), event.detail);
        else resolve(checked(event));
      }
    };
    const streamed = () => xhr.status === 200 && /^text\/event-stream/.test(xhr.getResponseHeader("Content-Type") ?? "");
    xhr.open("POST", `${base}/api/luma/chat`);
    xhr.setRequestHeader("Accept", "text/event-stream");
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.timeout = LUMA_TIMEOUT_MS;
    xhr.onprogress = () => { if (streamed()) settle(readEvents); };
    xhr.onload = () => settle(() => {
      if (streamed()) {
        readEvents();
        throw UNREACHABLE(); // Ended without an answer. After one, this changes nothing.
      }
      const data = JSON.parse(xhr.responseText || "null");
      if (xhr.status === 200) resolve(checked(data));
      else throw new ApiError(xhr.status, kindFor(xhr.status), typeof data?.detail === "string" ? data.detail : "");
    });
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(UNREACHABLE());
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(JSON.stringify({ surface, message, session_id: sessionId }));
  });
}

export const lumaExpired = (error: unknown): boolean => error instanceof ApiError && error.kind === "not_found";

/** What the chat shows for a failed message: the server's own words where it wrote some, never a raw status. */
export function lumaErrorMessage(error: unknown): string {
  if (lumaExpired(error)) return LUMA_EXPIRED_MESSAGE;
  if (error instanceof ApiError && [409, 429, 503].includes(error.status) && error.message && !BARE_STATUS.test(error.message)) {
    return error.message;
  }
  return LUMA_UNREACHABLE_MESSAGE;
}
