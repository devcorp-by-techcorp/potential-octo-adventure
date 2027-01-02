/**
 * Query keys, relative to the signed-in identity root (see QueryProvider). One factory per
 * resource; together with invalidation.ts they are the single map of what depends on what.
 */
export type TriageStatus = "new" | "in_review" | "archived";
export type BookingState =
  | "planning"
  | "confirmed"
  | "preparation"
  | "shoot"
  | "gallery_preparation"
  | "delivered"
  | "cancelled";

export const keys = {
  enquiryList: ({ status, cursor }: { status?: TriageStatus; cursor?: string }) =>
    ["enquiries", "list", { status, cursor }] as const,
  /** Under "enquiries", "list", so every triage write refreshes it. */
  kidsEnquiries: () => ["enquiries", "list", "kids"] as const,
  enquirySearch: ({ query, status, offset }: { query: string; status?: TriageStatus; offset: number }) =>
    ["enquiries", "search", { query, status, offset }] as const,
  enquiryDetail: (id: string) => ["enquiries", "detail", id] as const,
  /** `limit` is part of the key: pages of different sizes are different results. */
  bookingList: ({ state, order, from, cursor, limit }: { state?: BookingState; order: "updated" | "scheduled"; from?: string; cursor?: string; limit?: number }) =>
    ["bookings", "list", { state, order, from, cursor, limit }] as const,
  /** The dashboard's upcoming shoots: under "bookings", "list", so every booking write refreshes it. */
  upcomingBookings: ({ from }: { from: string }) => ["bookings", "list", "upcoming", { from }] as const,
  bookingDetail: (id: string) => ["bookings", "detail", id] as const,
  contactList: ({ after }: { after?: string }) => ["contacts", "list", { after }] as const,
  contactDetail: (id: string, { after }: { after?: string }) => ["contacts", "detail", id, { after }] as const,
  kidsOrganisations: () => ["kids", "organisations"] as const,
  kidsRegistrations: (id: string, groupId: string, { after }: { after?: string }) => ["kids", "registrations", id, groupId, { after }] as const,
  reporting: () => ["reporting"] as const,
  dashboard: () => ["dashboard"] as const,
  // The signed-in client's own records.
  myBookings: () => ["my", "bookings"] as const,
  myEnquiries: () => ["my", "enquiries"] as const,
  /** `count` is how many of the newest messages are read. */
  myConversation: (enquiryId: string, count: number) => ["my", "conversation", enquiryId, { count }] as const,
  myDocuments: (enquiryId: string) => ["my", "documents", enquiryId] as const,
};

/**
 * The full key for a relative key under an identity root ("staff:<id>" / "client:<id>"). Every
 * query key and every invalidation prefix goes through this, so no key or invalidation under one
 * identity can ever match another identity's queries.
 */
export function rootedKey(root: string, rel: readonly unknown[]): readonly unknown[] {
  return [root, ...rel];
}
