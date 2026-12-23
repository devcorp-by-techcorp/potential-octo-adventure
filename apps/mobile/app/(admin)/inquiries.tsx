/**
 * Inquiries — enquiries from the studio site, from the backend (`GET /api/studio/enquiries`),
 * newest first, filtered by triage status (All, New, In review, Archived) and paged by cursor. A
 * cursor belongs to the filter it came from, so changing the filter starts again from page 1. The
 * search box switches to the bounded search (`GET /api/studio/operations/enquiries`), paged by
 * offset. Select mode changes the status of up to 50 enquiries at once (bulk triage), each with its
 * own outcome. A stored legacy status is shown as it is, so staff can correct it.
 *
 * The detail (plan Task 6) shows every enquiry field, saves triage (the internal status and a
 * private note) against the revision the draft started from, reconciles a stale save (409) with
 * ReconcilePanel, and creates or opens the enquiry's planning booking. Unsaved triage changes keep
 * their enquiry open until they are saved, discarded or reconciled.
 *
 * Trimmed in step 2: the six-state enquiry machine's labels, tones and chips in the list, and the
 * "N tentative requests" wording (Task 5); the six-state transitions, audit trail, "Client sees",
 * the linked client and "Add to Contacts" in the detail (Tasks 5 and 6).
 */
import React from "react";
import { View, Text, ScrollView, Pressable, TextInput, ActivityIndicator } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { useShownRow } from "~/hooks/useShownRow";
import { Eyebrow, Display, Body, Card, Badge, Button } from "~/components/ui";
import { Icon } from "~/components/Icon";
import { KidsOverview } from "~/components/KidsOverview";
import { ReconcilePanel } from "~/components/ReconcilePanel";
import { ApiError } from "~/api/client";
import { useSession } from "~/state/session";
import { readSession } from "~/api/auth";
import { keys } from "~/query/keys";
import type { TriageStatus } from "~/query/keys";
import { useStudioQuery, useStudioMutation } from "~/query/QueryProvider";
import type { Mutation } from "~/query/invalidation";
import { calendarLabel, melbourneDate, melbourneDateTime } from "~/data/dates";
import {
  listEnquiries, getEnquiry, updateEnquiry, statusLabel, collectionLabel, enquiriesLoadMessage, triageChanges, savedSummary,
  triageSaveMessage, TRIAGE_LABELS, NOTE_LIMIT,
  type EnquirySummary, type EnquiryDetail, type TriageBase, type TriageDraft, type TriageUpdate,
} from "~/api/studio/enquiries";
import {
  listBookings, createBooking, bookingForEnquiry, createBookingMessage, bookingLookupMessage, BOOKING_LOOKUP_LIMIT,
  type BookingSummary,
} from "~/api/studio/bookings";
import {
  searchEnquiries, bulkTriage, bulkErrorMessage, OUTCOME_LABELS, BULK_LIMIT,
  type BulkOutcome, type BulkTriageBody,
} from "~/api/studio/operations";
import { useReporting } from "~/api/studio/reporting";

const FILTERS: [TriageStatus | undefined, string][] = [[undefined, "All"], ["new", "New"], ["in_review", "In review"], ["archived", "Archived"]];
const STATUSES: TriageStatus[] = ["new", "in_review", "archived"];
const SEARCH_DELAY_MS = 350;

/** What the list shows. Status, cursor, search words and offset change together, in one update. */
interface ListView { status?: TriageStatus; cursor?: string; query: string; offset: number }
/** A selected row, with the revision the user saw: bulk triage sends it as expected_revision. */
interface Picked { id: string; name: string; reference: string; revision: number }
interface Outcome { status: TriageStatus; rows: (Picked & { outcome: BulkOutcome })[] }

const bulkTriaged = (body: BulkTriageBody): Mutation => ({ kind: "bulkTriage", enquiryIds: body.items.map((i) => i.id) });
const tone = (status: string) => (status === "new" ? "gold" : status === "in_review" ? "warning" : "muted") as "gold" | "warning" | "muted";

export default function Inquiries() {
  const { theme, space } = useTokens();
  const { gutter, width } = useResponsive();
  const { api } = useSession();
  const params = useLocalSearchParams<{ inquiry?: string }>();
  const linked = Array.isArray(params.inquiry) ? params.inquiry[0] : params.inquiry;
  const twoPanel = width >= 900;

  const [view, setView] = React.useState<ListView>({ query: "", offset: 0 });
  const [draft, setDraft] = React.useState("");
  const [chosen, setChosen] = React.useState<string | null>(linked ?? null);

  // The search applies once typing pauses. Blank words are no search (the backend refuses them).
  React.useEffect(() => {
    const words = draft.trim();
    const timer = setTimeout(() => setView((v) => (v.query === words ? v : { ...v, query: words, cursor: undefined, offset: 0 })), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft]);

  const { status, cursor, query, offset } = view;
  const searching = query !== "";
  const list = useStudioQuery(keys.enquiryList({ status, cursor }), () => listEnquiries(api, { status, cursor }), { enabled: !searching });
  const search = useStudioQuery(keys.enquirySearch({ query, status, offset }), () => searchEnquiries(api, { query, status, offset }), { enabled: searching });
  const report = useReporting();
  const active = searching ? search : list;
  const rows: EnquirySummary[] = active.data?.items ?? [];
  const nextOffset = search.data?.next_offset ?? null;
  const nextCursor = list.data?.next_cursor ?? null;
  const hasNext = searching ? nextOffset !== null : nextCursor !== null;
  const firstPage = searching ? offset === 0 : cursor === undefined;

  const [selecting, setSelecting] = React.useState(false);
  const [picked, setPicked] = React.useState<Map<string, Picked>>(() => new Map());
  const [target, setTarget] = React.useState<TriageStatus | null>(null);
  const [bulkError, setBulkError] = React.useState("");
  const [outcome, setOutcome] = React.useState<Outcome | null>(null);
  const bulk = useStudioMutation(
    (body: BulkTriageBody) => bulkTriage(api, body),
    bulkTriaged,
    // Some or all of it may have been changed although the answer was lost: show what the backend holds.
    { refreshOnError: bulkTriaged }
  );

  const setFilter = (s: TriageStatus | undefined) => setView((v) => ({ ...v, status: s, cursor: undefined, offset: 0 }));
  const goNext = () => {
    if (searching && nextOffset !== null) setView((v) => ({ ...v, offset: nextOffset }));
    else if (!searching && nextCursor !== null) setView((v) => ({ ...v, cursor: nextCursor }));
  };
  const goFirst = () => setView((v) => ({ ...v, cursor: undefined, offset: 0 }));
  const submitSearch = () => setView((v) => ({ ...v, query: draft.trim(), cursor: undefined, offset: 0 }));
  const clearSearch = () => { setDraft(""); setView((v) => ({ ...v, query: "", cursor: undefined, offset: 0 })); };
  const stopSelecting = () => { setSelecting(false); setPicked(new Map()); setTarget(null); setBulkError(""); };
  const toggle = (r: EnquirySummary) => setPicked((m) => {
    const n = new Map(m);
    if (n.has(r.id)) n.delete(r.id);
    else if (n.size < BULK_LIMIT) n.set(r.id, { id: r.id, name: r.name, reference: r.reference, revision: r.studio_revision });
    return n;
  });
  const apply = () => {
    if (!target || !picked.size) return;
    const selection = [...picked.values()];
    const to = target;
    setBulkError("");
    bulk.mutate({ studio_status: to, items: selection.map((p) => ({ id: p.id, expected_revision: p.revision })) }, {
      onSuccess: (r) => {
        const byId = new Map(selection.map((p) => [p.id, p]));
        setOutcome({ status: to, rows: r.results.flatMap((res) => { const p = byId.get(res.id); return p ? [{ ...p, outcome: res.outcome }] : []; }) });
        stopSelecting();
        // The session was refused part-way: re-read it, so an ended session takes the client's
        // 401 path to sign-in with the backend's message.
        if (r.authorization_lost) readSession(api, "staff").catch(() => undefined);
      },
      onError: (e) => setBulkError(bulkErrorMessage(e)),
    });
  };

  // With nothing chosen, the wide pane shows the first row and keeps it until the filter or search changes.
  const shown = useShownRow(`${status ?? "all"} ${query}`, rows[0]?.id ?? null, twoPanel);
  const openId = chosen ?? shown;

  // Unsaved triage changes are never dropped silently: opening another enquiry or going back waits
  // until they are saved or discarded. While they are open the shown enquiry counts as chosen, so a
  // search or filter cannot swap it out from under them.
  const [dirty, setDirty] = React.useState(false);
  const [leaveRefused, setLeaveRefused] = React.useState(false);
  React.useEffect(() => { if (!dirty) setLeaveRefused(false); else if (!chosen && openId) setChosen(openId); }, [dirty]);
  const open = (id: string | null) => {
    if (dirty && id !== openId) { setLeaveRefused(true); return; }
    setChosen(id);
  };
  // An ?inquiry= link opens its enquiry, under the same rule.
  React.useEffect(() => { if (linked) open(linked); }, [linked]);
  const leaveNotice = leaveRefused ? <Body size={12.5} style={{ color: theme.status.warning }}>Save, discard or reconcile your changes first.</Body> : null;

  const counts = report.data ? `${report.data.new_enquiries} new of ${report.data.enquiries}` : "Inquiries";
  const unfiltered = firstPage && !searching && !status;

  const listPane = (
    <View style={{ flex: twoPanel ? undefined : 1, width: twoPanel ? 360 : "100%", gap: 14 }}>
      <View>
        <Eyebrow>{counts}</Eyebrow>
        <Body muted size={13} style={{ marginTop: 8 }}>Enquiries from the studio site, newest first. Nothing is booked or held from here.</Body>
      </View>
      <SearchBox value={draft} onChange={setDraft} onSubmit={submitSearch} onClear={clearSearch} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ borderBottomWidth: 1, borderBottomColor: theme.border.subtle, flexGrow: 0 }} contentContainerStyle={{ gap: 4 }}>
        {FILTERS.map(([value, label]) => <FilterTab key={label} label={label} on={status === value} onPress={() => setFilter(value)} />)}
      </ScrollView>
      {searching && search.data?.window_exhausted ? (
        <Body muted size={12.5}>Narrow your search: only the first 10,000 matches can be paged.</Body>
      ) : null}

      {outcome ? <BulkOutcomes outcome={outcome} onDismiss={() => setOutcome(null)} /> : null}

      {selecting ? (
        <Card style={{ padding: 16, gap: 12 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Eyebrow>{`${picked.size} selected`}</Eyebrow>
            <Body muted size={12}>{`Up to ${BULK_LIMIT} at a time.`}</Body>
          </View>
          <Label>Set status</Label>
          <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {STATUSES.map((s) => <StatusChoice key={s} label={TRIAGE_LABELS[s]} on={target === s} onPress={() => setTarget(s)} />)}
          </View>
          {bulkError ? <Alert text={bulkError} /> : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Button label="Apply" onPress={apply} busy={bulk.isPending} disabled={!target || !picked.size} />
            <Button label="Cancel" variant="ghost" disabled={bulk.isPending} onPress={stopSelecting} />
          </View>
        </Card>
      ) : (
        <Button label="Select" variant="ghost" icon="check" onPress={() => { setSelecting(true); setOutcome(null); }} />
      )}

      <View style={{ gap: 8 }}>
        {active.isPending ? <Loading label={firstPage ? "Loading enquiries" : "Loading the next page"} /> : null}
        {active.isError ? (
          <LoadError error={active.error} busy={active.isFetching} cursorList={!searching}
            onRetry={() => { if (firstPage) active.refetch(); else goFirst(); }} retryLabel={firstPage ? "Try again" : "First page"} />
        ) : null}
        {rows.map((r) => (
          <EnquiryRow key={r.id} row={r} open={!selecting && openId === r.id} selecting={selecting} checked={picked.has(r.id)}
            full={picked.size >= BULK_LIMIT} onPress={() => (selecting ? toggle(r) : open(r.id))} />
        ))}
        {active.isSuccess && !rows.length ? (
          <Card style={{ padding: 36, alignItems: "center", gap: 6 }}>
            <Display size={19}>{unfiltered ? "No enquiries yet." : "No enquiries match this filter."}</Display>
            {unfiltered ? <Body muted size={12.5} style={{ textAlign: "center" }}>Enquiries from the studio site appear here.</Body> : null}
          </Card>
        ) : null}
        {active.isSuccess && (!firstPage || hasNext) ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
            {!firstPage ? <Button label="First page" variant="ghost" onPress={goFirst} /> : null}
            {hasNext ? <Button label="Next page" variant="ghost" onPress={goNext} /> : null}
          </View>
        ) : null}
      </View>
    </View>
  );

  const reader = openId ? (
    <EnquiryReader key={openId} id={openId} twoPanel={twoPanel} onBack={() => open(null)} notice={leaveNotice} onDirtyChange={setDirty} />
  ) : null;

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, gap: space.s5 }}>
      <View style={{ flexDirection: twoPanel ? "row" : "column", gap: space.s5, alignItems: "flex-start" }}>
        {twoPanel || !openId ? listPane : null}
        {reader}
      </View>
      {twoPanel || !openId ? <KidsOverview kind="inquiries" /> : null}
    </ScrollView>
  );
}

function SearchBox({ value, onChange, onSubmit, onClear }: { value: string; onChange: (v: string) => void; onSubmit: () => void; onClear: () => void }) {
  const { theme, radius } = useTokens();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ position: "absolute", left: 12, top: 0, bottom: 0, justifyContent: "center", zIndex: 1 }}>
          <Icon name="search" size={16} color={theme.ink.tertiary} />
        </View>
        <TextInput value={value} onChangeText={onChange} onSubmitEditing={onSubmit} returnKeyType="search" maxLength={200}
          accessibilityLabel="Search enquiries" placeholder="Name, reference, event or venue" placeholderTextColor={theme.ink.tertiary}
          style={{ minHeight: 46, paddingLeft: 40, paddingRight: 14, borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs, backgroundColor: theme.surface.raised, color: theme.ink.primary, fontSize: 15 }} />
      </View>
      {value ? (
        <Pressable onPress={onClear} accessibilityRole="button" accessibilityLabel="Clear search" style={{ width: 44, height: 46, alignItems: "center", justifyContent: "center" }}>
          <Icon name="close" size={18} color={theme.ink.tertiary} />
        </Pressable>
      ) : null}
    </View>
  );
}

function FilterTab({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} aria-selected={on}
      style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 12, justifyContent: "center", alignItems: "center", borderBottomWidth: 2, borderBottomColor: on ? theme.brand.gold : "transparent" }}>
      <Text style={{ fontFamily: on ? "Inter_600SemiBold" : "Inter_500Medium", textTransform: "uppercase", letterSpacing: 1.2, fontSize: fs(10.5), color: on ? theme.brand.gold : theme.ink.tertiary }}>{label}</Text>
    </Pressable>
  );
}

function StatusChoice({ label, a11yLabel, on, disabled = false, onPress }: { label: string; a11yLabel?: string; on: boolean; disabled?: boolean; onPress: () => void }) {
  const { theme } = useTokens();
  return (
    <Pressable onPress={disabled ? undefined : onPress} disabled={disabled} accessibilityRole="radio" accessibilityLabel={a11yLabel ?? label}
      accessibilityState={{ checked: on, disabled }} aria-checked={on}
      style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 14, justifyContent: "center", alignItems: "center", opacity: disabled ? 0.6 : 1, borderRadius: 9999, borderWidth: 1, borderColor: on ? theme.brand.gold : theme.border.default, backgroundColor: on ? theme.brand.gold : theme.surface.raised }}>
      <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 11.5, letterSpacing: 0.4, color: on ? theme.ink.inverse : theme.ink.secondary }}>{label}</Text>
    </Pressable>
  );
}

/** One enquiry in the list: a button that opens it, or in select mode a checkbox. */
function EnquiryRow({ row, open, selecting, checked, full, onPress }: {
  row: EnquirySummary; open: boolean; selecting: boolean; checked: boolean; full: boolean; onPress: () => void;
}) {
  const { theme, radius } = useTokens();
  const { fs } = useResponsive();
  const label = statusLabel(row.studio_status);
  const disabled = selecting && !checked && full;
  return (
    <Pressable onPress={disabled ? undefined : onPress} disabled={disabled}
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityLabel={selecting ? `Select ${row.name}` : `${row.name}, ${label}`}
      accessibilityState={selecting ? { checked, disabled } : undefined}
      aria-checked={selecting ? checked : undefined}
      style={({ pressed }) => ({ minHeight: 44, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 })}>
      <Card style={{ padding: 16, borderColor: open || checked ? theme.border.gold : theme.border.subtle, flexDirection: "row", gap: 12 }}>
        {selecting ? (
          <View style={{ width: 22, height: 22, borderRadius: radius.xs, borderWidth: 1, borderColor: checked ? theme.brand.gold : theme.border.default, backgroundColor: checked ? theme.brand.gold : theme.surface.raised, alignItems: "center", justifyContent: "center" }}>
            {checked ? <Icon name="check" size={14} color={theme.ink.inverse} /> : null}
          </View>
        ) : (
          <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: row.studio_status === "new" ? theme.brand.gold : theme.border.default }} />
        )}
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13), color: theme.ink.primary }}>{row.name}</Text>
          <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic", fontSize: 13, color: theme.ink.tertiary }}>{`${row.event_type} · ${calendarLabel(row.preferred_date)}`}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Badge label={label} tone={tone(row.studio_status)} />
            <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 10.5, color: theme.ink.tertiary }}>{row.reference}</Text>
          </View>
        </View>
      </Card>
    </Pressable>
  );
}

/** What the last bulk triage did to each selected enquiry, in plain words. */
function BulkOutcomes({ outcome, onDismiss }: { outcome: Outcome; onDismiss: () => void }) {
  const { theme } = useTokens();
  const updated = outcome.rows.filter((r) => r.outcome === "updated").length;
  return (
    <View testID="bulk-results" accessibilityLiveRegion="polite">
      <Card gold style={{ padding: 16, gap: 10 }}>
        <Eyebrow>{`Set to ${TRIAGE_LABELS[outcome.status]}`}</Eyebrow>
        <Body size={13}>{`${updated} of ${outcome.rows.length} changed.`}</Body>
        <View style={{ gap: 6 }}>
          {outcome.rows.map((r) => (
            <View key={r.id} testID={`bulk-result-${r.id}`} style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: theme.border.subtle }}>
              <Text style={{ flex: 1, minWidth: 140, fontFamily: "Inter_500Medium", fontSize: 12.5, color: theme.ink.primary }}>{r.name}</Text>
              <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 12, color: r.outcome === "updated" ? theme.status.success : theme.status.warning }}>{OUTCOME_LABELS[r.outcome]}</Text>
            </View>
          ))}
        </View>
        <Button label="Dismiss" variant="ghost" onPress={onDismiss} />
      </Card>
    </View>
  );
}

/**
 * The enquiry from the backend, its triage (internal status and private note, saved against the
 * revision the draft started from) and its planning booking.
 */
function EnquiryReader({ id, twoPanel, onBack, notice, onDirtyChange }: {
  id: string; twoPanel: boolean; onBack: () => void; notice?: React.ReactNode; onDirtyChange?: (dirty: boolean) => void;
}) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const { api } = useSession();
  const q = useStudioQuery(keys.enquiryDetail(id), () => getEnquiry(api, id));
  const e = q.data;
  const facts: [string, string][] = [];
  if (e) {
    facts.push(
      ["Preferred date", calendarLabel(e.preferred_date)], ["Session", e.event_type], ["Email", e.email], ["Phone", e.phone || "Not supplied"],
      ["Venue", e.venue || "Not supplied"], ["Collection", collectionLabel(e.collection)], ["Consent", e.consent ? "Given" : "Not given"],
      ["Received", melbourneDateTime(e.created_at)],
      ["Last studio update", e.studio_updated_at ? melbourneDateTime(e.studio_updated_at) : "No studio updates yet"],
      ["Revision", String(e.studio_revision)],
    );
  }
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 12, width: twoPanel ? undefined : "100%" }}>
      {!twoPanel ? (
        <Pressable onPress={onBack} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", minHeight: 44, paddingHorizontal: 14, borderWidth: 1, borderColor: theme.border.default, borderRadius: 2 }}>
          <Icon name="chevronL" size={16} color={theme.ink.secondary} />
          <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.4, fontSize: 11, color: theme.ink.secondary }}>All inquiries</Text>
        </Pressable>
      ) : null}
      {notice ? <View accessibilityRole="alert">{notice}</View> : null}
      {q.isPending ? <Loading label="Loading enquiry" /> : null}
      {q.isError && !e ? <LoadError error={q.error} onRetry={() => { q.refetch(); }} busy={q.isFetching} retryLabel="Try again" /> : null}
      {e ? (
        <>
          <Card style={{ padding: 24 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Label>{`Received ${calendarLabel(melbourneDate(e.created_at))} · ${e.reference}`}</Label>
                <Display size={26} style={{ marginTop: 6 }}>{e.name}</Display>
                <Text selectable style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11, color: theme.ink.tertiary, marginTop: 4 }}>{e.email}</Text>
              </View>
              <Badge label={statusLabel(e.studio_status)} tone={tone(e.studio_status)} />
            </View>
            <View style={{ height: 1, backgroundColor: theme.border.subtle, marginVertical: 18 }} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
              {facts.map(([k, v]) => (
                <View key={k} style={{ minWidth: 140, flexGrow: 1 }}>
                  <Label>{k}</Label>
                  <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: theme.brand.gold, marginTop: 3 }}>{v}</Text>
                </View>
              ))}
            </View>
            {e.message ? (
              <>
                <View style={{ height: 1, backgroundColor: theme.border.subtle, marginVertical: 18 }} />
                <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: fs(17), lineHeight: fs(17) * 1.55, color: theme.ink.primary }}>{e.message}</Text>
              </>
            ) : null}
          </Card>
          <Triage id={id} saved={e} reload={q.refetch} onDirtyChange={onDirtyChange} />
          <PlanningBooking enquiryId={id} />
        </>
      ) : null}
    </View>
  );
}

/** "2000" -> "2,000", without Intl (Hermes). */
const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

interface Conflict { loading: boolean; failed: unknown }

/**
 * Triage: the internal status and the private note. The draft is saved against the revision it
 * started from (`expected_revision`). Fresh data from the backend replaces the form only while it
 * holds no unsaved change. A 409 keeps the draft and shows the reconcile panel; a failed save keeps
 * the draft and says why, and "Changes saved." shows only once the backend has saved it.
 * `onDirtyChange` hears whether it holds unsaved changes (or a conflict being reconciled), so the
 * screen can refuse to switch away from them.
 */
function Triage({ id, saved, reload, onDirtyChange }: {
  id: string;
  saved: EnquiryDetail;
  reload: () => Promise<{ isError: boolean; error: unknown }>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { theme, radius } = useTokens();
  const { api } = useSession();
  const [base, setBase] = React.useState<TriageBase>(saved);
  const [draft, setDraft] = React.useState<TriageDraft>({ status: saved.studio_status, note: saved.studio_note });
  const [conflict, setConflict] = React.useState<Conflict | null>(null);
  const [notice, setNotice] = React.useState<{ saved: boolean; text: string } | null>(null);
  const changes = triageChanges(base, draft);
  const save = useStudioMutation(
    (body: TriageUpdate) => updateEnquiry(api, id, body),
    () => ({ kind: "triageSave", enquiryId: id })
  );
  const busy = save.isPending;

  // A newer saved version (a refetch on focus, after a save, after a 409) replaces the form only
  // while it holds no unsaved change and no conflict is being reconciled. It also runs when a draft
  // becomes clean again (undone by hand), so the form never sits on an older base with nothing to save.
  const clean = changes === null;
  React.useEffect(() => {
    // Never step back: right after a save the cached copy can still be the older revision.
    if (conflict || !clean || saved.studio_revision < base.studio_revision) return;
    setBase(saved);
    setDraft({ status: saved.studio_status, note: saved.studio_note });
    // The draft and base are read as they are now; only these three should run it.
  }, [saved, clean, conflict]);

  const edit = (next: Partial<TriageDraft>) => { setDraft((d) => ({ ...d, ...next })); setNotice(null); };
  const submit = () => {
    if (!changes || conflict) return;
    setNotice(null);
    save.mutate(changes, {
      onSuccess: (result) => {
        setBase(result);
        setDraft({ status: result.studio_status, note: result.studio_note });
        setNotice({ saved: true, text: "Changes saved." });
      },
      onError: (error) => {
        if (error instanceof ApiError && error.kind === "conflict") {
          setConflict({ loading: true, failed: null });
          loadLatest();
        } else {
          setNotice({ saved: false, text: triageSaveMessage(error) });
        }
      },
    });
  };
  // The latest saved version, read after a 409 and again on "Try again" if that read failed. Until
  // it loads, the cached copy is the stale one, so the reconcile choices stay disabled.
  const loadLatest = () => {
    setConflict((c) => (c ? { loading: true, failed: c.failed } : c));
    reload().then((r) => setConflict((c) => (c ? { loading: false, failed: r.isError ? r.error : null } : c)));
  };
  // Keep only what the user changed: a field still equal to the base they started from takes the
  // saved value, so the next save cannot revert a colleague's change to it.
  const keepDraft = () => {
    setDraft((d) => ({
      status: d.status === base.studio_status ? saved.studio_status : d.status,
      note: d.note === base.studio_note ? saved.studio_note : d.note,
    }));
    setBase(saved); setConflict(null); setNotice(null);
  };
  const takeSaved = () => { setBase(saved); setDraft({ status: saved.studio_status, note: saved.studio_note }); setConflict(null); setNotice(null); };
  // Back to the saved values, and out of any conflict (also the way out while reloading it keeps
  // failing). Never step back: right after a save the cached copy can still be the older revision.
  const discard = () => {
    const latest = saved.studio_revision >= base.studio_revision ? saved : base;
    setBase(latest); setDraft({ status: latest.studio_status, note: latest.studio_note }); setConflict(null); setNotice(null);
  };
  const blocked = !clean || !!conflict;
  React.useEffect(() => { onDirtyChange?.(blocked); }, [blocked, onDirtyChange]);
  React.useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  const legacy = !Object.prototype.hasOwnProperty.call(TRIAGE_LABELS, draft.status);

  return (
    <Card style={{ padding: 20, gap: 12 }}>
      <View>
        <Eyebrow>Studio triage</Eyebrow>
        <Body muted size={12.5} style={{ marginTop: 6 }}>Private to the studio. Triage does not confirm a booking, reserve a date or send a reply.</Body>
      </View>
      <Label>Internal status</Label>
      <View accessibilityRole="radiogroup" accessibilityLabel="Internal status" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {STATUSES.map((s) => (
          <StatusChoice key={s} label={TRIAGE_LABELS[s]} a11yLabel={`Internal status: ${TRIAGE_LABELS[s]}`} on={draft.status === s}
            disabled={busy} onPress={() => edit({ status: s })} />
        ))}
      </View>
      {legacy ? <Body muted size={12}>{`Stored as "${draft.status}". Choose a status to correct it.`}</Body> : null}
      <Label>Private studio note</Label>
      <TextInput value={draft.note} onChangeText={(note) => edit({ note })} editable={!busy} multiline numberOfLines={5} maxLength={NOTE_LIMIT}
        accessibilityLabel="Private studio note" placeholder="Shared with studio staff only" placeholderTextColor={theme.ink.tertiary}
        style={{ minHeight: 120, padding: 12, textAlignVertical: "top", borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs, backgroundColor: theme.surface.raised, color: theme.ink.primary, fontSize: 15 }} />
      <Body muted size={12}>{`${grouped(draft.note.length)} / ${grouped(NOTE_LIMIT)}`}</Body>
      {notice && !notice.saved ? <Alert text={notice.text} /> : null}
      {notice && notice.saved ? (
        <View accessibilityLiveRegion="polite">
          <Body size={13} style={{ color: theme.status.success }}>{notice.text}</Body>
        </View>
      ) : null}
      {conflict ? (
        <ReconcilePanel busy={conflict.loading} onKeepDraft={keepDraft} onUseSaved={takeSaved} onRetry={loadLatest} onDiscard={discard}
          loadError={conflict.failed ? enquiriesLoadMessage(conflict.failed) : undefined}
          savedSummary={conflict.loading ? "Loading the saved version…" : savedSummary(saved)} />
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button label="Save changes" onPress={submit} busy={busy} disabled={!changes || !!conflict} />
        {changes && !conflict ? <Button label="Discard changes" variant="ghost" onPress={discard} disabled={busy} /> : null}
      </View>
    </Card>
  );
}

/**
 * The planning booking: "Open booking" when the bookings list (newest updated first, one page of
 * 100) holds one made from this enquiry, otherwise "Create planning booking". The create is
 * idempotent, so a booking the capped list missed is returned, not duplicated.
 */
function PlanningBooking({ enquiryId }: { enquiryId: string }) {
  const { api } = useSession();
  const router = useRouter();
  const params = { order: "updated" as const, limit: BOOKING_LOOKUP_LIMIT };
  const lookup = useStudioQuery(keys.bookingList(params), () => listBookings(api, params));
  const [made, setMade] = React.useState<BookingSummary | null>(null);
  const [error, setError] = React.useState("");
  const create = useStudioMutation(
    (eid: string) => createBooking(api, eid),
    (eid) => ({ kind: "createBooking", enquiryId: eid })
  );
  const found = made ?? bookingForEnquiry(lookup.data, enquiryId);
  const start = () => {
    setError("");
    create.mutate(enquiryId, { onSuccess: (b) => setMade(b), onError: (e) => setError(createBookingMessage(e)) });
  };
  const open = (b: BookingSummary) => router.push({ pathname: "/(admin)/bookings", params: { id: b.id } });

  return (
    <Card style={{ padding: 20, gap: 12 }}>
      <Eyebrow>Planning booking</Eyebrow>
      {found ? (
        <>
          <Body muted size={12.5}>{`${found.reference} has a booking. Planning bookings are not confirmed with the client.`}</Body>
          <Button label="Open booking" icon="arrow" onPress={() => open(found)} />
        </>
      ) : lookup.isPending ? (
        <Loading label="Checking for a booking" />
      ) : lookup.isError ? (
        <>
          <Alert text={bookingLookupMessage(lookup.error)} />
          <Button label="Check again" variant="ghost" busy={lookup.isFetching} onPress={() => { lookup.refetch(); }} />
        </>
      ) : (
        <>
          <Body muted size={12.5}>No booking found. A planning booking takes the enquiry's date and venue for studio planning; nothing is confirmed with the client.</Body>
          <Button label="Create planning booking" onPress={start} busy={create.isPending} />
        </>
      )}
      {error && !found ? <Alert text={error} /> : null}
    </Card>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  const { theme } = useTokens();
  return <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.5, fontSize: 9, color: theme.ink.tertiary }}>{children}</Text>;
}

function Loading({ label }: { label: string }) {
  const { theme } = useTokens();
  return (
    <View accessibilityLabel={label} style={{ width: "100%", minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 }}>
      <ActivityIndicator size="small" color={theme.brand.gold} />
      <Body muted size={13}>{`${label}…`}</Body>
    </View>
  );
}

function LoadError({ error, onRetry, busy, retryLabel, cursorList = false }: { error: unknown; onRetry: () => void; busy: boolean; retryLabel: string; cursorList?: boolean }) {
  return (
    <View style={{ width: "100%", gap: 10 }}>
      <Alert text={enquiriesLoadMessage(error, { cursorList })} />
      <Button label={retryLabel} variant="ghost" onPress={onRetry} busy={busy} />
    </View>
  );
}

function Alert({ text }: { text: string }) {
  const { theme, radius } = useTokens();
  return (
    <View accessibilityRole="alert" style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.xs, borderWidth: 1, borderColor: theme.status.warning, backgroundColor: theme.surface.inset }}>
      <Body size={12.5}>{text}</Body>
    </View>
  );
}
