/**
 * The one invalidation map: what each write refreshes. Prefixes are relative to the
 * identity root; useStudioMutation prepends it.
 */
export type Mutation =
  | { kind: "triageSave"; enquiryId: string }
  | { kind: "bulkTriage"; enquiryIds: string[] }
  | { kind: "createBooking"; enquiryId: string }
  | { kind: "bookingUpdate"; bookingId: string }
  | { kind: "grantRevoke"; clientId: string }
  | { kind: "kidsOrganisation" }
  | { kind: "myMessage"; enquiryId: string };

export function invalidationsFor(m: Mutation): ReadonlyArray<readonly unknown[]> {
  switch (m.kind) {
    case "triageSave":
      return [["enquiries", "detail", m.enquiryId], ["enquiries", "list"], ["enquiries", "search"], ["reporting"], ["dashboard"]];
    case "bulkTriage":
      // Whatever the per-row outcomes, every touched detail is refreshed.
      return [
        ...m.enquiryIds.map((id) => ["enquiries", "detail", id] as const),
        ["enquiries", "list"], ["enquiries", "search"], ["reporting"], ["dashboard"],
      ];
    case "createBooking":
      return [["bookings", "list"], ["dashboard"], ["enquiries", "detail", m.enquiryId]];
    case "bookingUpdate":
      // The tracker reads the bookings list, so this refreshes it too.
      return [["bookings", "detail", m.bookingId], ["bookings", "list"], ["dashboard"]];
    case "kidsOrganisation":
      return [["kids"]];
    case "myMessage":
      // Every loaded length of the one conversation, so unread counts follow too.
      return [["my", "conversation", m.enquiryId]];
    case "grantRevoke":
      return [["contacts", "detail", m.clientId], ["contacts", "list"], ["reporting"]];
  }
}
