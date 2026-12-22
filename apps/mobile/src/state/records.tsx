/**
 * Studio records — seeded bookings and the contact book, held once and shared by the admin
 * surfaces still on seeded data: Finance (bookings, until step 4) and Documents (contacts,
 * until step 3). The step-2 surfaces (the public "Begin an enquiry" sheet, Inquiries,
 * Bookings, the Shoot Tracker, Contacts and the Dashboard) use the backend instead. The
 * seeded enquiries and their count left here with plan Task 11, once nothing read them.
 *
 * In memory for the session, like the rest of the app's state.
 */
import React, { createContext, useContext, useState } from "react";
import { BOOKINGS, CONTACTS, type Booking, type Contact } from "~/data/seed";

interface RecordsValue {
  bookings: Booking[];
  contacts: Contact[];
}

const Ctx = createContext<RecordsValue | null>(null);

export const RecordsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Nothing writes these any more: the seeded data is read as it is until each screen moves.
  const [value] = useState<RecordsValue>({ bookings: BOOKINGS, contacts: CONTACTS });

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useRecords(): RecordsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useRecords must be used inside <RecordsProvider>");
  return v;
}
