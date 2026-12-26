/**
 * Illuminate Kids summaries for the MAIN studio surfaces (Dashboard, Bookings,
 * Inquiries, Shoot Tracker). The studio manager's view is company-wide, so
 * these carry operational Kids data across — but never a child's details and
 * never Kids finance. The reverse does not apply: the Kids workspace shows no
 * Illuminate Studios data.
 *
 * They read the same organisations and enquiries as the Kids workspace (kids/PhotoDays.tsx).
 */
import React from "react";
import { View, Text, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Display, Body, Card } from "~/components/ui";
import { LoadFailed } from "~/components/LoadFailed";
import type { Organisation } from "~/api/kidsRegistration";
import { calendarLabel } from "~/data/dates";
import {
  EnquiriesState, OrganisationsState, byPhotoDay, enquiryMeta, newCount, registrationsLabel, stageLabel,
  upcomingPhotoDays, useKidsEnquiries, useOrganisations,
} from "~/components/kids/PhotoDays";

type Kind = "dashboard" | "bookings" | "inquiries" | "tracker";
const TITLES: Record<Kind, string> = { dashboard: "Illuminate Kids", bookings: "Illuminate Kids bookings", inquiries: "Illuminate Kids inquiries", tracker: "Illuminate Kids shoots" };
const SEG: Record<Kind, string> = { dashboard: "dash", bookings: "bookings", inquiries: "inquiries", tracker: "tracker" };

export function KidsOverview({ kind }: { kind: Kind }) {
  const { theme } = useTokens();
  const router = useRouter();
  const go = (params: Record<string, string>) => router.push({ pathname: "/(admin)/illuminate-kids", params });
  const label9 = (color: string) => ({ fontFamily: "Inter_600SemiBold", textTransform: "uppercase" as const, letterSpacing: 1.5, fontSize: 9, color });

  let body: React.ReactNode;
  if (kind === "dashboard") body = <Figures go={go} />;
  else if (kind === "inquiries") body = <NewInquiries />;
  else body = <OrganisationRows meta={kind === "bookings" ? bookingMeta : trackerMeta} onPress={() => go({ seg: SEG[kind] })} />;

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <Eyebrow>{TITLES[kind]}</Eyebrow>
        <Pressable onPress={() => go({ seg: SEG[kind] })} accessibilityRole="link" accessibilityLabel="Open the Illuminate Kids workspace" style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}>
          <Text style={label9(theme.brand.gold)}>Open Kids →</Text>
        </Pressable>
      </View>
      {body}
    </View>
  );
}

function Row({ title, meta, onPress, first }: { title: string; meta: string; onPress: () => void; first: boolean }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${meta}`}
      style={{ minHeight: 52, paddingVertical: 10, paddingHorizontal: 14, justifyContent: "center", borderTopWidth: first ? 0 : 1, borderTopColor: theme.border.subtle }}>
      <Text numberOfLines={1} style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13), color: theme.ink.primary }}>{title}</Text>
      <Text numberOfLines={2} style={{ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic", fontSize: 13, color: theme.ink.tertiary, marginTop: 2 }}>{meta}</Text>
    </Pressable>
  );
}

const bookingMeta = (o: Organisation) => (o.photo_day ? `${o.photo_day.label} · ${calendarLabel(o.photo_day.date)} · ${o.photo_day.status}` : "No photo day booked yet");
const trackerMeta = (o: Organisation) => `${o.photo_day ? `${calendarLabel(o.photo_day.date)} · ${stageLabel(o.photo_day)}` : "No photo day booked yet"} · ${registrationsLabel(o)}`;

function OrganisationRows({ meta, onPress }: { meta: (o: Organisation) => string; onPress: () => void }) {
  return (
    <OrganisationsState list={useOrganisations()}>
      {(items) => (
        <Card style={{ overflow: "hidden" }}>
          {byPhotoDay(items).map((o, i) => <Row key={o.id} first={i === 0} title={o.name} meta={meta(o)} onPress={onPress} />)}
        </Card>
      )}
    </OrganisationsState>
  );
}

function NewInquiries() {
  const router = useRouter();
  return (
    <EnquiriesState list={useKidsEnquiries()}>
      {(items) => {
        const fresh = items.filter((e) => e.studio_status === "new");
        if (!fresh.length) return <Body muted size={13}>No Kids inquiries awaiting review.</Body>;
        return (
          <Card style={{ overflow: "hidden" }}>
            {fresh.map((e, i) => <Row key={e.id} first={i === 0} title={e.name} meta={enquiryMeta(e)} onPress={() => router.push({ pathname: "/(admin)/inquiries", params: { inquiry: e.id } })} />)}
          </Card>
        );
      }}
    </EnquiriesState>
  );
}

function Figures({ go }: { go: (params: Record<string, string>) => void }) {
  const { theme } = useTokens();
  const { fs, width } = useResponsive();
  const organisations = useOrganisations();
  const enquiries = useKidsEnquiries();
  const items = organisations.isSuccess ? organisations.data.items : null;
  const upcoming = items ? upcomingPhotoDays(items) : [];
  const next = upcoming[0];
  const fresh = enquiries.isSuccess ? newCount(enquiries.data) : "—";
  const kpis = [
    { label: "Kids photo days", value: items ? String(upcoming.length) : "—", hint: "upcoming" },
    { label: "Kids inquiries", value: fresh, hint: "awaiting response", accent: !["0", "—"].includes(fresh) },
    { label: "Children registered", value: items ? String(items.reduce((n, o) => n + o.registered, 0)) : "—", hint: items ? `${items.length} ${items.length === 1 ? "school or club" : "schools and clubs"}` : "" },
    { label: "Next Kids photo day", value: next ? calendarLabel(next.day.date).split(" ").slice(0, 2).join(" ") : "—", hint: next ? next.org.name : items ? "none booked" : "" },
  ];
  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {kpis.map((k) => (
          <Pressable key={k.label} onPress={() => go({ seg: "dash" })} accessibilityRole="button" accessibilityLabel={`${k.label}: ${k.value}, ${k.hint}`} style={{ flexGrow: 1, flexBasis: width >= 340 ? 140 : "100%" }}>
            <Card gold={k.accent} style={{ padding: fs(18) }}>
              <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.5, fontSize: 9, color: k.accent ? theme.brand.gold : theme.ink.tertiary }}>{k.label}</Text>
              <Display size={32} style={{ marginTop: 10, color: k.accent ? theme.brand.gold : theme.ink.primary }}>{k.value}</Display>
              <Text numberOfLines={1} style={{ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic", fontSize: 13, color: theme.ink.tertiary, marginTop: 4 }}>{k.hint}</Text>
            </Card>
          </Pressable>
        ))}
      </View>
      {organisations.isError || enquiries.isError ? (
        <LoadFailed text="The Kids figures could not be loaded." busy={organisations.isFetching || enquiries.isFetching} onRetry={() => { organisations.refetch(); enquiries.refetch(); }} />
      ) : null}
    </>
  );
}
