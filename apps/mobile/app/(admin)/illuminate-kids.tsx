/**
 * Illuminate Kids — the studio's separate operational interface for the Kids
 * branch (governance). Dashboard · Bookings · Shoot Tracker · Inquiries ·
 * Organisations · Finance.
 *
 * Nothing here shows Illuminate Studios data, and Kids finance never appears in
 * the studio Finance view. A child's name and unique number appear only after
 * their guardian completes registration; before that the studio sees a count.
 *
 * Follows the studio design system like every other admin surface — the playful
 * Kids look belongs to the customer-facing Kids pages only.
 */
import React from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Display, Body, Card, Badge, Button } from "~/components/ui";
import { Organisations } from "~/components/kids/Organisations";
import { KidsBookings, KidsDashboard, KidsInquiries, KidsTracker, newCount, useKidsEnquiries } from "~/components/kids/PhotoDays";
import { useKids } from "~/state/kids";
import { aud, dateLong } from "~/data/kids";

type Seg = "dash" | "bookings" | "tracker" | "inquiries" | "orgs" | "finance";
const SEGS: [Seg, string][] = [["dash", "Dashboard"], ["bookings", "Bookings"], ["tracker", "Shoot Tracker"], ["inquiries", "Inquiries"], ["orgs", "Organisations"], ["finance", "Finance"]];
const isSeg = (v: unknown): v is Seg => typeof v === "string" && SEGS.some(([k]) => k === v);
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function AdminKids() {
  const { theme, space } = useTokens();
  const { fs, gutter, width } = useResponsive();
  const params = useLocalSearchParams<{ seg?: string }>();
  const { db, invoices, expenses, markPaid } = useKids();

  const [seg, setSeg] = React.useState<Seg>(isSeg(one(params.seg)) ? (one(params.seg) as Seg) : "dash");
  const [finSeg, setFinSeg] = React.useState<"invoices" | "expenses">("invoices");

  // Deep links from the main dashboard, bookings, inquiries and tracker.
  const pSeg = one(params.seg);
  React.useEffect(() => { if (isSeg(pSeg)) setSeg(pSeg); }, [pSeg]);

  const kpiBasis = width >= 420 ? 150 : "100%";
  const orgById = (id: string) => db.orgs.find((o) => o.id === id);
  // Read here for the count on the Inquiries tab; the tab itself shares the same query.
  const enquiries = useKidsEnquiries();
  const fresh = enquiries.isSuccess ? newCount(enquiries.data) : "0";

  const label9 = (color: string = theme.ink.tertiary) => ({ fontFamily: "Inter_600SemiBold", textTransform: "uppercase" as const, letterSpacing: 1.5, fontSize: 9, color });
  const italic = (size = 13) => ({ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic" as const, fontSize: size, color: theme.ink.tertiary });

  const Kpis = ({ items }: { items: { label: string; value: string; hint: string; accent?: boolean }[] }) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {items.map((k) => (
        <Card key={k.label} gold={k.accent} style={{ flexGrow: 1, flexBasis: kpiBasis, padding: fs(18) }}>
          <Text style={label9(k.accent ? theme.brand.gold : theme.ink.tertiary)}>{k.label}</Text>
          <Display size={38} style={{ marginTop: 10, color: k.accent ? theme.brand.gold : theme.ink.primary }}>{k.value}</Display>
          <Text style={[italic(), { marginTop: 4 }]}>{k.hint}</Text>
        </Card>
      ))}
    </View>
  );

  const SegStrip = <T extends string>({ items, value, onPick }: { items: [T, string][]; value: T; onPick: (v: T) => void }) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ borderBottomWidth: 1, borderBottomColor: theme.border.subtle, flexGrow: 0 }} contentContainerStyle={{ gap: 4 }}>
      {items.map(([k, label]) => {
        const on = value === k;
        return (
          <Pressable key={k} onPress={() => onPick(k)} accessibilityRole="tab" accessibilityState={{ selected: on }} aria-selected={on}
            style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: "center", borderBottomWidth: 2, borderBottomColor: on ? theme.brand.gold : "transparent" }}>
            <Text style={{ fontFamily: on ? "Inter_600SemiBold" : "Inter_500Medium", textTransform: "uppercase", letterSpacing: 1.2, fontSize: fs(10.5), color: on ? theme.brand.gold : theme.ink.tertiary }}>{label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );

  const statusTone = (s: string) => (s === "Confirmed" || s === "Paid" ? "success" : s === "Overdue" ? "warning" : "muted") as "success" | "warning" | "muted";

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, gap: space.s5 }}>
      <View>
        <Eyebrow>Illuminate Kids</Eyebrow>
        <Text style={[italic(fs(16)), { color: theme.ink.secondary, marginTop: 8, lineHeight: fs(16) * 1.5, maxWidth: 620 }]}>
          Schools, centres and clubs. Everything here is Illuminate Kids only, kept apart from studio work for governance. A child's name appears only after their guardian completes registration.
        </Text>
      </View>

      <SegStrip items={SEGS.map(([k, l]) => [k, k === "inquiries" && fresh !== "0" ? `${l} · ${fresh}` : l] as [Seg, string])} value={seg} onPick={setSeg} />

      {seg === "finance" ? <Body muted size={12}>Sample data until Kids finance is connected. These schools and amounts are made up.</Body> : null}

      {seg === "dash" ? <KidsDashboard /> : null}
      {seg === "bookings" ? <KidsBookings /> : null}
      {seg === "tracker" ? <KidsTracker /> : null}
      {seg === "inquiries" ? <KidsInquiries /> : null}
      {seg === "orgs" ? <Organisations /> : null}

      {seg === "finance" ? (() => {
        const invoiced = invoices.reduce((n, i) => n + i.amount, 0);
        const received = invoices.filter((i) => i.status === "Paid").reduce((n, i) => n + i.amount, 0);
        const overdue = invoices.filter((i) => i.status === "Overdue").length;
        return (
          <>
            <Text style={[italic(fs(16)), { color: theme.ink.secondary }]}>Illuminate Kids books. None of this appears in the studio Finance view.</Text>
            <Kpis items={[
              { label: "Invoiced", value: aud(invoiced), hint: "Illuminate Kids only" },
              { label: "Received", value: aud(received), hint: "paid invoices" },
              { label: "Outstanding", value: aud(invoiced - received), hint: `${overdue} overdue`, accent: true },
              { label: "Expenses", value: aud(expenses.reduce((n, e) => n + e.amount, 0)), hint: "this period" },
            ]} />
            <SegStrip items={[["invoices", "Invoices"], ["expenses", "Expenses"]]} value={finSeg} onPick={setFinSeg} />
            {finSeg === "invoices" ? (
              <View style={{ gap: 8 }}>
                {invoices.map((i) => (
                  <Card key={i.id} style={{ padding: 16, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                    <View style={{ flex: 1, minWidth: 200 }}>
                      <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13, color: theme.ink.primary }}>
                        <Text style={{ fontFamily: "JetBrainsMono_400Regular", color: theme.ink.tertiary }}>{i.id}</Text>{"  "}{orgById(i.orgId)?.name}
                      </Text>
                      <Text style={[italic(), { marginTop: 2 }]}>Issued {dateLong(i.issued)} · due {dateLong(i.due)}</Text>
                    </View>
                    <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 19, color: theme.ink.primary }}>{aud(i.amount)}</Text>
                    <Badge label={i.status} tone={statusTone(i.status)} />
                    {i.status !== "Paid" ? <Button label="Mark paid" variant="ghost" onPress={() => markPaid(i.id)} /> : null}
                  </Card>
                ))}
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {expenses.map((e) => (
                  <Card key={e.id} style={{ padding: 16, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                    <View style={{ flex: 1, minWidth: 200 }}>
                      <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13, color: theme.ink.primary }}>{e.supplier}</Text>
                      <Text style={[italic(), { marginTop: 2 }]}>{e.desc} · {dateLong(e.iso)}</Text>
                    </View>
                    <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 19, color: theme.ink.primary }}>{aud(e.amount)}</Text>
                  </Card>
                ))}
              </View>
            )}
          </>
        );
      })() : null}
    </ScrollView>
  );
}
