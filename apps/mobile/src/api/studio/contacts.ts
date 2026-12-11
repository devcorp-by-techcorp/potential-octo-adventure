/**
 * Staff contacts (backend/studio_contacts.py): the invited client identities, each with the
 * enquiries they were granted, and the grant revoke (backend/client_access.py `revoke_grant`).
 * Both lists page with `after`: the response's `next_cursor` is passed back as `after`.
 */
import { ApiError } from "~/api/client";
import type { ApiClient } from "~/api/client";
import type { EnquirySummary } from "./enquiries";

export interface ContactSummary {
  id: string;
  name: string;
  email: string;
  enabled: boolean;
}

export interface ContactPage {
  items: ContactSummary[];
  next_cursor: string | null;
}

/**
 * The enquiry on a relationship. studio_contacts.py returns the stored list fields without a
 * response model, so an enquiry written before triage existed has no studio_status or
 * studio_revision, and a stored status is not narrowed to the triage values.
 */
export type ContactEnquiry = Omit<EnquirySummary, "studio_status" | "studio_revision"> & {
  studio_status?: string;
  studio_revision?: number;
};

export interface ContactRelationship {
  grant_id: string;
  /** null when the granted enquiry is no longer on file. */
  enquiry: ContactEnquiry | null;
  /** The identity is enabled, the grant is not revoked and the enquiry exists. */
  access_active: boolean;
}

export interface ContactDetail {
  identity: ContactSummary;
  relationships: ContactRelationship[];
  next_cursor: string | null;
}

/** revoke_grant's response, `GrantResponse`. */
export interface RevokedGrant {
  id: string;
  client_id: string;
  name: string;
  email: string;
  granted_at: string;
  revoked_at: string | null;
}

function query(params: Record<string, string | number | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

export function listContacts(api: ApiClient, { after, limit }: { after?: string; limit?: number }): Promise<ContactPage> {
  return api.request<ContactPage>("GET", `/api/studio/contacts${query({ after, limit })}`);
}

export function getContact(api: ApiClient, id: string, { after }: { after?: string }): Promise<ContactDetail> {
  return api.request<ContactDetail>("GET", `/api/studio/contacts/${encodeURIComponent(id)}${query({ after })}`);
}

/**
 * Ends one grant. The backend also revokes every pending invitation for that enquiry. Revoking an
 * already revoked grant succeeds without change, so a retry after a dropped response is safe.
 */
export function revokeGrant(api: ApiClient, enquiryId: string, grantId: string): Promise<RevokedGrant> {
  return api.request<RevokedGrant>(
    "POST",
    `/api/studio/enquiries/${encodeURIComponent(enquiryId)}/client-access/${encodeURIComponent(grantId)}/revoke`,
    {}
  );
}

/**
 * Whether a relationship shows as active. After a revoke the row shows "Access ended" at once,
 * from the relationship object it was revoked from, until fresh data arrives. Fresh data is a new
 * object (query structural sharing keeps an object only while it is unchanged), and from then on
 * the backend decides, so a grant restored later by an accepted invitation shows as active again.
 */
export function relationshipActive(rel: ContactRelationship, revokedFrom: ContactRelationship | null): boolean {
  return rel.access_active && rel !== revokedFrom;
}

export const UNAVAILABLE_MESSAGE = "The studio is temporarily unavailable. Please try again.";
/** client.ts's fallback when an error body has no usable detail. */
const BARE_STATUS = /^Request failed \(\d+\)$/;
const unreachable = (e: ApiError) => e.kind === "unavailable" || e.status === 502 || e.status === 504;

/** What a failed revoke shows: never "Access ended", never a raw status. */
export function revokeErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "Access could not be revoked. Please try again.";
  if (unreachable(error)) return UNAVAILABLE_MESSAGE;
  if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
  if ((error.kind === "not_found" || error.kind === "forbidden") && error.message && !BARE_STATUS.test(error.message)) return error.message;
  return "Access could not be revoked. Please try again.";
}

/** What a list or detail that failed to load shows, beside its retry. */
export function contactsLoadMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (unreachable(error)) return UNAVAILABLE_MESSAGE;
    if (error.kind === "not_found") return "This client is no longer on file.";
    if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
  }
  return "Clients could not be loaded. Please try again.";
}
