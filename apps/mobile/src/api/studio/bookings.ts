/**
 * Staff bookings (backend/bookings.py): the list with cursor paging (Task 1), and the planning
 * booking created from an enquiry. The create is idempotent on the backend: a booking already made
 * from the enquiry is returned, never duplicated. Task 7 adds the detail, the revision-checked
 * update (planned date, location, staff note, stage) and the words the Bookings screen shows.
 */
import { ApiError } from "~/api/client";
import type { ApiClient } from "~/api/client";
import type { BookingState } from "~/query/keys";
import { calendarLabel } from "~/data/dates";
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

export const UPCOMING_LIMIT = 5;
export const UPCOMING_PAGES = 3;

/** The soonest shoots. `complete` is false when the page cap was reached first, so there may be more. */
export interface UpcomingShoots { items: BookingSummary[]; complete: boolean }

/**
 * The next bookings planned from `from` on, soonest first, leaving out cancelled and delivered ones.
 * It follows the scheduled order until it has 5 or the list ends, and reads at most 3 pages of 100,
 * so cancelled bookings early in the order cannot empty the dashboard's panel.
 */
export async function listUpcoming(api: ApiClient, from: string): Promise<UpcomingShoots> {
  const items: BookingSummary[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < UPCOMING_PAGES; page++) {
    const { items: found, next_cursor } = await listBookings(api, { order: "scheduled", from, cursor, limit: BOOKING_LOOKUP_LIMIT });
    // A booking moved to a later date between two pages could be read twice.
    items.push(...found.filter((b) => b.state !== "cancelled" && b.state !== "delivered" && !items.some((x) => x.id === b.id)));
    if (items.length >= UPCOMING_LIMIT || !next_cursor) return { items: items.slice(0, UPCOMING_LIMIT), complete: true };
    cursor = next_cursor;
  }
  return { items, complete: false };
}

export function getBooking(api: ApiClient, id: string): Promise<BookingDetail> {
  return api.request<BookingDetail>("GET", `/api/studio/bookings/${encodeURIComponent(id)}`);
}

/**
 * bookings.py `BookingUpdate`: a planned date, a location (at most 300 characters), a staff note
 * (at most 2,000) or a stage, sent with the revision the change started from. The backend refuses a
 * stale revision and any stage move outside its transitions (409), including planning → confirmed.
 */
export interface BookingUpdate {
  expected_revision: number;
  scheduled_date?: string;
  location?: string;
  staff_note?: string;
  state?: BookingState;
}

export function updateBooking(api: ApiClient, id: string, body: BookingUpdate): Promise<BookingDetail> {
  return api.request<BookingDetail>("PATCH", `/api/studio/bookings/${encodeURIComponent(id)}`, body);
}

export const BOOKING_STATE_LABELS: Record<BookingState, string> = {
  planning: "Planning",
  confirmed: "Confirmed",
  preparation: "Preparation",
  shoot: "Shoot",
  gallery_preparation: "Selected-gallery preparation",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

/** The forward move from each stage, and the reopen (bookings.py `TRANSITIONS`, less cancel). */
export const NEXT_STATE: Partial<Record<BookingState, BookingState>> = {
  planning: "confirmed",
  confirmed: "preparation",
  preparation: "shoot",
  shoot: "gallery_preparation",
  gallery_preparation: "delivered",
  cancelled: "planning",
};

export interface StageAction { label: string; to: BookingState; primary: boolean }

/**
 * The stage actions for a booking. "Confirm booking" is a live move: the backend refuses it (409)
 * until the evidence checks exist, and its words are shown, so it starts working with no app change.
 */
export function stageActions(state: BookingState): StageAction[] {
  const actions: StageAction[] = [];
  const next = NEXT_STATE[state];
  if (next) {
    const label = state === "planning" ? "Confirm booking" : state === "cancelled" ? "Reopen to planning" : `Move to ${BOOKING_STATE_LABELS[next]}`;
    actions.push({ label, to: next, primary: true });
  }
  if (state !== "cancelled" && state !== "delivered") actions.push({ label: "Cancel booking", to: "cancelled", primary: false });
  return actions;
}

/** `BookingUpdate` field limits. */
export const LOCATION_LIMIT = 300;
export const STAFF_NOTE_LIMIT = 2000;

/** A real `YYYY-MM-DD` calendar date, checked from the string (never through `Date`). */
export function isCalendarDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = mo === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(mo) ? 30 : 31;
  // Year 0000 is not a date (Python's date.fromisoformat refuses it, so the backend does).
  return y >= 1 && mo >= 1 && mo <= 12 && d >= 1 && d <= days;
}
export const DATE_FORMAT_MESSAGE = "Enter the planned date as YYYY-MM-DD, for example 2027-06-14.";

/** The saved details a draft started from (`revision` is sent as `expected_revision`). */
export type BookingBase = Pick<BookingDetail, "scheduled_date" | "location" | "staff_note" | "revision">;
export type BookingDraft = Pick<BookingDetail, "scheduled_date" | "location" | "staff_note">;

/** The PATCH body for a draft: only the fields that changed, or null when nothing did. */
export function bookingChanges(base: BookingBase, draft: BookingDraft): BookingUpdate | null {
  const body: BookingUpdate = { expected_revision: base.revision };
  if (draft.scheduled_date !== base.scheduled_date) body.scheduled_date = draft.scheduled_date;
  if (draft.location !== base.location) body.location = draft.location;
  if (draft.staff_note !== base.staff_note) body.staff_note = draft.staff_note;
  return Object.keys(body).length === 1 ? null : body;
}

/** The saved version, in one line, for the reconcile panel. */
export function bookingSavedSummary(saved: BookingBase & { state: BookingState }): string {
  return [
    `Saved revision ${saved.revision}`, BOOKING_STATE_LABELS[saved.state], calendarLabel(saved.scheduled_date),
    saved.location || "No location", saved.staff_note ? `“${saved.staff_note}”` : "No note",
  ].join(" · ");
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

const GONE = "This booking is no longer on file.";
const SESSION_ENDED = "Your session has ended. Sign in again.";

const INVALID_LINK = "This booking link is invalid.";

/** A booking detail the backend refused to read (422: its id is not a booking id). No retry helps. */
export function bookingLinkInvalid(error: unknown): boolean {
  return error instanceof ApiError && error.kind === "invalid";
}

/**
 * What the bookings list or a booking detail that failed to load shows, beside its retry.
 * `cursorList`: the error is from the cursor-paged list, whose only 422 is a refused cursor.
 */
export function bookingsLoadMessage(error: unknown, { cursorList = false }: { cursorList?: boolean } = {}): string {
  if (error instanceof ApiError) {
    if (unreachable(error)) return UNAVAILABLE_MESSAGE;
    if (error.kind === "not_found") return GONE;
    if (error.kind === "unauthorized") return SESSION_ENDED;
    if (error.kind === "invalid") {
      return cursorList ? "This page of bookings is out of date. Start again from the first page." : INVALID_LINK;
    }
  }
  return "Bookings could not be loaded. Please try again.";
}

const INVALID_DETAILS = "Check the booking details. Use a valid calendar date and stay within the field limits.";

/** What a detail save that failed shows (a 409 shows the reconcile panel instead). Never "saved". */
export function bookingSaveMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (unreachable(error)) return UNAVAILABLE_MESSAGE;
    if (error.kind === "not_found") return GONE;
    if (error.kind === "unauthorized") return SESSION_ENDED;
    // The backend's validation words are shown as they are (client.ts joins a 422 list).
    if (error.kind === "invalid") return error.message && !BARE_STATUS.test(error.message) ? error.message : INVALID_DETAILS;
    if (error.kind === "forbidden" && error.message && !BARE_STATUS.test(error.message)) return error.message;
  }
  return "The booking details could not be saved. Please try again.";
}

/**
 * What a stage move that failed shows. A 409 is the backend's own words: the refused confirmation,
 * a move outside the transitions, or a booking changed elsewhere. Never a raw status.
 */
export function bookingMoveMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (unreachable(error)) return UNAVAILABLE_MESSAGE;
    if (error.kind === "not_found") return GONE;
    if (error.kind === "unauthorized") return SESSION_ENDED;
    if ((error.kind === "conflict" || error.kind === "forbidden") && error.message && !BARE_STATUS.test(error.message)) return error.message;
  }
  return "The booking stage could not be changed. Please try again.";
}
