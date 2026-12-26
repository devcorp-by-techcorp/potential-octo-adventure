/**
 * Luma, the public assistant: `POST /api/luma/chat` (backend/entry.py `chat`). No sign-in is needed.
 * The server holds each assistant's instructions, checks every reply against the studio's policy and
 * keeps the conversation; the app sends one message at a time and never holds an AI provider key.
 */
import { ApiError } from "./client";
import type { ApiClient } from "./client";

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
/** The server may ask its AI provider up to four times, 15 seconds each. */
export const LUMA_TIMEOUT_MS = 75_000;

export const LUMA_EXPIRED_MESSAGE = "Your previous conversation has expired. Send your message again to start a new one.";
export const LUMA_UNREACHABLE_MESSAGE = "We couldn't reach Luma. Please try again.";
const BARE_STATUS = /^Request failed \(\d+\)$/;

export async function askLuma(api: ApiClient, surface: LumaSurface, message: string, sessionId: string | null): Promise<LumaAnswer> {
  const answer = await api.request<LumaAnswer>(
    "POST", "/api/luma/chat", { surface, message, session_id: sessionId }, { timeoutMs: LUMA_TIMEOUT_MS },
  );
  if (typeof answer?.reply !== "string" || !answer.reply.trim() || typeof answer.session_id !== "string") {
    throw new ApiError(0, "unavailable", LUMA_UNREACHABLE_MESSAGE);
  }
  return { session_id: answer.session_id, reply: answer.reply, draft: answer.draft ?? {} };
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
