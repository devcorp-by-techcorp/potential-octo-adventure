/**
 * The signed-in client's own records: bookings and enquiries the studio has shared with them
 * (backend/client_access.py), the conversation on each enquiry (backend/conversations.py) and the
 * documents shared on it (backend/documents.py).
 */
import { ApiError } from "~/api/client";
import type { ApiClient } from "~/api/client";
import type { BookingState } from "~/query/keys";
import { UNAVAILABLE_MESSAGE, query, unreachable } from "~/api/studio/enquiries";

/** client_access.py `ClientBooking`. */
export interface MyBooking {
  id: string;
  enquiry_id: string;
  reference: string;
  event_type: string;
  /** `YYYY-MM-DD`. */
  scheduled_date: string;
  location: string;
  state: BookingState;
  /** ISO 8601, UTC. */
  updated_at: string;
}

/** The fields of client_access.py `ClientEnquiry` the app shows. */
export interface MyEnquiry {
  id: string;
  reference: string;
  event_type: string;
  /** `YYYY-MM-DD`. */
  preferred_date: string;
  venue: string;
  created_at: string;
}

/** conversations.py `Message`; `sequence` counts from 1 with no gaps. */
export interface Message {
  id: string;
  sequence: number;
  sender_scope: "studio" | "client";
  text: string;
  created_at: string;
}

/** documents.py `public`, as a client gets it: one published version of a document. */
export interface MyDocument {
  id: string;
  document_id: string;
  title: string;
  filename: string;
  content_type: "application/pdf" | "image/png" | "image/jpeg";
  /** Bytes. */
  size: number;
  /** Counts from 1 for each document. */
  version: number;
  sequence: number;
  created_at: string;
}

interface MessagePage {
  items: Message[];
  next_cursor: number | null;
  latest_sequence: number;
  read_sequence: number;
  unread_count: number;
}

export interface Conversation { messages: Message[]; hasEarlier: boolean; latest: number; unread: number }

/** The largest page either endpoint gives. */
export const PAGE = 100;
/** conversations.py `MessageBody.text`. */
export const MESSAGE_LIMIT = 2000;

export function listMyBookings(api: ApiClient): Promise<MyBooking[]> {
  return api.request<MyBooking[]>("GET", "/api/client/bookings");
}

/** The newest 100, as the bookings list. */
export async function listMyEnquiries(api: ApiClient): Promise<MyEnquiry[]> {
  return (await api.request<{ items: MyEnquiry[] }>("GET", `/api/client/enquiries${query({ limit: PAGE })}`)).items;
}

const conversationPath = (enquiryId: string) => `/api/client/enquiries/${encodeURIComponent(enquiryId)}/conversation`;

/** The newest `count` messages, oldest first. The endpoint pages forwards, so a long conversation is entered part-way. */
export async function getConversation(api: ApiClient, enquiryId: string, count: number = PAGE): Promise<Conversation> {
  const read = (after: number) => api.request<MessagePage>("GET", `${conversationPath(enquiryId)}${query({ after, limit: PAGE })}`);
  const first = await read(0);
  const start = Math.max(0, first.latest_sequence - count);
  let page = first;
  let messages = first.items.filter((m) => m.sequence > start);
  if (start > 0) { page = await read(start); messages = page.items; }
  while (page.next_cursor !== null) {
    page = await read(page.next_cursor);
    messages = [...messages, ...page.items];
  }
  return { messages, hasEarlier: start > 0, latest: messages.length ? messages[messages.length - 1].sequence : 0, unread: page.unread_count };
}

/** `id` is reused when the same words are sent again, so a resend never makes a second message. */
export function sendMessage(api: ApiClient, enquiryId: string, message: { id: string; text: string }): Promise<Message> {
  return api.request<Message>("POST", `${conversationPath(enquiryId)}/messages`, message);
}

export function markRead(api: ApiClient, enquiryId: string, sequence: number): Promise<{ read_sequence: number }> {
  return api.request<{ read_sequence: number }>("POST", `${conversationPath(enquiryId)}/read`, { sequence });
}

const documentsPath = (enquiryId: string) => `/api/client/enquiries/${encodeURIComponent(enquiryId)}/documents`;

/** Every version the studio has shared on an enquiry, newest first. */
export async function listMyDocuments(api: ApiClient, enquiryId: string): Promise<MyDocument[]> {
  const all: MyDocument[] = [];
  let after: number | null = 0;
  while (after !== null) {
    const page: { items: MyDocument[]; next_cursor: number | null } = await api.request("GET", `${documentsPath(enquiryId)}${query({ after, limit: PAGE })}`);
    all.push(...page.items);
    after = page.next_cursor;
  }
  return all.reverse();
}

export const documentDownloadPath = (enquiryId: string, versionId: string) => `${documentsPath(enquiryId)}/${encodeURIComponent(versionId)}/download`;

/** "PDF · 382 KB". */
export function documentKind(d: Pick<MyDocument, "content_type" | "size">): string {
  const kind = { "application/pdf": "PDF", "image/png": "PNG image", "image/jpeg": "JPEG image" }[d.content_type];
  const kb = Math.max(1, Math.round(d.size / 1024));
  return `${kind} · ${kb < 1024 ? `${kb} KB` : `${(d.size / 1048576).toFixed(1)} MB`}`;
}

/** A download that did not finish. `status` is the server's, or 0 when it was not reached. */
export function downloadFailedMessage(status: number): string {
  if (status === 401) return "Your session has ended. Sign in again.";
  if (status === 404) return "The studio no longer shares this document with your account.";
  return "This document could not be downloaded. Please try again, or message the studio.";
}

/**
 * The booking the home screen leads with: the soonest one still to come, else the latest under way,
 * else the latest delivered. A cancelled booking never leads.
 */
export function leadBooking(bookings: MyBooking[], today: string): MyBooking | null {
  const byDate = bookings.filter((b) => b.state !== "cancelled").sort((a, b) => (a.scheduled_date < b.scheduled_date ? -1 : a.scheduled_date > b.scheduled_date ? 1 : 0));
  const open = byDate.filter((b) => b.state !== "delivered");
  return open.find((b) => b.scheduled_date >= today) ?? open[open.length - 1] ?? byDate[byDate.length - 1] ?? null;
}

/** Enquiries no booking has been made from yet. */
export function awaitingEnquiries(enquiries: MyEnquiry[], bookings: MyBooking[]): MyEnquiry[] {
  const booked = new Set(bookings.map((b) => b.enquiry_id));
  return enquiries.filter((e) => !booked.has(e.id));
}

/** What a client screen shows when its records could not load, beside its retry. Never a raw status. */
export function portalLoadMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (unreachable(error)) return UNAVAILABLE_MESSAGE;
    if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
    if (error.kind === "not_found") return "The studio no longer shares this with your account.";
  }
  return "This could not be loaded. Please try again.";
}

/** A failed send. The message may still have arrived, so this never says that it did not. */
export function sendFailedMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
    if (error.kind === "not_found") return "The studio no longer shares this conversation with your account.";
    if (error.kind === "invalid") return `Your message could not be sent. It can be up to ${MESSAGE_LIMIT} characters.`;
  }
  return "We couldn’t confirm that your message was sent. Your words are still here: send them again and the studio will only get them once.";
}
