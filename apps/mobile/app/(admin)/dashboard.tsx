/**
 * Studio dashboard — KPI strip, upcoming shoots and the in-progress phase lane, from the backend:
 * the counts from `GET /api/studio/dashboard` and `GET /api/studio/reporting`, the shoots from the
 * bookings list by planned date from today in Melbourne. Inquiries live on their own surface, so
 * nothing is duplicated here. Each request loads, fails and retries on its own, and a figure that has
 * not loaded is never shown as 0.
 *
 * Trimmed in step 2 (Task 10): the season revenue figure and all booking value; the recent activity
 * feed; each upcoming shoot's venue (the bookings list does not carry the location); the phase lane's
 * "Agreement Sent" and "Deposit Pending" columns (no booking state holds them).
 */
import React from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Display, Body, Card, Badge, Button } from "~/components/ui";
import { Alert, Loading, stageTone } from "~/components/BookingDetail";
import { LoadFailed } from "~/components/LoadFailed";
import { KidsOverview } from "~/components/KidsOverview";
import { useSession } from "~/state/session";
import { keys } from "~/query/keys";
import type { BookingState } from "~/query/keys";
import { useStudioQuery } from "~/query/QueryProvider";
import { calendarLabel, daysBetween, longDateLabel, localDateTime, melbourneToday } from "~/data/dates";
import { LADDER, phaseFor } from "~/data/shootPhases";
import type { LadderPhase } from "~/data/shootPhases";
import {
  listBookings, listUpcoming, bookingsLoadMessage, BOOKING_LOOKUP_LIMIT, UPCOMING_PAGES, type BookingSummary,
} from "~/api/studio/bookings";
import { countsLoadMessage, getDashboard, useReporting, type DashboardCounts } from "~/api/studio/reporting";

/** One tile. `value` is undefined until its request has answered; after a failed refresh it is the last one loaded. */
interface Kpi { id: string; label: string; value: number | undefined; failed: boolean; hint: string; accent?: boolean }

export default function Dashboard() {
  const { theme, space } = useTokens();
  const { fs, gutter, width } = useResponsive();
  const { api } = useSession();
  const kpiCols = width >= 760 ? 4 : width >= 340 ? 2 : 1;
  const counts = useStudioQuery(keys.dashboard(), () => getDashboard(api));
  const report = useReporting();
  const c = counts.data;
  const r = report.data;

  const fromCounts = (id: string, label: string, value: number | undefined, hint: string): Kpi => ({ id, label, value, hint, failed: counts.isError });
  const fromReport = (id: string, label: string, value: number | undefined, hint: string): Kpi => ({ id, label, value, hint, failed: report.isError });
  const kpis: Kpi[] = [
    fromCounts("active-enquiries", "Active enquiries", c?.active_enquiries, "not archived"),
    { ...fromReport("new", "New", r?.new_enquiries, "awaiting triage"), accent: true },
    fromReport("in-review", "In review", r?.in_review_enquiries, "with the studio"),
    fromReport("archived", "Archived", r?.archived_enquiries, "enquiries set aside"),
    fromCounts("bookings", "Bookings", c && Object.values(c.bookings).reduce((sum, n) => sum + n, 0), "at every stage"),
    fromCounts("planning", "Planning", c && (c.bookings.planning ?? 0), "not yet confirmed"),
    fromReport("clients", "Clients with access", r?.enabled_clients, "enabled accounts"),
    fromReport("grants", "Active access grants", r?.active_access_grants, "enquiries shared"),
  ];
  // Shown only when there are some, so an unknown stored status is never missing from the totals.
  if (r && r.unclassified_enquiries > 0) kpis.push(fromReport("unclassified", "Unclassified", r.unclassified_enquiries, "status needs correcting"));
  const spare = (kpiCols - (kpis.length % kpiCols)) % kpiCols;
  const basis = kpiCols === 4 ? "22%" : kpiCols === 2 ? "40%" : "100%";

  const failed = [counts, report].filter((q) => q.isError);
  return (
    <ScrollView contentContainerStyle={{ padding: gutter, gap: space.s5 }}>
      <View>
        <Eyebrow>{`Welcome back · ${longDateLabel(melbourneToday())}`}</Eyebrow>
        <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic", fontSize: 17, marginTop: 8, color: theme.ink.secondary }}>A view of the season.</Text>
      </View>
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {kpis.map((k) => (
            <View key={k.id} testID={`kpi-${k.id}`} style={{ flexGrow: 1, flexBasis: basis }}>
              <Card gold={k.accent} style={{ flexGrow: 1, padding: 14 }}>
                <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.4, fontSize: 9, color: k.accent ? theme.brand.gold : theme.ink.tertiary }}>{k.label}</Text>
                <Display size={30} style={{ marginTop: 10, color: k.accent ? theme.brand.gold : theme.ink.primary }}>{k.value !== undefined ? String(k.value) : k.failed ? "—" : "…"}</Display>
                <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic", fontSize: 13, marginTop: 4, color: theme.ink.tertiary }}>{k.value === undefined ? (k.failed ? "not loaded" : "loading") : k.failed ? "last loaded figure" : k.hint}</Text>
              </Card>
            </View>
          ))}
          {/* Keeps the last row's tiles the same width as the rows above. */}
          {Array.from({ length: spare }, (_, i) => <View key={i} style={{ flexGrow: 1, flexBasis: basis }} />)}
        </View>
        {failed.length ? (
          <LoadFailed text={countsLoadMessage(failed[0].error)} busy={failed.some((q) => q.isFetching)} onRetry={() => failed.forEach((q) => { q.refetch(); })} />
        ) : null}
        {/* The time is reporting's own, so it is shown only while neither request's figures are old. */}
        {r && report.isSuccess && counts.isSuccess ? <Body muted size={12}>{`Observed at ${localDateTime(r.observed_at)}`}</Body> : null}
      </View>

      <Upcoming />
      <PhaseLane counts={c} failed={counts.isError} />

      {/* Company-wide view: Kids operations surface here; Kids finance and child details never do. */}
      <KidsOverview kind="dashboard" />
    </ScrollView>
  );
}

/** The soonest 5 shoots from today in Melbourne, leaving out cancelled and delivered bookings. */
function Upcoming() {
  const { api } = useSession();
  const today = melbourneToday();
  const shoots = useStudioQuery(keys.upcomingBookings({ from: today }), () => listUpcoming(api, today));
  const rows = shoots.data?.items ?? [];
  const capped = !!shoots.data && !shoots.data.complete;
  return (
    <View testID="upcoming-shoots">
      <Eyebrow>Upcoming shoots</Eyebrow>
      <View style={{ marginTop: 12, gap: 10 }}>
        {shoots.isPending ? <Loading label="Loading shoots" /> : null}
        {shoots.isError ? <LoadFailed text={bookingsLoadMessage(shoots.error)} busy={shoots.isFetching} onRetry={() => { shoots.refetch(); }} /> : null}
        {rows.length ? (
          <Card style={{ overflow: "hidden" }}>
            {rows.map((b, i) => <ShootRow key={b.id} b={b} first={i === 0} today={today} />)}
          </Card>
        ) : null}
        {/* isSuccess, not data: after a failed refresh the old empty answer is still held. */}
        {shoots.isSuccess && !rows.length && !capped ? (
          <Card style={{ padding: 36, alignItems: "center" }}>
            <Display size={19}>No upcoming shoots.</Display>
          </Card>
        ) : null}
        {capped ? <Body muted size={12.5}>{`Only the first ${UPCOMING_PAGES * BOOKING_LOOKUP_LIMIT} planned bookings were checked. There may be more shoots.`}</Body> : null}
      </View>
    </View>
  );
}

function ShootRow({ b, first, today }: { b: BookingSummary; first: boolean; today: string }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const router = useRouter();
  const date = calendarLabel(b.scheduled_date);
  const [day, month] = date.split(" ");
  const phase = phaseFor(b.state).label;
  const days = daysBetween(today, b.scheduled_date);
  const away = days <= 0 ? "Today" : days === 1 ? "In 1 day" : `In ${days} days`;
  return (
    <Pressable testID={`upcoming-${b.id}`} onPress={() => router.push({ pathname: "/(admin)/bookings", params: { id: b.id } })}
      accessibilityRole="button" accessibilityLabel={`${b.client_name}, ${b.event_type}, ${date}, ${phase}`}
      style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderTopWidth: first ? 0 : 1, borderColor: theme.border.subtle }}>
      <View style={{ width: 46, alignItems: "center", borderRightWidth: 1, borderColor: theme.border.subtle, paddingRight: 12 }}>
        <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 22, color: theme.brand.gold }}>{day}</Text>
        <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", fontSize: 9, letterSpacing: 1, color: theme.ink.tertiary }}>{month}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13), color: theme.ink.primary }}>{b.client_name}</Text>
        {/* Two lines: the date must not be cut off beside a long phase at phone width. */}
        <Text numberOfLines={2} style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: theme.ink.tertiary }}>{`${b.event_type} · ${date}`}</Text>
      </View>
      <View style={{ alignItems: "flex-end", flexShrink: 0, maxWidth: "45%", gap: 6 }}>
        <Badge label={phase} tone={stageTone(b.state)} />
        <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.4, fontSize: 9, color: theme.ink.tertiary }}>{away}</Text>
      </View>
    </Pressable>
  );
}

/** The ladder past "Inquiry Received" (its bookings are the Planning tile). */
const LANE: LadderPhase[] = LADDER.slice(1);
const LANE_STATES: BookingState[] = LANE.flatMap((p) => p.states);
const LANE_NAMES = 3;

/**
 * The phase lane: how many bookings sit at each phase, from the dashboard counts, with the clients of
 * the latest few. A stage's names are read only when the counts say it has bookings. The two come from
 * different requests, so a stage never shows more names than its count. When the counts fail to refresh,
 * the old ones stay, marked as such, and the heading claims no number of projects.
 */
function PhaseLane({ counts, failed }: { counts: DashboardCounts | undefined; failed: boolean }) {
  const { theme } = useTokens();
  const { api } = useSession();
  const countOf = (states: BookingState[]) => states.reduce((sum, s) => sum + (counts?.bookings[s] ?? 0), 0);
  // LANE_STATES never changes, so these are the same hooks, in the same order, on every render.
  const lists = LANE_STATES.map((state) => {
    const params = { state, order: "updated" as const, limit: LANE_NAMES };
    return { state, query: useStudioQuery(keys.bookingList(params), () => listBookings(api, params), { enabled: countOf([state]) > 0 }) };
  });
  const active = countOf(LANE_STATES.filter((s) => s !== "delivered"));
  const broken = lists.filter((l) => l.query.isError && countOf([l.state]) > 0);
  return (
    <View>
      <Eyebrow>{counts && !failed ? `In progress · ${active} active project${active === 1 ? "" : "s"}` : "In progress"}</Eyebrow>
      {counts && failed ? <Body muted size={12} style={{ marginTop: 6 }}>Last loaded figures.</Body> : null}
      {!counts ? (
        <View style={{ marginTop: 12 }}>{failed ? <Body muted size={13}>The phase counts could not be loaded.</Body> : <Loading label="Loading phases" />}</View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }}>
          <View style={{ flexDirection: "row", gap: 1, backgroundColor: theme.border.subtle }}>
            {LANE.map((p) => {
              const total = countOf(p.states);
              const names = lists.filter((l) => p.states.includes(l.state)).flatMap((l) => (l.query.data?.items ?? []).slice(0, countOf([l.state])))
                .sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, LANE_NAMES);
              return (
                <View key={p.key} testID={`phase-lane-${p.key}`} style={{ width: 150, minHeight: 150, padding: 14, backgroundColor: theme.surface.raised }}>
                  <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.6, fontSize: 9, lineHeight: 13, minHeight: 26, color: theme.brand.gold }}>{p.label}</Text>
                  <Display size={26} style={{ marginTop: 10, marginBottom: 12, color: theme.brand.gold }}>{String(total)}</Display>
                  <View style={{ gap: 6 }}>
                    {names.map((b) => (
                      <Text key={b.id} numberOfLines={1} style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 12.5, color: theme.ink.secondary, paddingVertical: 4, paddingHorizontal: 8, backgroundColor: theme.surface.inset, borderWidth: 1, borderColor: theme.border.subtle }}>{b.client_name}</Text>
                    ))}
                    {names.length && total > names.length ? <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10, color: theme.ink.tertiary }}>{`+ ${total - names.length} more`}</Text> : null}
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
      {broken.length ? (
        <View style={{ marginTop: 12 }}>
          <LoadFailed text="Some client names could not be loaded." busy={broken.some((l) => l.query.isFetching)} onRetry={() => broken.forEach((l) => { l.query.refetch(); })} />
        </View>
      ) : null}
    </View>
  );
}
