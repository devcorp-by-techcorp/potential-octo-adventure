/**
 * Luma — concierge drawer. Right half-sheet on wide, full-height slide
 * on compact (RN Modal handles the overlay + keyboard). Exposed app-wide via
 * useLuma().open().
 */
import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { View, Text, Pressable, Modal, ScrollView, TextInput, KeyboardAvoidingView, Linking, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Button } from "./ui";
import { Icon } from "./Icon";
import { EnquirySheet } from "./EnquirySheet";
import { useLumaChat } from "~/hooks/useLumaChat";
import { LUMA_MESSAGE_LIMIT } from "~/api/luma";
import { dayGreeting, firstNames } from "~/data/greeting";
import { STAFF_LUMA_QUICKS, staffLumaReply } from "~/data/seed";
import { useSession } from "~/state/session";
import { useStudio, adminGreeting } from "~/state/studio";
import { useKnownNewEnquiryCount } from "~/api/studio/reporting";
import { useIdentityRoot } from "~/query/QueryProvider";

const STUDIO_EMAIL = "enquiries@illuminatestudios.com.au";
const PUBLIC_OPENER = "I’m Luma, the studio’s booking assistant. I can help you explore collections and prepare an enquiry. What are you planning?";
const CLIENT_OPENER = "I’m Luma, the studio’s assistant. I can help you prepare for a session or plan a new enquiry. What can I help with?";
const LumaContext = createContext<{ open: () => void; isOpen: boolean }>({ open: () => {}, isOpen: false });
export const useLuma = () => useContext(LumaContext);

export const LumaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // The drawer belongs to one person: "staff:<id>", "client:<id>", or a public visitor. When that
  // changes (sign-in, sign-out, expiry, a portal or account switch) it closes, and the key below
  // discards the conversation, the unsent words and anything still to arrive for the last person.
  // Both happen in the render that brings the new identity, so no frame shows the old words.
  const who = useIdentityRoot() ?? "public";
  const [drawer, setDrawer] = useState({ who, visible: false });
  if (drawer.who !== who) setDrawer({ who, visible: false });
  const visible = drawer.who === who && drawer.visible;
  const setVisible = useCallback((next: boolean) => setDrawer((d) => ({ ...d, visible: next })), []);
  const value = useMemo(() => ({ open: () => setVisible(true), isOpen: visible }), [setVisible, visible]);
  return (
    <LumaContext.Provider value={value}>
      {children}
      <LumaDrawer key={who} visible={visible} onClose={() => setVisible(false)} />
    </LumaContext.Provider>
  );
};

const LumaDrawer: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const { theme, radius } = useTokens();
  const { isWide } = useResponsive();
  const insets = useSafeAreaInsets();
  const { status, identity: account } = useSession();
  const persona = status === "staff" ? "admin" : status === "client" ? "client" : "public";
  // Studio staff are greeted by the name held in Site Content, so a change
  // there is the name Luma uses on the next open.
  const { identity } = useStudio();
  // The live count from reporting; while it is not known the greeting leaves it out.
  const newEnquiries = useKnownNewEnquiryCount();
  const staff = persona === "admin";
  // Clients are greeted by the first name, or names, on their account; visitors by the time of day.
  const hello = useMemo(() => dayGreeting(), [visible]);
  const names = persona === "client" ? firstNames(account?.name) : "";
  const opener = staff ? adminGreeting(identity, newEnquiries)
    : `${names ? `Welcome back, ${names}` : hello}. ${persona === "client" ? CLIENT_OPENER : PUBLIC_OPENER}`;
  const { messages, typing, input, setInput, busy, error, draft, send } = useLumaChat("studio", staff ? staffLumaReply : undefined);
  // The form keeps what was typed in it when closed. It starts again from Luma's draft only once the
  // conversation has moved on since it was last opened.
  const [form, setForm] = useState({ open: false, draft });
  const formKey = useRef(0);
  const scroll = useRef<ScrollView>(null);
  const shown: { who: "you" | "luma"; text: string; typing?: boolean }[] = [
    { who: "luma", text: opener }, ...messages, ...(typing ? [{ who: "luma" as const, text: typing, typing: true }] : []),
  ];

  return (
    <Modal visible={visible} transparent animationType={isWide ? "fade" : "slide"} onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: theme.scrim, flexDirection: "row", justifyContent: "flex-end" }}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ width: isWide ? 440 : "100%" }}>
          <Pressable
            onPress={() => {}}
            style={{ flex: 1, backgroundColor: theme.surface.raised, borderLeftWidth: isWide ? 1 : 0, borderColor: theme.border.subtle, paddingTop: insets.top }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderBottomWidth: 1, borderColor: theme.border.subtle }}>
              <Icon name="sparkle" size={20} color={theme.brand.gold} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 20, color: theme.ink.primary }}>Luma</Text>
                <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10.5, letterSpacing: 1.4, textTransform: "uppercase", color: theme.ink.tertiary }}>Studio concierge</Text>
              </View>
              <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close Luma" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                <Icon name="close" size={20} color={theme.ink.tertiary} />
              </Pressable>
            </View>

            <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 10 }}
              onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
              {shown.map((m, i) => {
                const me = m.who === "you";
                return (
                  <View key={i} aria-hidden={m.typing} style={{ alignSelf: me ? "flex-end" : "flex-start", maxWidth: "82%" }}>
                    <Text style={{
                      fontFamily: "Inter_400Regular", fontSize: 13.5, lineHeight: 20,
                      color: me ? theme.ink.inverse : theme.ink.primary,
                      backgroundColor: me ? theme.brand.gold : theme.surface.inset,
                      borderWidth: me ? 0 : 1, borderColor: theme.border.subtle,
                      paddingVertical: 11, paddingHorizontal: 14,
                      borderRadius: 12, borderBottomRightRadius: me ? 3 : 12, borderBottomLeftRadius: me ? 12 : 3,
                    }}>{m.text}</Text>
                  </View>
                );
              })}
              {busy && !typing ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: "Inter_400Regular", fontSize: 12.5, color: theme.ink.tertiary }}>Luma is thinking…</Text> : null}
            </ScrollView>

            <View style={{ padding: 14, paddingBottom: 14 + insets.bottom, borderTopWidth: 1, borderColor: theme.border.subtle, gap: 10 }}>
              {error ? (
                <View accessibilityRole="alert">
                  <Text style={{ fontFamily: "Inter_500Medium", fontSize: 12.5, lineHeight: 18, color: theme.ink.primary }}>{error}</Text>
                  <Pressable onPress={() => { void Linking.openURL(`mailto:${STUDIO_EMAIL}`).catch(() => {}); }} accessibilityRole="link" style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
                    <Text style={{ fontFamily: "Inter_500Medium", fontSize: 12.5, color: theme.brand.gold }}>Email the studio</Text>
                  </Pressable>
                </View>
              ) : null}
              {/* Opens the form with what the visitor has said so far. Not a ready-made question. */}
              {!staff ? <Button label="Review and send an enquiry" variant="ghost" onPress={() => { formKey.current += form.draft === draft ? 0 : 1; setForm({ open: true, draft }); }} disabled={busy} /> : null}
              {staff ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {STAFF_LUMA_QUICKS.map((q) => (
                  <Pressable key={q} onPress={() => send(q)} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 10, paddingHorizontal: 13, borderRadius: 9999, borderWidth: 1, borderColor: theme.border.gold, backgroundColor: theme.brand.goldMuted }}>
                    <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: theme.brand.gold }}>{q}</Text>
                  </Pressable>
                ))}
              </View> : null}
              <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
                <TextInput
                  value={input}
                  onChangeText={setInput}
                  onSubmitEditing={() => send()}
                  placeholder="Message Luma…"
                  accessibilityLabel="Your message to Luma"
                  maxLength={LUMA_MESSAGE_LIMIT}
                  editable={!busy}
                  placeholderTextColor={theme.ink.tertiary}
                  style={{ flex: 1, minHeight: 46, paddingHorizontal: 14, borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs, backgroundColor: theme.surface.raised, color: theme.ink.primary, fontSize: 15 }}
                />
                <Pressable onPress={() => send()} disabled={busy || !input.trim()} accessibilityRole="button" accessibilityLabel="Send message" style={{ width: 46, height: 46, borderRadius: radius.xs, backgroundColor: theme.brand.gold, alignItems: "center", justifyContent: "center" }}>
                  <Icon name="arrow" size={18} color={theme.ink.inverse} />
                </Pressable>
              </View>
              {!staff ? (
                <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 16, color: theme.ink.tertiary }}>
                  The studio confirms all dates and bookings. Messages are stored to support your enquiry.
                </Text>
              ) : null}
            </View>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
      {/* Inside this modal: iOS cannot open one while another is closing. */}
      {!staff ? <EnquirySheet key={formKey.current} visible={form.open} draft={form.draft} onClose={() => setForm((f) => ({ ...f, open: false }))} /> : null}
    </Modal>
  );
};
