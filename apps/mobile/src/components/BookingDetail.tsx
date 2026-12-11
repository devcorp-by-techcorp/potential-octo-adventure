/**
 * BookingDetail — one booking from the backend (`GET /api/studio/bookings/{id}`). Rendered inline
 * as a detail PANE on wide screens and inside a bottom-sheet Modal on compact screens (see
 * bookings.tsx).
 *
 * The planned date, location and private staff note are edited as a draft and saved against the
 * revision the draft started from; a stale save (409) keeps the draft and shows ReconcilePanel.
 * Stage actions send the real state change (`PATCH` with `state`) and show the backend's words when
 * it refuses one, as it does planning → confirmed until the evidence checks exist. They wait while
 * detail edits are unsaved, as the web portal does.
 *
 * Trimmed in step 2 (Task 7): the package, time of day, the venue line's "· VIC", the Payment card
 * (total, retainer paid, balance due), "Booked by", the client brief notes, and the "Documents" and
 * "Brief" buttons. Bookings hold none of these.
 */
import React from "react";
import { View, Text, TextInput, ActivityIndicator } from "react-native";
import { useTokens } from "~/theme/useTokens";
import { Eyebrow, Display, Body, Card, Button } from "~/components/ui";
import { ReconcilePanel } from "~/components/ReconcilePanel";
import { ApiError } from "~/api/client";
import { useSession } from "~/state/session";
import { keys } from "~/query/keys";
import type { BookingState } from "~/query/keys";
import { useStudioQuery, useStudioMutation } from "~/query/QueryProvider";
import { calendarLabel, daysBetween, melbourneDateTime, melbourneToday } from "~/data/dates";
import {
  getBooking, updateBooking, stageActions, bookingChanges, bookingSavedSummary, isCalendarDate, bookingsLoadMessage, bookingLinkInvalid,
  bookingSaveMessage, bookingMoveMessage, BOOKING_STATE_LABELS, DATE_FORMAT_MESSAGE, LOCATION_LIMIT, STAFF_NOTE_LIMIT,
  type BookingDetail as Booking, type BookingBase, type BookingDraft, type BookingUpdate,
} from "~/api/studio/bookings";

/** A stage in words; anything outside the seven stages is shown as stored. */
export const stageLabel = (state: string) =>
  Object.prototype.hasOwnProperty.call(BOOKING_STATE_LABELS, state) ? BOOKING_STATE_LABELS[state as BookingState] : state;
export const stageTone = (state: string) =>
  (state === "planning" ? "warning" : state === "cancelled" ? "muted" : state === "delivered" ? "gold" : "success") as "warning" | "muted" | "gold" | "success";

/** "2000" -> "2,000", without Intl (Hermes). */
const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Days from today in Melbourne to the planned date, from the date strings alone. */
function countdown(iso: string): string {
  const n = daysBetween(melbourneToday(), iso);
  if (n === 0) return "Today";
  const days = Math.abs(n) === 1 ? "1 day" : `${Math.abs(n)} days`;
  return n > 0 ? days : `${days} ago`;
}

/** The later of the cached booking and a write's own result: never step back a revision. */
const newer = (cached: Booking | undefined, written: Booking | null): Booking | undefined =>
  written && written.id === cached?.id && written.revision > cached.revision ? written : cached ?? undefined;

/**
 * `onDirtyChange` hears whether the booking holds unsaved detail edits (or a conflict being
 * reconciled), so the screen can refuse to close or switch away from them.
 */
export function BookingDetail({ id, onDirtyChange }: { id: string; onDirtyChange?: (dirty: boolean) => void }) {
  const { theme } = useTokens();
  const { api } = useSession();
  const q = useStudioQuery(keys.bookingDetail(id), () => getBooking(api, id));
  // A save or move's own result, until the refetch it triggers catches up.
  const [written, setWritten] = React.useState<Booking | null>(null);
  const b = newer(q.data, written);

  if (!b) {
    return (
      <View testID="booking-detail" style={{ gap: 12 }}>
        {q.isPending ? <Loading label="Loading booking" /> : null}
        {q.isError ? (
          <View style={{ gap: 10 }}>
            <Alert text={bookingsLoadMessage(q.error)} />
            {/* A link the backend refuses (not a booking id) cannot load on a retry. */}
            {bookingLinkInvalid(q.error) ? null : <Button label="Try again" variant="ghost" busy={q.isFetching} onPress={() => { q.refetch(); }} />}
          </View>
        ) : null}
      </View>
    );
  }

  const facts: [string, string][] = [
    ["Client", b.client_name], ["Event", b.event_type], ["Planned date", calendarLabel(b.scheduled_date)],
    ["Location", b.location || "Not set"], ["Revision", String(b.revision)], ["Last updated", melbourneDateTime(b.updated_at)],
  ];

  return (
    <View testID="booking-detail" style={{ gap: 12 }}>
      <View>
        <Eyebrow>Booking detail</Eyebrow>
        <Display size={28} style={{ marginTop: 4 }}>{b.client_name}</Display>
        <Body muted size={12.5} style={{ marginTop: 2 }}>{`${b.event_type} · ${calendarLabel(b.scheduled_date)}`}</Body>
        <Text selectable style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11, color: theme.ink.tertiary, marginTop: 4 }}>{b.reference}</Text>
      </View>

      <View style={{ flexDirection: "row", gap: 12 }}>
        <Card style={{ flex: 1, padding: 16 }}>
          <Label>Countdown</Label>
          <Display size={26} style={{ marginTop: 2 }}>{countdown(b.scheduled_date)}</Display>
        </Card>
        <Card style={{ flex: 1, padding: 16 }}>
          <Label>Stage</Label>
          <Display size={26} style={{ marginTop: 2 }}>{stageLabel(b.state)}</Display>
        </Card>
      </View>

      <Card style={{ padding: 16 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {facts.map(([k, v]) => (
            <View key={k} style={{ flexGrow: 1, flexBasis: 110 }}>
              <Label>{k}</Label>
              <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: theme.ink.primary, marginTop: 2 }}>{v}</Text>
            </View>
          ))}
        </View>
      </Card>

      <Editor key={b.id} saved={b} reload={q.refetch} onWritten={setWritten} onDirtyChange={onDirtyChange} />

      <Card style={{ padding: 16, gap: 8 }}>
        <Label>History</Label>
        {b.history.map((event, i) => (
          <View key={`${event.at}-${i}`} style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8, paddingTop: i ? 6 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: theme.border.subtle }}>
            <Text style={{ flex: 1, minWidth: 160, fontFamily: "Inter_500Medium", fontSize: 12.5, color: theme.ink.primary }}>
              {event.from ? `${stageLabel(event.from)} → ${stageLabel(event.to)}` : `Created as ${stageLabel(event.to)}`}
            </Text>
            <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: theme.ink.tertiary }}>{melbourneDateTime(event.at)}</Text>
          </View>
        ))}
      </Card>
    </View>
  );
}

interface Conflict { loading: boolean; failed: unknown }
type Notice = { ok: boolean; text: string } | null;
interface Move { to: BookingState; revision: number }
const draftOf = (b: BookingBase): BookingDraft => ({ scheduled_date: b.scheduled_date, location: b.location, staff_note: b.staff_note });

/**
 * The editable details and the stage actions. Fresh data replaces the form only while it holds no
 * unsaved change and no conflict is being reconciled; a failed save keeps the draft and says why,
 * and "Booking details saved." shows only once the backend has saved it.
 */
function Editor({ saved, reload, onWritten, onDirtyChange }: {
  saved: Booking;
  reload: () => Promise<{ isError: boolean; error: unknown }>;
  onWritten: (b: Booking) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { theme, radius } = useTokens();
  const { api } = useSession();
  const id = saved.id;
  const [base, setBase] = React.useState<BookingBase>(saved);
  const [draft, setDraft] = React.useState<BookingDraft>(draftOf(saved));
  const [conflict, setConflict] = React.useState<Conflict | null>(null);
  const [notice, setNotice] = React.useState<Notice>(null);
  const [moveNotice, setMoveNotice] = React.useState<Notice>(null);
  const [moving, setMoving] = React.useState<BookingState | null>(null);
  const changes = bookingChanges(base, draft);
  const clean = changes === null;
  const save = useStudioMutation((body: BookingUpdate) => updateBooking(api, id, body), () => ({ kind: "bookingUpdate", bookingId: id }));
  const move = useStudioMutation((m: Move) => updateBooking(api, id, { expected_revision: m.revision, state: m.to }), () => ({ kind: "bookingUpdate", bookingId: id }));
  const busy = save.isPending || move.isPending;

  React.useEffect(() => {
    // Never step back: right after a write the cached copy can still be the older revision.
    if (conflict || !clean || saved.revision < base.revision) return;
    setBase(saved);
    setDraft(draftOf(saved));
    // The draft and base are read as they are now; only these three should run it.
  }, [saved, clean, conflict]);

  const edit = (next: Partial<BookingDraft>) => { setDraft((d) => ({ ...d, ...next })); setNotice(null); setMoveNotice(null); };
  // The latest saved version, read after a 409 and again on "Try again" if that read failed.
  const loadLatest = () => {
    setConflict((c) => (c ? { loading: true, failed: c.failed } : c));
    reload().then((r) => setConflict((c) => (c ? { loading: false, failed: r.isError ? r.error : null } : c)));
  };
  const submit = () => {
    if (!changes || conflict) return;
    if (changes.scheduled_date !== undefined && !isCalendarDate(changes.scheduled_date)) { setNotice({ ok: false, text: DATE_FORMAT_MESSAGE }); return; }
    setNotice(null); setMoveNotice(null);
    save.mutate(changes, {
      onSuccess: (result) => { onWritten(result); setBase(result); setDraft(draftOf(result)); setNotice({ ok: true, text: "Booking details saved." }); },
      onError: (error) => {
        // A save sends no stage, so its only 409 is the revision check.
        if (error instanceof ApiError && error.kind === "conflict") { setConflict({ loading: true, failed: null }); loadLatest(); }
        else setNotice({ ok: false, text: bookingSaveMessage(error) });
      },
    });
  };
  const discard = () => { setDraft(draftOf(base)); setNotice(null); };
  // Keep only what the user changed: a field still equal to its base takes the saved value, so the
  // next save cannot revert a colleague's change to it.
  const keepDraft = () => {
    setDraft((d) => ({
      scheduled_date: d.scheduled_date === base.scheduled_date ? saved.scheduled_date : d.scheduled_date,
      location: d.location === base.location ? saved.location : d.location,
      staff_note: d.staff_note === base.staff_note ? saved.staff_note : d.staff_note,
    }));
    setBase(saved); setConflict(null); setNotice(null);
  };
  // While the latest version cannot be loaded, the draft can still be dropped (back to the version
  // it started from, which fresh data then replaces), so the sheet can always be closed.
  const dropDraft = () => { setDraft(draftOf(base)); setConflict(null); setNotice(null); };
  const takeSaved = () => { setBase(saved); setDraft(draftOf(saved)); setConflict(null); setNotice(null); };
  const blocked = !clean || !!conflict;
  React.useEffect(() => { onDirtyChange?.(blocked); }, [blocked, onDirtyChange]);
  React.useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  const changeStage = (to: BookingState) => {
    if (blocked) return;
    const started = move.mutate({ to, revision: saved.revision }, {
      onSuccess: (result) => { onWritten(result); setMoveNotice({ ok: true, text: `Booking moved to ${stageLabel(result.state)}.` }); },
      onError: (error) => {
        setMoveNotice({ ok: false, text: bookingMoveMessage(error) });
        // The backend kept the booking as it holds it: show that.
        if (error instanceof ApiError && error.kind === "conflict") reload();
      },
      onSettled: () => setMoving(null),
    });
    if (started) { setMoving(to); setMoveNotice(null); setNotice(null); }
  };
  const input = { borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs, backgroundColor: theme.surface.raised, color: theme.ink.primary, fontSize: 15 };

  return (
    <>
      <Card style={{ padding: 16, gap: 10 }}>
        <View>
          <Eyebrow>Booking details</Eyebrow>
          <Body muted size={12.5} style={{ marginTop: 6 }}>Private to the studio. A planning booking does not reserve a date.</Body>
        </View>
        <Label>Planned date</Label>
        <TextInput value={draft.scheduled_date} onChangeText={(v) => edit({ scheduled_date: v.trim() })} editable={!busy} maxLength={10}
          accessibilityLabel="Planned date" placeholder="YYYY-MM-DD" placeholderTextColor={theme.ink.tertiary} keyboardType="numbers-and-punctuation"
          autoCapitalize="none" autoCorrect={false} style={{ ...input, minHeight: 46, paddingHorizontal: 12 }} />
        <Label>Location</Label>
        <TextInput value={draft.location} onChangeText={(location) => edit({ location })} editable={!busy} maxLength={LOCATION_LIMIT}
          accessibilityLabel="Location" placeholder="Venue or studio" placeholderTextColor={theme.ink.tertiary}
          style={{ ...input, minHeight: 46, paddingHorizontal: 12 }} />
        <Label>Private staff note</Label>
        <TextInput value={draft.staff_note} onChangeText={(staff_note) => edit({ staff_note })} editable={!busy} multiline numberOfLines={4} maxLength={STAFF_NOTE_LIMIT}
          accessibilityLabel="Private staff note" placeholder="Shared with studio staff only" placeholderTextColor={theme.ink.tertiary}
          style={{ ...input, minHeight: 100, padding: 12, textAlignVertical: "top" }} />
        <Body muted size={12}>{`${grouped(draft.staff_note.length)} / ${grouped(STAFF_NOTE_LIMIT)}`}</Body>
        {notice && !notice.ok ? <Alert text={notice.text} /> : null}
        {notice && notice.ok ? (
          <View accessibilityLiveRegion="polite"><Body size={13} style={{ color: theme.status.success }}>{notice.text}</Body></View>
        ) : null}
        {conflict ? (
          <ReconcilePanel busy={conflict.loading} onKeepDraft={keepDraft} onUseSaved={takeSaved} onRetry={loadLatest} onDiscard={dropDraft}
            loadError={conflict.failed ? bookingsLoadMessage(conflict.failed) : undefined}
            savedSummary={conflict.loading ? "Loading the saved version…" : bookingSavedSummary(saved)} />
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button label="Save booking details" onPress={submit} busy={save.isPending} disabled={!changes || !!conflict || move.isPending} />
          {changes && !conflict ? <Button label="Discard changes" variant="ghost" onPress={discard} disabled={busy} /> : null}
        </View>
      </Card>

      <Card style={{ padding: 16, gap: 10 }}>
        <Label>Change the stage</Label>
        {blocked ? <Body muted size={12.5}>Save or discard your detail changes before changing the booking stage.</Body> : null}
        {moveNotice && !moveNotice.ok ? <Alert text={moveNotice.text} /> : null}
        {moveNotice && moveNotice.ok ? (
          <View accessibilityLiveRegion="polite"><Body size={13} style={{ color: theme.status.success }}>{moveNotice.text}</Body></View>
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {stageActions(saved.state).map((a) => (
            <Button key={a.label} label={a.label} variant={a.primary ? "primary" : "ghost"} icon={a.primary ? "check" : undefined}
              busy={moving === a.to} disabled={blocked || busy} onPress={() => changeStage(a.to)} />
          ))}
        </View>
      </Card>
    </>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  const { theme } = useTokens();
  return <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.4, fontSize: 9, color: theme.ink.tertiary }}>{children}</Text>;
}

export function Loading({ label }: { label: string }) {
  const { theme } = useTokens();
  return (
    <View accessibilityLabel={label} style={{ width: "100%", minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 }}>
      <ActivityIndicator size="small" color={theme.brand.gold} />
      <Body muted size={13}>{`${label}…`}</Body>
    </View>
  );
}

export function Alert({ text }: { text: string }) {
  const { theme, radius } = useTokens();
  return (
    <View accessibilityRole="alert" style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.xs, borderWidth: 1, borderColor: theme.status.warning, backgroundColor: theme.surface.inset }}>
      <Body size={12.5}>{text}</Body>
    </View>
  );
}
