/**
 * Staff enquiry operations (backend/enquiry_operations.py): the bounded search, paged by offset up
 * to the backend's 10,000 window, and the revision-checked bulk triage with per-record outcomes.
 */
import { ApiError } from "~/api/client";
import type { ApiClient } from "~/api/client";
import type { TriageStatus } from "~/query/keys";
import { query, unreachable, UNAVAILABLE_MESSAGE } from "./enquiries";
import type { EnquirySummary } from "./enquiries";

/** enquiry_operations.py `OperationPage`; an unknown legacy `studio_status` is returned as stored. */
export interface OperationPage {
  items: (EnquirySummary & { studio_status: string })[];
  next_offset: number | null;
  /** More matches exist past the backend's offset window: the search must be narrowed. */
  window_exhausted: boolean;
}

/** The backend's offset cap (`MAX_OFFSET`). */
export const MAX_OFFSET = 10000;
/** The most records one bulk triage takes (`BulkTriage.items`, max_length 50). */
export const BULK_LIMIT = 50;

export type BulkOutcome = "updated" | "conflict" | "not_found" | "unavailable" | "authorization_lost" | "not_attempted";

/** enquiry_operations.py `BulkResult`. */
export interface BulkResult {
  id: string;
  outcome: BulkOutcome;
  studio_revision?: number | null;
}

/** enquiry_operations.py `BulkResponse`. */
export interface BulkResponse {
  results: BulkResult[];
  authorization_lost: boolean;
}

/** enquiry_operations.py `BulkTriage`: each item carries the revision the user saw. */
export interface BulkTriageBody {
  studio_status: TriageStatus;
  items: { id: string; expected_revision: number }[];
}

export function searchEnquiries(api: ApiClient, { query: words, status, limit, offset }: { query: string; status?: TriageStatus; limit?: number; offset?: number }): Promise<OperationPage> {
  return api.request<OperationPage>("GET", `/api/studio/operations/enquiries${query({ query: words, status, limit, offset })}`);
}

export function bulkTriage(api: ApiClient, body: BulkTriageBody): Promise<BulkResponse> {
  return api.request<BulkResponse>("POST", "/api/studio/operations/bulk-triage", body);
}

/** Each per-record outcome in plain words. */
export const OUTCOME_LABELS: Record<BulkOutcome, string> = {
  updated: "Updated",
  conflict: "Changed by someone else",
  not_found: "Not found",
  unavailable: "Temporarily unavailable",
  authorization_lost: "Stopped: sign in again",
  not_attempted: "Not attempted",
};

/** client.ts's fallback when an error body has no usable detail. */
const BARE_STATUS = /^Request failed \(\d+\)$/;

/** What a bulk triage refused as a whole shows. Never a raw status. */
export function bulkErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "The statuses could not be changed. Please try again.";
  if (unreachable(error)) return UNAVAILABLE_MESSAGE;
  if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
  if ((error.kind === "invalid" || error.kind === "forbidden") && error.message && !BARE_STATUS.test(error.message)) return error.message;
  return "The statuses could not be changed. Please try again.";
}
