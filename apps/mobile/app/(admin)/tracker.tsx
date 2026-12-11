/**
 * Shoot Tracker — the studio's phase ladder, from the backend (`GET /api/studio/bookings`, by planned
 * date, 25 to a page by cursor). A booking's phase follows its stage (`src/data/shootPhases.ts`), and
 * moving it along the ladder is the booking's real stage change (`PATCH` with `state`), the same move
 * the Bookings detail makes. "Confirm booking" is live: the backend refuses it (409) until the
 * evidence checks exist, and its words are shown. Cancelled bookings sit apart, with "Reopen to
 * planning".
 *
 * On wide screens a summary of the chosen booking sits beside the list.
 *
 * Trimmed in step 2 (Task 8): the "Agreement Sent", "Deposit Pending" and "Archived" phases (no
 * booking state holds them), and setting a phase by tapping a rung, independent of the booking's
 * stage. The intro no longer says the client's portal reads the phase: the client portal keeps its
 * seeded phase tracker until step 3.
 */
import React from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Display, Body, Card, Button } from "~/components/ui";
import { Icon } from "~/components/Icon";
import { Alert, Loading } from "~/components/BookingDetail";
import { KidsOverview } from "~/components/KidsOverview";
import { ApiError } from "~/api/client";
import { useSession } from "~/state/session";
import { keys } from "~/query/keys";
import type { BookingState } from "~/query/keys";
import { useStudioQuery, useStudioMutation } from "~/query/QueryProvider";
import { calendarLabel } from "~/data/dates";
import { LADDER, TRACKER_ACTIONS, phaseFor } from "~/data/shootPhases";
import {
  listBookings, getBooking, updateBooking, bookingsLoadMessage, bookingMoveMessage, NEXT_STATE, type BookingSummary,
} from "~/api/studio/bookings";

const PAGE = 25;
const NOTE = "New bookings stay at Inquiry Received until confirmation checks are available.";

interface Move { id: string; to: BookingState; revision: number }
/** `revision`: the booking's revision the notice speaks for (a success: the move's result). */
type Notice = { ok: boolean; text: string; revision: number } | null;

/** The booking's one move along the ladder (or the reopen), in the spec's words; never "Cancel booking". */
const nextMove = (state: BookingState) => {
  const to = NEXT_STATE[state];
  const label = TRACKER_ACTIONS[state];
  return to && label ? { label, to } : null;
};

export default function Tracker() {
  const { theme, space } = useTokens();
  const { gutter, width } = useResponsive();
  const { api } = useSession();
  const showAside = width >= 1040;

  const [cursor, setCursor] = React.useState<string | undefined>(undefined);
  const listParams = { order: "scheduled" as const, cursor, limit: PAGE };
  const list = useStudioQuery(keys.bookingList(listParams), () => listBookings(api, listParams));
  // A move's own result, until the refetch it triggers catches up: never step back a revision.
  const [written, setWritten] = React.useState<Record<string, BookingSummary>>({});
  const rows = (list.data?.items ?? []).map((b) => {
    const w = written[b.id];
    return w && w.revision > b.revision ? w : b;
  });
  const onLadder = rows.filter((b) => b.state !== "cancelled");
  const cancelled = rows.filter((b) => b.state === "cancelled");
  const nextCursor = list.data?.next_cursor ?? null;
  const firstPage = cursor === undefined;

  const [focusId, setFocusId] = React.useState<string | null>(null);
  const focus = rows.find((b) => b.id === focusId) ?? rows[0];

  // One move at a time across the tracker. Each booking keeps its own notice, held here by booking
  // id, so it survives the card moving between the ladder and the Cancelled group, and a move on one
  // booking never clears another's. A success holds only while the row still shows the revision it
  // reported: once the booking changes elsewhere, "Moved to …" would be stale. An error stays (after a
  // stale 409 the refetch raises the revision, and the backend's words must remain).
  const [notices, setNotices] = React.useState<Record<string, Notice>>({});
  const setNotice = (id: string, notice: Notice) => setNotices((n) => ({ ...n, [id]: notice }));
  const [moving, setMoving] = React.useState<string | null>(null);
  const move = useStudioMutation(
    (m: Move) => updateBooking(api, m.id, { expected_revision: m.revision, state: m.to }),
    (m) => ({ kind: "bookingUpdate", bookingId: m.id }),
  );
  const advance = (b: BookingSummary, to: BookingState) => {
    const started = move.mutate({ id: b.id, to, revision: b.revision }, {
      onSuccess: (result) => {
        setWritten((w) => ({ ...w, [result.id]: result }));
        setNotice(b.id, { ok: true, text: `Moved to ${phaseFor(result.state).label}.`, revision: result.revision });
      },
      onError: (error) => {
        setNotice(b.id, { ok: false, text: bookingMoveMessage(error), revision: b.revision });
        // Show the bookings as the backend holds them: after a refused or stale move (409), or when
        // the booking is gone (404).
        if (error instanceof ApiError && (error.kind === "conflict" || error.kind === "not_found")) list.refetch();
      },
      onSettled: () => setMoving(null),
    });
    if (started) { setMoving(b.id); setNotice(b.id, null); }
  };

  const noticeFor = (b: BookingSummary): Notice => {
    const n = notices[b.id] ?? null;
    return n && n.ok && n.revision !== b.revision ? null : n;
  };
  const card = (b: BookingSummary) => (
    <TrackerCard key={b.id} b={b} focused={showAside && focus?.id === b.id} onFocus={showAside ? () => setFocusId(b.id) : undefined}
      busy={moving === b.id} disabled={move.isPending} notice={noticeFor(b)} onMove={(to) => advance(b, to)} />
  );

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, gap: space.s5 }}>
      <View style={{ flexDirection: showAside ? "row" : "column", gap: space.s5, alignItems: "flex-start" }}>
        <View style={{ flex: 1, minWidth: 0, width: showAside ? undefined : "100%" }}>
          <Eyebrow>Client pipeline</Eyebrow>
          <Body muted size={13} style={{ marginTop: 8 }}>Each booking's phase follows its stage. Moving a booking along the ladder changes its stage.</Body>
          <Body muted size={13} style={{ marginTop: 4 }}>{NOTE}</Body>
          <View testID="tracker-list" style={{ marginTop: 16, gap: 12 }}>
            {list.isPending ? <Loading label={firstPage ? "Loading bookings" : "Loading the next page"} /> : null}
            {list.isError ? (
              <View style={{ gap: 10 }}>
                <Alert text={bookingsLoadMessage(list.error, { cursorList: true })} />
                <Button label={firstPage ? "Try again" : "First page"} variant="ghost" busy={list.isFetching}
                  onPress={() => { if (firstPage) list.refetch(); else setCursor(undefined); }} />
              </View>
            ) : null}
            {onLadder.map(card)}
            {cancelled.length ? (
              <View testID="tracker-cancelled" style={{ gap: 12, marginTop: onLadder.length ? 8 : 0 }}>
                <Eyebrow color={theme.ink.tertiary}>Cancelled</Eyebrow>
                {cancelled.map(card)}
              </View>
            ) : null}
            {list.isSuccess && !rows.length ? (
              <Card style={{ padding: 36, alignItems: "center", gap: 6 }}>
                <Display size={19}>{firstPage ? "No bookings yet." : "No more bookings."}</Display>
                {firstPage ? <Body muted size={12.5} style={{ textAlign: "center" }}>Create a planning booking from an enquiry.</Body> : null}
              </Card>
            ) : null}
            {list.isSuccess && (!firstPage || nextCursor) ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
                {!firstPage ? <Button label="First page" variant="ghost" onPress={() => setCursor(undefined)} /> : null}
                {nextCursor ? <Button label="Next page" variant="ghost" onPress={() => setCursor(nextCursor)} /> : null}
              </View>
            ) : null}
          </View>
        </View>

        {showAside && focus ? <Summary b={focus} /> : null}
      </View>
      <KidsOverview kind="tracker" />
    </ScrollView>
  );
}

function TrackerCard({ b, focused, onFocus, busy, disabled, notice, onMove }: {
  b: BookingSummary; focused: boolean; onFocus?: () => void; busy: boolean; disabled: boolean; notice: Notice; onMove: (to: BookingState) => void;
}) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const phase = phaseFor(b.state);
  const next = nextMove(b.state);
  const head = (
    <>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, marginBottom: phase.index === null ? 0 : 16 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13.5), color: theme.ink.primary }}>{b.client_name}</Text>
          <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic", fontSize: 13, color: theme.ink.tertiary, marginTop: 2 }}>{`${b.event_type} · ${calendarLabel(b.scheduled_date)}`}</Text>
        </View>
        <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.2, fontSize: 9.5, color: phase.index === null ? theme.ink.tertiary : theme.brand.gold, maxWidth: "40%", textAlign: "right" }}>{phase.label}</Text>
      </View>
      {phase.index === null ? null : <Ladder at={phase.index} label={phase.label} />}
    </>
  );
  return (
    <View testID={`tracker-booking-${b.id}`}>
      <Card style={{ padding: 20, gap: 14, borderColor: focused ? theme.border.gold : theme.border.subtle }}>
        {onFocus ? (
          <Pressable onPress={onFocus} accessibilityRole="button" accessibilityLabel={`Show ${b.client_name} in the summary`}>{head}</Pressable>
        ) : <View>{head}</View>}
        {next ? (
          <Button label={next.label} variant={b.state === "cancelled" ? "ghost" : "primary"} icon={b.state === "cancelled" ? undefined : "check"}
            busy={busy} disabled={disabled} onPress={() => onMove(next.to)} />
        ) : null}
        {notice && !notice.ok ? <Alert text={notice.text} /> : null}
        {notice && notice.ok ? (
          <View accessibilityLiveRegion="polite"><Body size={13} style={{ color: theme.status.success }}>{notice.text}</Body></View>
        ) : null}
      </Card>
    </View>
  );
}

/** The five rungs, read-only: a booking moves along them only by its stage. */
function Ladder({ at, label }: { at: number; label: string }) {
  const { theme } = useTokens();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={`Phase ${at + 1} of ${LADDER.length}: ${label}`}
      accessibilityValue={{ min: 1, max: LADDER.length, now: at + 1 }} style={{ flexDirection: "row", gap: 4 }}>
      {LADDER.map((p, i) => (
        <View key={p.key} style={{ flex: 1, minWidth: 0, height: 40, alignItems: "center", justifyContent: "center", gap: 4, borderRadius: 2,
          backgroundColor: i <= at ? theme.brand.goldMuted : theme.surface.inset,
          borderWidth: 1, borderColor: i === at ? theme.brand.gold : i < at ? theme.border.gold : theme.border.default }}>
          <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: i <= at ? theme.brand.gold : theme.border.default }} />
          <Text numberOfLines={1} style={{ fontFamily: "Inter_500Medium", fontSize: 8, letterSpacing: 0.8, textTransform: "uppercase", color: i <= at ? theme.brand.gold : theme.ink.tertiary }}>{p.label.split(" ")[0]}</Text>
        </View>
      ))}
    </View>
  );
}

/** The chosen booking beside the list (wide screens): its location from the detail, and the ladder. */
function Summary({ b }: { b: BookingSummary }) {
  const { theme } = useTokens();
  const { api } = useSession();
  const detail = useStudioQuery(keys.bookingDetail(b.id), () => getBooking(api, b.id));
  const phase = phaseFor(b.state);
  const location = detail.data ? detail.data.location || "Location not set" : null;
  const label = { fontFamily: "Inter_600SemiBold", textTransform: "uppercase" as const, letterSpacing: 1.6, fontSize: 9, color: theme.ink.tertiary };
  return (
    <View testID="tracker-summary" style={{ width: 340 }}>
      <Card style={{ padding: 22 }}>
        <Text style={label}>{b.event_type}</Text>
        <Display size={22} style={{ marginTop: 6 }}>{b.client_name}</Display>
        <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic", fontSize: 13.5, color: theme.ink.tertiary, marginTop: 4 }}>
          {location ? `${calendarLabel(b.scheduled_date)} · ${location}` : calendarLabel(b.scheduled_date)}
        </Text>
        {detail.isError ? <Body muted size={12} style={{ marginTop: 4 }}>The location could not be loaded.</Body> : null}
        <Text selectable style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 10.5, color: theme.ink.tertiary, marginTop: 4 }}>{b.reference}</Text>
        <View style={{ height: 1, backgroundColor: theme.border.subtle, marginVertical: 18 }} />
        <Text style={[label, { marginBottom: 10 }]}>Phase history</Text>
        {phase.index === null ? (
          <Body muted size={12.5} style={{ marginBottom: 10 }}>Cancelled, apart from the ladder. Reopen it to planning to return it to Inquiry Received.</Body>
        ) : null}
        <View style={{ gap: 1 }}>
          {LADDER.map((p, i) => {
            const at = phase.index;
            const reached = at !== null && i <= at;
            const current = at === i;
            return (
              <View key={p.key} style={{ paddingVertical: 11, paddingHorizontal: 12, borderLeftWidth: 2, borderLeftColor: current ? theme.brand.gold : "transparent",
                backgroundColor: current ? theme.brand.goldMuted : theme.surface.inset }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <View style={{ width: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center", borderWidth: 1,
                    borderColor: reached ? theme.brand.gold : theme.border.default, backgroundColor: reached ? theme.brand.gold : "transparent" }}>
                    {at !== null && i < at ? <Icon name="check" size={9} stroke={3} color={theme.ink.inverse} /> : null}
                  </View>
                  <Text style={{ flex: 1, fontFamily: "Inter_500Medium", fontSize: 11.5, letterSpacing: 0.8, textTransform: "uppercase", color: reached ? theme.brand.goldHover : theme.ink.tertiary }}>
                    {current ? phase.label : p.label}
                  </Text>
                </View>
                {current ? <Body muted size={12} style={{ marginTop: 6, marginLeft: 28 }}>{p.description}</Body> : null}
              </View>
            );
          })}
        </View>
      </Card>
    </View>
  );
}
