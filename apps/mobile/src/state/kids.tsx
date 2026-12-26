/**
 * Illuminate Kids sample data for the surfaces that are not connected yet: the
 * organisation portal and Kids finance. It lives in memory for the session.
 * Organisations, photo days, registrations and enquiries are real
 * (src/api/kidsRegistration.ts, src/api/studio/enquiries.ts) and never pass through here.
 */
import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import {
  seedKidsDb, seedKidsInvoices, seedKidsExpenses,
  type KidsDb, type KidsInvoice, type KidsExpense,
  type KidsGroup, type GroupKind, type GroupStaff,
} from "~/data/kids";

interface KidsValue {
  db: KidsDb;
  invoices: KidsInvoice[];
  expenses: KidsExpense[];
  // organisation portal
  addGroup: (orgId: string, g: { name: string; kind: GroupKind; lead: string; leadRole: string }) => string;
  addStaff: (groupId: string, s: GroupStaff) => void;
  removeStaff: (groupId: string, index: number) => void;
  addStudent: (groupId: string, first: string, last: string) => void;
  removeStudent: (groupId: string, rosterId: string) => void;
  markRead: (orgId: string, msgId: string) => void;
  reply: (orgId: string, msgId: string, text: string) => void;
  signDoc: (orgId: string, docId: string) => void;
  // studio
  markPaid: (invoiceId: string) => void;
  reset: () => void;
}

const KidsCtx = createContext<KidsValue | null>(null);

let seq = 0;
const nid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const KidsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<KidsDb>(seedKidsDb);
  const [invoices, setInvoices] = useState<KidsInvoice[]>(seedKidsInvoices);
  const [expenses] = useState<KidsExpense[]>(seedKidsExpenses);

  const updGroup = useCallback((groupId: string, fn: (g: KidsGroup) => KidsGroup) =>
    setDb((d) => ({ ...d, groups: d.groups.map((g) => (g.id === groupId ? fn(g) : g)) })), []);

  const value = useMemo<KidsValue>(() => ({
    db, invoices, expenses,

    addGroup: (orgId, g) => {
      const id = nid("g");
      setDb((d) => ({ ...d, groups: [...d.groups, { id, orgId, name: g.name.trim(), kind: g.kind, lead: g.lead.trim(), leadRole: g.leadRole, staff: [], roster: [] }] }));
      return id;
    },
    addStaff: (groupId, s) => updGroup(groupId, (g) => ({ ...g, staff: [...g.staff, s] })),
    removeStaff: (groupId, index) => updGroup(groupId, (g) => ({ ...g, staff: g.staff.filter((_, i) => i !== index) })),
    addStudent: (groupId, first, last) =>
      updGroup(groupId, (g) => ({ ...g, roster: [...g.roster, { id: nid("r"), first: first.trim(), last: last.trim(), childId: null }] })),
    // A registered child's entry is never removable by the organisation.
    removeStudent: (groupId, rosterId) =>
      updGroup(groupId, (g) => ({ ...g, roster: g.roster.filter((r) => r.id !== rosterId || r.childId) })),
    markRead: (orgId, msgId) =>
      setDb((d) => ({ ...d, inbox: { ...d.inbox, [orgId]: (d.inbox[orgId] ?? []).map((m) => (m.id === msgId ? { ...m, read: true } : m)) } })),
    reply: (orgId, msgId, text) =>
      setDb((d) => ({ ...d, inbox: { ...d.inbox, [orgId]: (d.inbox[orgId] ?? []).map((m) => (m.id === msgId ? { ...m, thread: [...m.thread, { text }] } : m)) } })),
    signDoc: (orgId, docId) =>
      setDb((d) => ({ ...d, docs: { ...d.docs, [orgId]: (d.docs[orgId] ?? []).map((x) => (x.id === docId && x.status === "To sign" ? { ...x, status: "Signed" } : x)) } })),

    markPaid: (invoiceId) => setInvoices((list) => list.map((i) => (i.id === invoiceId ? { ...i, status: "Paid" } : i))),

    reset: () => { setDb(seedKidsDb()); setInvoices(seedKidsInvoices()); },
  }), [db, invoices, expenses, updGroup]);

  return <KidsCtx.Provider value={value}>{children}</KidsCtx.Provider>;
};

export function useKids(): KidsValue {
  const v = useContext(KidsCtx);
  if (!v) throw new Error("useKids must be used inside <KidsProvider>");
  return v;
}
