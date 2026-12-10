/**
 * Staff bookings (backend/bookings.py): the list with cursor paging (Task 1), and the planning
 * booking created from an enquiry. The create is idempotent on the backend: a booking already made
 * from the enquiry is returned, never duplicated. Task 7 adds the detail and the update.
 */
import { ApiError } from "~/api/client";
import type { ApiClient } from "~/api/client";
import type { BookingState } from "~/query/keys";
import { query, unreachable, UNAVAILABLE_MESSAGE } from "./enquiries";

/** bookings.py `BookingSummary`. */
export interface BookingSummary {
  id: string;
  source_enquiry_id: string;
  reference: string;
  client_name: string;
  event_type: string;
  /** `YYYY-MM-DD`; shown by reformatting the string, never through `Date`. */
  scheduled_date: string;
  state: BookingState;
  revision: number;
  /** ISO 8601, UTC. */
  created_at: string;
  updated_at: string;
}

/** One entry of a booking's state history, as `create_booking` and `update_booking` write it. */
export interface BookingEvent {
  from: BookingState | null;
  to: BookingState;
  actor_id: string;
  /** ISO 8601, UTC. */
  at: string;
}

/** bookings.py `BookingDetail`. */
export interface BookingDetail extends BookingSummary {
  location: string;
  staff_note: string;
  history: BookingEvent[];
}

/** bookings.py `BookingPage`. A cursor is tied to the state, order and `from` it was issued for. */
export interface BookingPage {
  items: BookingSummary[];
  next_cursor: string | null;
}

export interface BookingListParams {
  state?: BookingState;
  order?: "updated" | "scheduled";
  /** `YYYY-MM-DD`; only with `order: "scheduled"`. */
  from?: string;
  cursor?: string;
  limit?: number;
}

/** The backend's largest page (`list_bookings` limit le=100): the enquiry detail's lookup page. */
export const BOOKING_LOOKUP_LIMIT = 100;

export function listBookings(api: ApiClient, { state, order, from, cursor, limit }: BookingListParams): Promise<BookingPage> {
  return api.request<BookingPage>("GET", `/api/studio/bookings${query({ state, order, from, cursor, limit })}`);
}

/** Creates the planning booking for an enquiry, or returns the one already made from it. */
export function createBooking(api: ApiClient, enquiryId: string): Promise<BookingDetail> {
  return api.request<BookingDetail>("POST", `/api/studio/enquiries/${encodeURIComponent(enquiryId)}/booking`, {});
}

/** The booking made from an enquiry, if this page holds it. */
export function bookingForEnquiry(page: BookingPage | undefined, enquiryId: string): BookingSummary | null {
  return page?.items.find((b) => b.source_enquiry_id === enquiryId) ?? null;
}

/** client.ts's fallback when an error body has no usable detail. */
const BARE_STATUS = /^Request failed \(\d+\)$/;

/**
 * What a create that failed shows. Never a raw status. A 409 from the create is a transaction that
 * lost a race; its words ("Access changed…") are not about bookings, so it asks for a retry, which
 * returns the booking if one was made.
 */
export function createBookingMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (unreachable(error)) return UNAVAILABLE_MESSAGE;
    if (error.kind === "not_found") return "This enquiry is no longer on file.";
    if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
    if (error.kind === "forbidden" && error.message && !BARE_STATUS.test(error.message)) return error.message;
  }
  return "The planning booking could not be created. Please try again.";
}

/** What the enquiry detail shows when its booking lookup could not load. */
export function bookingLookupMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (unreachable(error)) return UNAVAILABLE_MESSAGE;
    if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
  }
  return "Bookings could not be checked. Please try again.";
}
