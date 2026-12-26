/**
 * Client home — the booking that matters now, its phase, anything else the studio has shared, and
 * quick access. Bookings and enquiries come from the backend. A date is counted down to only once
 * the studio has confirmed the booking; until then it is shown as planned.
 */
import React from "react";
import { View, Text, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { useLuma } from "~/components/Luma";
import { useSession } from "~/state/session";
import { useClientQuery } from "~/query/QueryProvider";
import { keys } from "~/query/keys";
import { firstNames } from "~/data/greeting";
import { calendarLabel, daysBetween, longDateLabel, melbourneToday } from "~/data/dates";
import { LADDER, phaseFor } from "~/data/shootPhases";
import { awaitingEnquiries, leadBooking, listMyBookings, listMyEnquiries, portalLoadMessage } from "~/api/clientPortal";
import type { MyBooking } from "~/api/clientPortal";
import { Loading } from "~/components/BookingDetail";
import { LoadFailed } from "~/components/LoadFailed";
import { Eyebrow, Display, Body, Card, Button } from "~/components/ui";
import { Icon, IconName } from "~/components/Icon";

const QUICK: { title: string; sub: string; icon: IconName; href: string }[] = [
  { title: "Inbox", sub: "Messages with the studio", icon: "inbox", href: "/(client)/inbox" },
  { title: "Pre-shoot intake", sub: "Help us plan your day", icon: "clipboard", href: "/(client)/intake" },
  { title: "Your gallery", sub: "Your finished images", icon: "image", href: "/(client)/gallery" },
  { title: "Print collection", sub: "Frames sized for fine-art print", icon: "gallery", href: "/(client)/prints" },
];

export default function Home() {
  const { theme, space } = useTokens();
  const { fs, gutter, width } = useResponsive();
  const router = useRouter();
  const luma = useLuma();
  const { api, identity } = useSession();
  const bookings = useClientQuery(keys.myBookings(), () => listMyBookings(api));
  const enquiries = useClientQuery(keys.myEnquiries(), () => listMyEnquiries(api));
  const twoCol = width >= 620;
  const qCols = width >= 720 ? 4 : width >= 440 ? 2 : 1;

  const failed = [bookings, enquiries].filter((q) => q.isError);
  const loaded = bookings.data && enquiries.data;
  const lead = leadBooking(bookings.data ?? [], melbourneToday());
  const others = (bookings.data ?? []).filter((b) => b.id !== lead?.id);
  // Without the bookings, an enquiry could wrongly be called awaiting.
  const awaiting = loaded ? awaitingEnquiries(enquiries.data!, bookings.data!) : [];

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, gap: space.s5 }}>
      <Card style={{ overflow: "hidden" }}>
        <View style={{ padding: fs(24), flexDirection: twoCol ? "row" : "column", gap: space.s5, alignItems: twoCol ? "center" : "stretch" }}>
          <View style={{ flex: twoCol ? 1.4 : undefined }}>
            <Eyebrow>Welcome</Eyebrow>
            <Display size={40} style={{ marginTop: 6, marginBottom: 6 }}>{firstNames(identity?.name) || "Welcome"}</Display>
            {lead ? <Body muted>{[lead.event_type, lead.location].filter(Boolean).join(" · ")}</Body> : null}
            {loaded && !lead && awaiting.length ? <Body muted>Your enquiry is with the studio. Nothing is booked until the studio confirms it with you.</Body> : null}
            {loaded && !lead && !awaiting.length && !others.length ? <Body muted>The studio hasn’t shared a booking with this account yet.</Body> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
              <Button label="Message the studio" icon="inbox" onPress={() => router.replace("/(client)/inbox")} />
              <Button label="Ask Luma" icon="sparkle" variant="ghost" onPress={luma.open} />
            </View>
          </View>
          {lead ? <LeadDate booking={lead} wide={twoCol} /> : null}
        </View>
      </Card>

      {failed.length ? (
        <LoadFailed text={portalLoadMessage(failed[0].error)} busy={failed.some((q) => q.isFetching)} onRetry={() => failed.forEach((q) => { q.refetch(); })} />
      ) : null}
      {bookings.isPending || enquiries.isPending ? <Loading label="Loading your bookings" /> : null}

      {lead ? <PhaseCard booking={lead} /> : null}

      {others.length || awaiting.length ? (
        <View>
          <Eyebrow>{lead ? "Also with the studio" : "With the studio"}</Eyebrow>
          <Card style={{ marginTop: 12 }}>
            {[
              ...awaiting.map((e) => ({ id: e.id, title: e.event_type, date: `Requested for ${calendarLabel(e.preferred_date)}`, state: "Awaiting the studio", reference: e.reference })),
              ...others.map((b) => ({ id: b.id, title: b.event_type, date: calendarLabel(b.scheduled_date), state: phaseFor(b.state).label, reference: b.reference })),
            ].map((r, i) => (
              <View key={r.id} style={{ padding: 16, gap: 4, borderTopWidth: i ? 1 : 0, borderColor: theme.border.subtle }}>
                <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13.5), color: theme.ink.primary }}>{`${r.title} · ${r.state}`}</Text>
                <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11, color: theme.ink.tertiary }}>{`${r.date} · ${r.reference}`}</Text>
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      <View>
        <Eyebrow>Quick access</Eyebrow>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 12 }}>
          {QUICK.map((q) => (
            <Card key={q.title} style={{ width: qCols === 1 ? "100%" : `${100 / qCols}%`, flexGrow: 1, flexBasis: 150, padding: 16, minHeight: 112 }}>
              <View style={{ gap: 10 }}>
                <Icon name={q.icon} size={20} color={theme.brand.gold} />
                <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13.5), color: theme.ink.primary }}>{q.title}</Text>
                <Text style={{ fontFamily: "Inter_400Regular", fontSize: fs(11.5), lineHeight: fs(11.5) * 1.4, color: theme.ink.tertiary }}>{q.sub}</Text>
              </View>
              <Button label="Open" variant="ghost" style={{ marginTop: 12 }} onPress={() => router.replace(q.href as any)} />
            </Card>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

/** The date panel: a countdown to a confirmed day, or the planned date marked as not confirmed. */
function LeadDate({ booking, wide }: { booking: MyBooking; wide: boolean }) {
  const { theme, radius } = useTokens();
  const { fs } = useResponsive();
  const days = daysBetween(melbourneToday(), booking.scheduled_date);
  const planned = booking.state === "planning";
  const counting = !planned && booking.state !== "delivered" && days >= 0;
  const big = { fontFamily: "CormorantGaramond_600SemiBold", color: theme.brand.gold };
  return (
    <View testID="lead-date" style={{ flex: wide ? 1 : undefined, borderWidth: 1, borderColor: theme.border.gold, borderRadius: radius.xs, padding: fs(20), backgroundColor: theme.surface.raised }}>
      <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 2, fontSize: 9, color: theme.ink.tertiary }}>{planned ? "Planned date" : counting ? "Countdown" : "Your date"}</Text>
      {counting ? (
        <>
          <Text style={[big, { fontSize: fs(60), lineHeight: fs(60) }]}>{days === 0 ? "Today" : String(days)}</Text>
          <Body muted>{`${days === 0 ? "" : days === 1 ? "day · " : "days · "}${longDateLabel(booking.scheduled_date)}`}</Body>
        </>
      ) : (
        <>
          <Text style={[big, { fontSize: fs(26), lineHeight: fs(32), marginTop: 4 }]}>{longDateLabel(booking.scheduled_date)}</Text>
          {planned ? <Body muted size={12.5} style={{ marginTop: 4 }}>Not confirmed yet. The studio will confirm it with you.</Body> : null}
        </>
      )}
    </View>
  );
}

function PhaseCard({ booking }: { booking: MyBooking }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const { index } = phaseFor(booking.state);
  if (index === null) return null;
  return (
    <View>
      <Eyebrow>Where you are</Eyebrow>
      <Card style={{ marginTop: 12, padding: fs(20) }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
          <Display size={24}>{LADDER[index].label}</Display>
          <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11, color: theme.brand.gold }}>{`Step ${index + 1} of ${LADDER.length}`}</Text>
        </View>
        <Body muted style={{ marginTop: 6, marginBottom: 16 }}>{LADDER[index].description}</Body>
        <View style={{ flexDirection: "row", gap: 6 }}>
          {LADDER.map((p, i) => (
            <View key={p.key} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < index ? theme.brand.gold : i === index ? theme.brand.goldHover : theme.border.default }} />
          ))}
        </View>
      </Card>
    </View>
  );
}
