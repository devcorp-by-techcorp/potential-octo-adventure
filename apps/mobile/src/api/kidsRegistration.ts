/**
 * Illuminate Kids registration (backend/kids_registration.py). Parents need only the linking code
 * their organisation gave them; staff add organisations, open registrations and read the results.
 */
import { ApiError } from "~/api/client";
import type { ApiClient } from "~/api/client";
import { RATE_LIMITED_MESSAGE } from "~/api/publicEnquiry";
import type { Consent, ConsentKey, GroupKind } from "~/data/kids";
import type { PhotoSlot } from "~/data/photoSchedule";

/** What a parent sees of a group. */
export interface PublicGroup { id: string; name: string; kind: GroupKind; lead: string; lead_role: string; }
/** What staff see: also how many children are expected, and when it is photographed on the photo day. */
export interface OrgGroup extends PublicGroup { expected: number | null; photo_slot: PhotoSlot | null; }
export type GroupDetails = Omit<OrgGroup, "id" | "photo_slot">;

/** What a linking code shows a parent. */
export interface OpenOrganisation { name: string; type: string; code: string; groups: PublicGroup[]; }

export interface RegisteredChild {
  uid: string; group_id: string; first: string; last: string; year: string; consent: Record<ConsentKey, boolean>;
}
export interface RegistrationReceipt { id: string; siblings_linked: boolean; children: RegisteredChild[]; }

export interface RegistrationBody {
  request_id: string;
  code: string;
  guardian: { name: string; email: string; phone: string };
  second_guardian: { name: string; email: string } | null;
  children: { group_id: string; first: string; last: string; year: string; consent: Consent }[];
  link_siblings: boolean;
  previous_id: string | null;
  attested: true;
}

export const findOrganisation = (api: ApiClient, code: string) =>
  api.request<OpenOrganisation>("POST", "/api/kids/registrations/code", { code });
export const submitRegistration = (api: ApiClient, body: RegistrationBody) =>
  api.request<RegistrationReceipt>("POST", "/api/kids/registrations", body);

// ── Staff ─────────────────────────────────────────────────────────────────
const STAFF = "/api/studio/kids/organisations";

export interface OrganisationDetails { name: string; type: string; contact_name: string; contact_role: string; }
/** Where a photo day has got to. "Registrations open" is the organisation's own switch, not a stage. */
export const PHOTO_DAY_STAGES = [["booked", "Booked"], ["shoot_day", "Shoot day"], ["editing", "Editing"], ["galleries_live", "Galleries live"]] as const;
export type PhotoDayStage = (typeof PHOTO_DAY_STAGES)[number][0];
export const PHOTO_DAY_STATUSES = ["Pencilled", "Confirmed"] as const;
export interface PhotoDay {
  label: string;
  /** `YYYY-MM-DD`; shown by reformatting the string, never through `Date`. */
  date: string;
  status: (typeof PHOTO_DAY_STATUSES)[number];
  stage: PhotoDayStage;
  expected_children: number | null;
}
export interface Organisation extends OrganisationDetails {
  id: string; code: string; registration_open: boolean; groups: OrgGroup[]; revision: number; registered: number;
  /** Children registered in each group, by group id; a group with none is left out. */
  registered_by_group: Record<string, number>;
  photo_day: PhotoDay | null;
}
export interface StaffRegistration extends RegistrationReceipt {
  guardian: { name: string; email: string; phone: string };
  second_guardian: { name: string; email: string } | null;
  /** Every child of the linked family, this registration's included; empty unless siblings are linked. */
  family: { uid: string; first: string; last: string }[];
  created_at: string;
}
export interface RegistrationPage { items: StaffRegistration[]; next_cursor: string | null; }

export const listOrganisations = (api: ApiClient) => api.request<{ items: Organisation[] }>("GET", STAFF);
export const createOrganisation = (api: ApiClient, id: string, details: OrganisationDetails) =>
  api.request<Organisation>("POST", STAFF, { id, ...details });
export const setRegistrationOpen = (api: ApiClient, org: Organisation, open: boolean) =>
  api.request<Organisation>("PATCH", `${STAFF}/${org.id}`, { expected_revision: org.revision, registration_open: open });
/** Books, changes or (with null) takes away the organisation's photo day. */
export const savePhotoDay = (api: ApiClient, org: Organisation, photoDay: PhotoDay | null) =>
  api.request<Organisation>("PUT", `${STAFF}/${org.id}/photo-day`, { expected_revision: org.revision, photo_day: photoDay });
/** Adds the group, or replaces the one with this id. */
export const saveGroup = (api: ApiClient, orgId: string, groupId: string, group: GroupDetails) =>
  api.request<Organisation>("PUT", `${STAFF}/${orgId}/groups/${groupId}`, group);
/** Sets, moves or (with null) clears a group's photo time. `previous` is the one last seen: if someone changed it since, this is refused. */
export const savePhotoSlot = (api: ApiClient, orgId: string, groupId: string, previous: PhotoSlot | null, slot: PhotoSlot | null) =>
  api.request<Organisation>("PUT", `${STAFF}/${orgId}/groups/${groupId}/photo-slot`, { previous, slot });
export const removeGroup = (api: ApiClient, orgId: string, groupId: string) =>
  api.request<Organisation>("DELETE", `${STAFF}/${orgId}/groups/${groupId}`);
/** The forms with a child in this group, whole: a form can also hold children in other groups. */
export const listRegistrations = (api: ApiClient, orgId: string, groupId: string, after?: string) =>
  api.request<RegistrationPage>("GET", `${STAFF}/${orgId}/registrations?group_id=${encodeURIComponent(groupId)}${after ? `&after=${encodeURIComponent(after)}` : ""}`);

/** The backend's own words where it explains itself; never a raw status. */
export function kidsErrorMessage(error: unknown, unavailable: string): string {
  if (!(error instanceof ApiError)) return unavailable;
  if (error.kind === "rate_limited") return RATE_LIMITED_MESSAGE;
  if (error.kind === "unauthorized") return "Your session has ended. Sign in again.";
  if (["not_found", "conflict", "invalid"].includes(error.kind) && !/^Request failed/.test(error.message)) return error.message;
  return unavailable;
}
