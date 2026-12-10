/**
 * Studio records — seeded bookings, enquiries and the contact book, held once and
 * shared by the admin surfaces still on seeded data: the Dashboard (until plan
 * Task 10: bookings, contacts and the new-enquiry count), Finance (bookings, until
 * step 4) and Documents (contacts, until step 3). The step-2 surfaces use the backend
 * instead: the public "Begin an enquiry" sheet sends to it; Inquiries (triage and the
 * planning booking), Bookings, the Shoot Tracker and Contacts read and write it. The
 * seeded enquiry transitions, "Add to Contacts" and the linked-client lookup left here
 * with plan Task 6; the seeded phase setter (`setBookingPhase`) left with Task 8, when
 * the Shoot Tracker moved to booking state.
 *
 * In memory for the session, like the rest of the app's state.
 */
import React, { createContext, useContext, useMemo, useState } from "react";
import { BOOKINGS, INQUIRIES_FULL, CONTACTS, type Booking, type Inquiry, type Contact } from "~/data/seed";
import { inqState } from "~/data/enquiry";

interface RecordsValue {
  bookings: Booking[];
  inquiries: Inquiry[];
  contacts: Contact[];
  /** Enquiries still awaiting studio review (tentative requests). */
  newInquiryCount: number;
}

const Ctx = createContext<RecordsValue | null>(null);
type State = { bookings: Booking[]; inquiries: Inquiry[]; contacts: Contact[] };

export const RecordsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Nothing writes these any more: the seeded data is read as it is until each screen moves.
  const [state] = useState<State>({ bookings: BOOKINGS, inquiries: INQUIRIES_FULL, contacts: CONTACTS });

  const value = useMemo<RecordsValue>(() => ({
    ...state,
    newInquiryCount: state.inquiries.filter((q) => inqState(q) === "tentative_request").length,
  }), [state]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useRecords(): RecordsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useRecords must be used inside <RecordsProvider>");
  return v;
}
