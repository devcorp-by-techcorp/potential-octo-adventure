/**
 * Staff reporting (backend/studio_reporting.py) and the dashboard counts (backend/bookings.py
 * `dashboard`). `useNewEnquiryCount` is the one live new-enquiry count: the studio navigation
 * badge, Luma's studio greeting and Site Content all read it.
 */
import { ApiError } from "~/api/client";
import type { ApiClient } from "~/api/client";
import { keys } from "~/query/keys";
import type { BookingState } from "~/query/keys";
import { useStudioQuery } from "~/query/QueryProvider";
import { useSession } from "~/state/session";
import { unreachable, UNAVAILABLE_MESSAGE } from "./enquiries";

/** studio_reporting.py `StudioReport`. */
export interface StudioReport {
  /** ISO 8601, UTC. */
  observed_at: string;
  enquiries: number;
  new_enquiries: number;
  in_review_enquiries: number;
  archived_enquiries: number;
  /** Enquiries whose stored status is none of the three triage values. */
  unclassified_enquiries: number;
  enabled_clients: number;
  active_access_grants: number;
}

/** bookings.py `dashboard`: enquiries that are not archived, and bookings per state. */
export interface DashboardCounts {
  active_enquiries: number;
  bookings: Partial<Record<BookingState, number>>;
}

export function getReporting(api: ApiClient): Promise<StudioReport> {
  return api.request<StudioReport>("GET", "/api/studio/reporting");
}

export function getDashboard(api: ApiClient): Promise<DashboardCounts> {
  return api.request<DashboardCounts>("GET", "/api/studio/dashboard");
}

/** What the dashboard shows when its counts could not load, beside its retry. Never a raw status. */
export function countsLoadMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (unreachable(error)) return UNAVAILABLE_MESSAGE;
    if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
  }
  return "The studio counts could not be loaded. Please try again.";
}

/** The studio report, shared by every reader of `keys.reporting()`. */
export function useReporting() {
  const { api } = useSession();
  return useStudioQuery(keys.reporting(), () => getReporting(api));
}

/** Reporting's `new_enquiries`; null until it has loaded (and for anyone but staff). */
export function useNewEnquiryCount(): number | null {
  return useReporting().data?.new_enquiries ?? null;
}

/**
 * The same count for a sentence that states it as fact (the staff greeting): null as well once a
 * refresh has failed, because the older figure may no longer be true.
 */
export function useKnownNewEnquiryCount(): number | null {
  const report = useReporting();
  return report.isError ? null : report.data?.new_enquiries ?? null;
}
