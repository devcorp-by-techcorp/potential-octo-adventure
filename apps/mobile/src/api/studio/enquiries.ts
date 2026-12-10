/**
 * Staff enquiries (backend/studio_enquiries.py): the inbox list with cursor paging, the detail and
 * the revision-checked triage update. A cursor is tied to the status filter it was issued for, so
 * a caller that changes the filter starts again without one.
 */
import { ApiError } from "~/api/client";
import type { ApiClient } from "~/api/client";
import type { TriageStatus } from "~/query/keys";

/**
 * studio_enquiries.py `EnquirySummary`. The revision field is `studio_revision`. A stored status
 * outside the triage values is returned as stored (owner decision, 10 December), so reads type it
 * as text; writes still send a `TriageStatus`.
 */
export interface EnquirySummary {
  id: string;
  reference: string;
  name: string;
  event_type: string;
  /** `YYYY-MM-DD`; shown by reformatting the string, never through `Date`. */
  preferred_date: string;
  collection: string;
  /** ISO 8601, UTC. */
  created_at: string;
  studio_status: string;
  studio_revision: number;
}

/** studio_enquiries.py `EnquiryDetail`. */
export interface EnquiryDetail extends EnquirySummary {
  email: string;
  phone: string;
  venue: string;
  message: string;
  consent: boolean;
  state: "awaiting_studio_confirmation";
  studio_note: string;
  studio_updated_at: string | null;
  studio_updated_by: string | null;
}

/** studio_enquiries.py `EnquiryPage`. */
export interface EnquiryPage {
  items: EnquirySummary[];
  next_cursor: string | null;
}

/** studio_enquiries.py `TriageUpdate`: a status or a note (at most 2,000 characters), or both. */
export interface TriageUpdate {
  expected_revision: number;
  studio_status?: TriageStatus;
  studio_note?: string;
}

/** A query string from the given parameters, leaving out any that are not set. */
export function query(params: Record<string, string | number | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

export function listEnquiries(api: ApiClient, { status, cursor, limit }: { status?: TriageStatus; cursor?: string; limit?: number }): Promise<EnquiryPage> {
  return api.request<EnquiryPage>("GET", `/api/studio/enquiries${query({ status, cursor, limit })}`);
}

export function getEnquiry(api: ApiClient, id: string): Promise<EnquiryDetail> {
  return api.request<EnquiryDetail>("GET", `/api/studio/enquiries/${encodeURIComponent(id)}`);
}

export function updateEnquiry(api: ApiClient, id: string, body: TriageUpdate): Promise<EnquiryDetail> {
  return api.request<EnquiryDetail>("PATCH", `/api/studio/enquiries/${encodeURIComponent(id)}`, body);
}

export const TRIAGE_LABELS: Record<TriageStatus, string> = { new: "New", in_review: "In review", archived: "Archived" };

/** A triage status in words; a stored legacy value is shown as it is, so staff can correct it. */
export function statusLabel(status: string): string {
  return Object.prototype.hasOwnProperty.call(TRIAGE_LABELS, status) ? TRIAGE_LABELS[status as TriageStatus] : status;
}

/** The backend's collection values, named as the public sheet names them. */
const COLLECTIONS: Record<string, string> = { essentials: "Essentials", signature: "Signature", atelier: "Atelier", undecided: "Not sure yet" };
export function collectionLabel(value: string): string {
  return Object.prototype.hasOwnProperty.call(COLLECTIONS, value) ? COLLECTIONS[value] : value;
}

export const UNAVAILABLE_MESSAGE = "The studio is temporarily unavailable. Please try again.";
export const unreachable = (e: ApiError) => e.kind === "unavailable" || e.status === 502 || e.status === 504;

/**
 * What a list, search or detail that failed to load shows, beside its retry. Never a raw status.
 * `cursorList`: the error is from the cursor-paged list, whose only 422 is a refused cursor.
 */
export function enquiriesLoadMessage(error: unknown, { cursorList = false }: { cursorList?: boolean } = {}): string {
  if (error instanceof ApiError) {
    if (unreachable(error)) return UNAVAILABLE_MESSAGE;
    if (error.kind === "not_found") return "This enquiry is no longer on file.";
    if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
    // A cursor the backend refuses (it is tied to its filter): never its message, only a way back.
    if (error.kind === "invalid" && cursorList) return "This page of enquiries is out of date. Start again from the first page.";
  }
  return "Enquiries could not be loaded. Please try again.";
}
