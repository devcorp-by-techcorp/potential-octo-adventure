/** Client profile — who is signed in, and every booking the studio has shared with them. */
import React from "react";
import { View, Text, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Display, Body, Card, Button } from "~/components/ui";
import { Loading } from "~/components/BookingDetail";
import { LoadFailed } from "~/components/LoadFailed";
import { useSession } from "~/state/session";
import { useClientQuery } from "~/query/QueryProvider";
import { keys } from "~/query/keys";
import { initialsOf } from "~/data/studio";
import { calendarLabel } from "~/data/dates";
import { phaseFor } from "~/data/shootPhases";
import { listMyBookings, portalLoadMessage } from "~/api/clientPortal";

export default function Profile() {
  const { theme, space } = useTokens();
  const { fs, gutter, width } = useResponsive();
  const router = useRouter();
  const { api, identity } = useSession();
  const bookings = useClientQuery(keys.myBookings(), () => listMyBookings(api));
  const factCols = width >= 720 ? 4 : width >= 420 ? 2 : 1;

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, gap: space.s5 }}>
      <Card style={{ padding: fs(22), flexDirection: "row", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
        <View style={{ width: 80, height: 80, borderRadius: 40, borderWidth: 1, borderColor: theme.border.gold, alignItems: "center", justifyContent: "center", backgroundColor: theme.brand.goldMuted }}>
          <Text style={{ fontFamily: "Cinzel_600SemiBold", fontSize: 24, color: theme.brand.gold }}>{initialsOf(identity?.name ?? "")}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Eyebrow>Client</Eyebrow>
          <Display size={30}>{identity?.name}</Display>
          <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 12, color: theme.ink.tertiary, marginTop: 4 }}>{identity?.email}</Text>
        </View>
      </Card>

      {bookings.isPending ? <Loading label="Loading your bookings" /> : null}
      {bookings.isError ? <LoadFailed text={portalLoadMessage(bookings.error)} busy={bookings.isFetching} onRetry={() => { bookings.refetch(); }} /> : null}
      {bookings.data?.length === 0 ? <Body muted>The studio hasn’t shared a booking with this account yet.</Body> : null}
      {bookings.data?.map((b) => (
        <View key={b.id} style={{ gap: 12 }}>
          <Eyebrow>{b.reference}</Eyebrow>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            {[
              { k: "Event", v: b.event_type },
              { k: b.state === "planning" ? "Planned date, not confirmed" : "Date", v: calendarLabel(b.scheduled_date) },
              { k: "Location", v: b.location || "To be decided" },
              { k: "Stage", v: phaseFor(b.state).label },
            ].map((f) => (
              <Card key={f.k} style={{ width: factCols === 1 ? "100%" : undefined, flexGrow: 1, flexBasis: factCols === 1 ? "100%" : 160, padding: 16 }}>
                <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.4, fontSize: 9, color: theme.ink.tertiary }}>{f.k}</Text>
                <Display size={19} style={{ marginTop: 4 }}>{f.v}</Display>
              </Card>
            ))}
          </View>
        </View>
      ))}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        <Button label="Your documents" icon="doc" variant="ghost" onPress={() => router.replace("/(client)/documents")} />
        <Button label="Inbox" icon="inbox" variant="ghost" onPress={() => router.replace("/(client)/inbox")} />
      </View>
    </ScrollView>
  );
}
