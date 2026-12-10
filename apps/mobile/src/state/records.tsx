/**
 * Studio records — seeded bookings, enquiries and the contact book, held once and
 * shared by the admin surfaces still on seeded data (Dashboard until plan Task 10,
 * Bookings until Task 7, the Shoot Tracker until Task 8, Documents and Finance).
 * The step-2 surfaces use the backend instead: the public "Begin an enquiry" sheet
 * sends to it, and Inquiries (triage and the planning booking) and Contacts read and
 * write it. The seeded enquiry transitions, "Add to Contacts" and the linked-client
 * lookup left here with plan Task 6.
 *
 * In memory for the session, like the rest of the app's state.
 */
import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { BOOKINGS, INQUIRIES_FULL, CONTACTS, type Booking, type Inquiry, type Contact } from "~/data/seed";
import { inqState } from "~/data/enquiry";

interface RecordsValue {
  bookings: Booking[];
  inquiries: Inquiry[];
  contacts: Contact[];
  /** Enquiries still awaiting studio review (tentative requests). */
  newInquiryCount: number;
  setBookingPhase: (id: string, phase: number) => void;
}

const Ctx = createContext<RecordsValue | null>(null);
type State = { bookings: Booking[]; inquiries: Inquiry[]; contacts: Contact[] };

export const RecordsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<State>({ bookings: BOOKINGS, inquiries: INQUIRIES_FULL, contacts: CONTACTS });

  const setBookingPhase = useCallback((id: string, phase: number) =>
    setState((s) => ({ ...s, bookings: s.bookings.map((b) => (b.id === id ? { ...b, phase } : b)) })), []);

  const value = useMemo<RecordsValue>(() => ({
    ...state,
    newInquiryCount: state.inquiries.filter((q) => inqState(q) === "tentative_request").length,
    setBookingPhase,
  }), [state, setBookingPhase]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useRecords(): RecordsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useRecords must be used inside <RecordsProvider>");
  return v;
}
