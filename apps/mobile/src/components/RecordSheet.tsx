/**
 * One record, opened from a tile: what it is, its facts, and anything behind it. Full width on a
 * phone, a side drawer on wider screens, like the client record.
 */
import React from "react";
import { View, Text, Pressable, Modal, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Display, Body, Card } from "~/components/ui";
import { Icon } from "~/components/Icon";

export interface RecordLine { key: string; title: string; sub: string; value: string }

export function RecordSheet({ eyebrow, title, badge, note, facts = [], lines, empty, children, onClose }: {
  eyebrow: string; title: string; badge?: React.ReactNode;
  /** Where the record comes from, when it is not real studio data. */
  note?: string;
  facts?: [string, string][];
  /** The records a figure is made of; `empty` is shown when there are none. */
  lines?: RecordLine[]; empty?: string;
  children?: React.ReactNode; onClose: () => void;
}) {
  const { theme, space } = useTokens();
  const { gutter, width, fs } = useResponsive();
  const insets = useSafeAreaInsets();
  const wide = width >= 760;
  return (
    <Modal visible transparent animationType={wide ? "fade" : "slide"} onRequestClose={onClose}>
      <View style={{ flex: 1, flexDirection: "row", justifyContent: "flex-end" }}>
        <Pressable onPress={onClose} accessible={false} importantForAccessibility="no" tabIndex={-1} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: theme.scrim }} />
        <View accessibilityViewIsModal style={{ width: wide ? "66.666%" : "100%", height: "100%", backgroundColor: theme.surface.canvas, borderLeftWidth: wide ? 1 : 0, borderLeftColor: theme.border.gold }}>
          <ScrollView contentContainerStyle={{ padding: gutter, paddingTop: gutter + insets.top, paddingBottom: gutter + insets.bottom, gap: space.s4 }}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0, gap: 8, alignItems: "flex-start" }}>
                <Eyebrow>{eyebrow}</Eyebrow>
                <Display size={26}>{title}</Display>
                {badge}
              </View>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                <Icon name="close" size={20} color={theme.ink.tertiary} />
              </Pressable>
            </View>
            {note ? <Body muted size={12.5}>{note}</Body> : null}
            {facts.length ? (
              <Card style={{ padding: 16, flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
                {facts.map(([label, value]) => (
                  <View key={label} style={{ flexGrow: 1, flexBasis: 130, minWidth: 0, gap: 3 }}>
                    <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.3, fontSize: 9, color: theme.ink.tertiary }}>{label}</Text>
                    <Body size={13}>{value}</Body>
                  </View>
                ))}
              </Card>
            ) : null}
            {lines ? (
              lines.length ? (
                <Card style={{ overflow: "hidden" }}>
                  {lines.map((l, i) => (
                    <View key={l.key} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderTopWidth: i ? 1 : 0, borderTopColor: theme.border.subtle }}>
                      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                        <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13), color: theme.ink.primary }}>{l.title}</Text>
                        <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 10.5, color: theme.ink.tertiary }}>{l.sub}</Text>
                      </View>
                      <Display size={17}>{l.value}</Display>
                    </View>
                  ))}
                </Card>
              ) : <Body muted size={13}>{empty}</Body>
            ) : null}
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
