/**
 * Documents Centre — the studio's reusable template library, and the documents
 * produced from it and filed to a client profile.
 */
import React from "react";
import { View, Text, ScrollView, Pressable, TextInput } from "react-native";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Body, Card, Badge } from "~/components/ui";
import { Icon, IconName } from "~/components/Icon";
import { TEMPLATES, STUDIO_DOCS, dateLabel } from "~/data/seed";
import { useRecords } from "~/state/records";
import { RecordSheet } from "~/components/RecordSheet";
import { documentOutline } from "~/data/documentOutlines";

const SAMPLE = "Sample records until the documents centre is connected. The clients here are made up.";
const statusTone = (s: string) => (s === "signed" ? "success" : s === "awaiting signature" ? "warning" : "muted") as "success" | "warning" | "muted";

interface OpenDocument { eyebrow: string; title: string; type: string; facts: [string, string][]; note: string; status?: string }

/** One template or filed document. It shows an outline only: the finished wording is not in the app yet. */
function DocumentSheet({ doc, onClose }: { doc: OpenDocument; onClose: () => void }) {
  const { theme } = useTokens();
  const outline = documentOutline(doc.title, doc.type);
  return (
    <RecordSheet eyebrow={doc.eyebrow} title={doc.title} badge={<Badge label={doc.status ?? doc.type} tone={doc.status ? statusTone(doc.status) : "muted"} />} note={doc.note} facts={doc.facts} onClose={onClose}>
      {outline ? (
        <Card style={{ padding: 18, gap: 16 }}>
          <Eyebrow>What it covers</Eyebrow>
          {outline.map(([heading, body]) => (
            <View key={heading} style={{ gap: 5 }}>
              <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 12.5, color: theme.ink.primary }}>{heading}</Text>
              <Text style={{ fontFamily: "CormorantGaramond_500Medium", fontSize: 16, lineHeight: 24, color: theme.ink.secondary }}>{body}</Text>
            </View>
          ))}
        </Card>
      ) : null}
      <Body muted size={12.5}>{outline ? "This is an outline only. The finished wording has not been added to the app yet, so there is nothing to send or download from here." : "The wording for this document has not been added to the app yet, so there is nothing to read, send or download from here."}</Body>
    </RecordSheet>
  );
}

function Seg({ label, icon, on, onPress }: { label: string; icon: IconName; on: boolean; onPress: () => void }) {
  const { theme } = useTokens();
  return (
    <Pressable onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 14, borderBottomWidth: 2, borderColor: on ? theme.brand.gold : "transparent" }}>
      <Icon name={icon} size={16} color={on ? theme.brand.gold : theme.ink.tertiary} />
      <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.4, fontSize: 10.5, color: on ? theme.brand.gold : theme.ink.tertiary }}>{label}</Text>
    </Pressable>
  );
}

export default function Documents() {
  const { theme, radius, space } = useTokens();
  const { fs, gutter } = useResponsive();
  const [seg, setSeg] = React.useState<"library" | "filed">("library");
  const [q, setQ] = React.useState("");
  const [group, setGroup] = React.useState("all");
  const groups = ["all", ...TEMPLATES.map((t) => t[3]).filter((g, i, a) => a.indexOf(g) === i)];
  const needle = q.trim().toLowerCase();
  const rows = TEMPLATES.filter(([, name, type, g]) =>
    (group === "all" || g === group) && (!needle || name.toLowerCase().includes(needle) || type.toLowerCase().includes(needle)));
  const [open, setOpen] = React.useState<OpenDocument | null>(null);
  const { contacts: CONTACTS } = useRecords();
  const clientName = (id: string) => CONTACTS.find((c) => c.id === id)?.name ?? "—";

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, gap: space.s4 }}>
      <View>
        <Eyebrow>Documents centre</Eyebrow>
        <Body muted size={13} style={{ marginTop: 8 }}>The studio's reusable templates, and the documents produced from them and filed to a client profile.</Body>
      </View>

      <View style={{ flexDirection: "row", borderBottomWidth: 1, borderColor: theme.border.subtle }}>
        <Seg label="Library" icon="folder" on={seg === "library"} onPress={() => setSeg("library")} />
        <Seg label="Filed" icon="doc" on={seg === "filed"} onPress={() => setSeg("filed")} />
      </View>

      {seg === "library" ? (
        <View style={{ gap: 14 }}>
          <View style={{ maxWidth: 460 }}>
            <View style={{ position: "absolute", left: 12, top: 0, bottom: 0, justifyContent: "center", zIndex: 1 }}>
              <Icon name="search" size={16} color={theme.ink.tertiary} />
            </View>
            <TextInput value={q} onChangeText={setQ} placeholder="Search templates…" placeholderTextColor={theme.ink.tertiary}
              style={{ minHeight: 46, paddingLeft: 40, paddingRight: 14, borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs, backgroundColor: theme.surface.raised, color: theme.ink.primary, fontSize: 15 }} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {groups.map((g) => {
              const on = group === g;
              return (
                <Pressable key={g} onPress={() => setGroup(g)} style={{ minHeight: 38, paddingHorizontal: 14, justifyContent: "center", borderRadius: 9999, borderWidth: 1, borderColor: on ? theme.brand.gold : theme.border.default, backgroundColor: on ? theme.brand.gold : theme.surface.raised }}>
                  <Text style={{ fontFamily: "Inter_500Medium", fontSize: 11, color: on ? theme.ink.inverse : theme.ink.secondary }}>{g === "all" ? "All groups" : g}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11, color: theme.ink.tertiary }}>{rows.length} of {TEMPLATES.length} templates</Text>
          <View style={{ gap: 8 }}>
            {rows.map(([num, name, type, g]) => (
              <Pressable key={num} accessibilityRole="button" accessibilityLabel={`Open template ${num}, ${name}`}
                onPress={() => setOpen({ eyebrow: `Template ${num}`, title: name, type, note: "A template in the studio's library.", facts: [["Number", num], ["Type", type], ["Group", g]] })}>
              <Card style={{ padding: 14, flexDirection: "row", alignItems: "center", gap: 14 }}>
                <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11, color: theme.brand.gold }}>{num}</Text>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13), color: theme.ink.primary }}>{name}</Text>
                  <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic", fontSize: 12.5, color: theme.ink.tertiary }}>{g}</Text>
                </View>
                <Badge label={type} tone="muted" />
                <Icon name="chevronR" size={16} color={theme.ink.tertiary} />
              </Card>
              </Pressable>
            ))}
          </View>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11, color: theme.ink.tertiary }}>{STUDIO_DOCS.length} filed documents</Text>
          <Body muted size={12}>{SAMPLE}</Body>
          {STUDIO_DOCS.map((d) => (
            <Pressable key={d.id} accessibilityRole="button" accessibilityLabel={`Open ${d.title}, ${clientName(d.contactId)}`}
              onPress={() => setOpen({ eyebrow: "Filed document", title: d.title, type: d.type, status: d.status, note: SAMPLE, facts: [["Client", clientName(d.contactId)], ["Type", d.type], ["Status", d.status], ["Filed", dateLabel(d.createdAt)]] })}>
            <Card style={{ padding: 14, flexDirection: "row", alignItems: "center", gap: 14 }}>
              <Icon name="doc" size={20} color={theme.brand.gold} />
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13), color: theme.ink.primary }}>{d.title}</Text>
                <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 13, color: theme.ink.secondary }}>{clientName(d.contactId)}</Text>
                <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 10.5, color: theme.ink.tertiary }}>{d.type} · filed {dateLabel(d.createdAt)}</Text>
              </View>
              <Badge label={d.status} tone={statusTone(d.status)} />
              <Icon name="chevronR" size={16} color={theme.ink.tertiary} />
            </Card>
            </Pressable>
          ))}
        </View>
      )}
      {open ? <DocumentSheet doc={open} onClose={() => setOpen(null)} /> : null}
    </ScrollView>
  );
}
