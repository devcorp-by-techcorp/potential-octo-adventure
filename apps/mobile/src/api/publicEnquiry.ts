/**
 * The public enquiry: `POST /api/bookings` (backend/entry.py `book`). No session is needed, so it
 * works signed out on web and native. The backend's lists win: event types are entry.py's
 * `EventType`, and the app's collection names map to its `Collection` values.
 */
import { ApiError } from "~/api/client";
import type { ApiClient } from "~/api/client";

export type EventType = "Wedding" | "Editorial" | "Family" | "Portrait" | "Brand / Commercial" | "Other";
export const EVENT_TYPES: readonly EventType[] = ["Wedding", "Editorial", "Family", "Portrait", "Brand / Commercial", "Other"];

export type CollectionChoice = "Essentials" | "Signature" | "Atelier" | "Not sure yet";
export const COLLECTION_CHOICES: readonly CollectionChoice[] = ["Essentials", "Signature", "Atelier", "Not sure yet"];
export type CollectionValue = "essentials" | "signature" | "atelier" | "undecided";

const COLLECTION_VALUES: Record<CollectionChoice, CollectionValue> = {
  Essentials: "essentials",
  Signature: "signature",
  Atelier: "atelier",
  "Not sure yet": "undecided",
};

export function collectionValue(c: CollectionChoice): CollectionValue {
  return COLLECTION_VALUES[c];
}

/** Exactly the body entry.py's `BookingRequest` takes (no Luma session from this sheet). */
export interface EnquirySubmission {
  request_id: string;
  name: string;
  email: string;
  phone: string;
  /** "Illuminate Kids" comes only from the Kids form (kidsEnquiry.ts). */
  event_type: EventType | "Illuminate Kids";
  preferred_date: string;
  collection: CollectionValue;
  venue: string;
  message: string;
  consent: true;
}

/** The backend's field limits (entry.py `BookingDetails`). */
export const ENQUIRY_LIMITS = { name: 120, email: 254, phone: 40, venue: 250, message: 2000 } as const;

export interface EnquiryForm {
  name: string;
  email: string;
  phone: string;
  eventType: EventType;
  /** `YYYY-MM-DD`. */
  date: string;
  collection: CollectionChoice;
  venue: string;
  message: string;
}

/** Consent is part of the type: a submission can only be built once it has been given. */
export function buildSubmission(form: EnquiryForm, requestId: string): EnquirySubmission {
  return {
    request_id: requestId,
    name: form.name.trim(),
    email: form.email.trim(),
    phone: form.phone.trim(),
    event_type: form.eventType,
    preferred_date: form.date,
    collection: collectionValue(form.collection),
    venue: form.venue.trim(),
    message: form.message.trim(),
    consent: true,
  };
}

/**
 * A v4 UUID for `request_id`: one per filled form, reused on every retry so a resend never makes a
 * duplicate. Not a secret, so a fallback without `crypto` (older native runtimes) is acceptable.
 */
export function newRequestId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface EnquiryReceipt {
  reference: string;
  booking_state: string;
}

export function submitEnquiry(api: ApiClient, body: EnquirySubmission): Promise<EnquiryReceipt> {
  return api.request<EnquiryReceipt>("POST", "/api/bookings", body);
}

export const UNAVAILABLE_MESSAGE = "The studio is temporarily unavailable. Please try again.";
/** entry.py's limiter message, shown whatever the 429 body holds. */
export const RATE_LIMITED_MESSAGE = "Please wait a minute before trying again.";
/** A 409: this request_id was already used with other details. The form stays filled and the
 * next send carries a new id, so the backend's "Reopen the form" no longer fits. */
export const RESEND_MESSAGE = "This enquiry was already received. Send again to make a new one.";
const GENERIC_MESSAGE = "Your request could not be sent. Please try again, or email the studio.";
/** client.ts's fallback when an error body has no usable detail. */
const BARE_STATUS = /^Request failed \(\d+\)$/;

/**
 * What the sheet shows for a failed send: the backend's field messages (422), the rate-limit
 * message (429), the resend copy (409), and a retryable message when the studio cannot be
 * reached, including a proxy's 502 or 504. Never a raw status.
 */
export function enquiryErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return GENERIC_MESSAGE;
  if (error.kind === "unavailable" || error.status === 502 || error.status === 504) return UNAVAILABLE_MESSAGE;
  if (error.kind === "rate_limited") return RATE_LIMITED_MESSAGE;
  if (error.kind === "conflict") return RESEND_MESSAGE;
  if (error.kind === "invalid" && error.message && !BARE_STATUS.test(error.message)) return error.message;
  return GENERIC_MESSAGE;
}
