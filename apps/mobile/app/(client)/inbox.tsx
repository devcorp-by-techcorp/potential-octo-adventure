/**
 * Client inbox — the conversation with the studio on each enquiry it has shared
 * (`/api/client/enquiries/{id}/conversation`). Two panes (list + conversation) once the width
 * allows; on a compact width the conversation replaces the list. With one enquiry it opens at once.
 * Messages never confirm a booking.
 */
import React, { useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, Pressable, TextInput, KeyboardAvoidingView, Platform } from "react-native";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { useSendMessage } from "~/hooks/useSendMessage";
import { Eyebrow, Display, Body, Card, Badge, Button } from "~/components/ui";
import { Alert, Loading } from "~/components/BookingDetail";
import { LoadFailed } from "~/components/LoadFailed";
import { useSession } from "~/state/session";
import { useClientQuery, useStudioMutation } from "~/query/QueryProvider";
import { keys } from "~/query/keys";
import { calendarLabel, localDateTime } from "~/data/dates";
import { MESSAGE_LIMIT, PAGE, getConversation, listMyEnquiries, markRead, portalLoadMessage, sendFailedMessage } from "~/api/clientPortal";
import type { MyEnquiry } from "~/api/clientPortal";

/** An open conversation looks for new messages this often. */
const REFRESH_MS = 30_000;

export default function Inbox() {
  const { gutter, width } = useResponsive();
  const { api } = useSession();
  const enquiries = useClientQuery(keys.myEnquiries(), () => listMyEnquiries(api));
  const [openId, setOpenId] = useState<string | null>(null);
  // Unsent words, kept while the client looks at another conversation.
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const list = enquiries.data ?? [];
  const twoPane = width >= 900;
  const open = list.find((e) => e.id === openId) ?? (list.length === 1 || twoPane ? list[0] : null) ?? null;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: gutter }}>
        <View style={{ flexDirection: twoPane ? "row" : "column", gap: twoPane ? 24 : 16, alignItems: twoPane ? "flex-start" : "stretch" }}>
          {twoPane || !open || list.length === 1 ? (
            <View style={{ width: twoPane ? 360 : "100%" }}>
              <Eyebrow>Correspondence</Eyebrow>
              <Display size={34} style={{ marginTop: 6 }}>Inbox</Display>
              <Body muted size={12.5} style={{ marginTop: 4, maxWidth: 460 }}>Your messages with the studio. A message does not confirm a booking or hold a date.</Body>
              <View style={{ marginTop: 16, gap: 8 }}>
                {enquiries.isPending ? <Loading label="Loading your conversations" /> : null}
                {enquiries.isError ? <LoadFailed text={portalLoadMessage(enquiries.error)} busy={enquiries.isFetching} onRetry={() => { enquiries.refetch(); }} /> : null}
                {enquiries.data && !list.length ? <Body muted>There is no conversation yet. The studio starts one when it shares your enquiry with this account.</Body> : null}
                {list.length > 1 ? list.map((e) => <Row key={e.id} enquiry={e} on={twoPane && open?.id === e.id} onPress={() => setOpenId(e.id)} />) : null}
              </View>
            </View>
          ) : null}
          {open ? (
            <View style={{ flex: twoPane ? 1 : undefined, minWidth: 0, gap: 12 }}>
              {!twoPane && list.length > 1 ? <Button label="All conversations" icon="chevronL" variant="ghost" onPress={() => setOpenId(null)} /> : null}
              <ConversationCard key={open.id} enquiry={open} draft={drafts[open.id] ?? ""} setDraft={(t) => setDrafts((d) => ({ ...d, [open.id]: t }))} />
            </View>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Row({ enquiry, on, onPress }: { enquiry: MyEnquiry; on: boolean; onPress: () => void }) {
  const { theme, radius } = useTokens();
  const { fs } = useResponsive();
  const { api } = useSession();
  const { data } = useClientQuery(keys.myConversation(enquiry.id, PAGE), () => getConversation(api, enquiry.id));
  const last = data?.messages[data.messages.length - 1];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ minHeight: 44, padding: 14, gap: 5, borderRadius: radius.xs, backgroundColor: theme.surface.raised, borderWidth: 1, borderColor: on ? theme.border.gold : theme.border.subtle }}>
      <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13), color: theme.ink.primary }}>{`${enquiry.event_type} · ${calendarLabel(enquiry.preferred_date)}`}</Text>
      <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 10, color: theme.ink.tertiary }}>{enquiry.reference}</Text>
      {last ? <Text numberOfLines={2} style={{ fontFamily: "Inter_400Regular", fontSize: fs(12), lineHeight: fs(12) * 1.45, color: theme.ink.secondary }}>{last.text}</Text> : null}
      {data?.unread ? <Badge label={`${data.unread} new`} tone="gold" /> : null}
    </Pressable>
  );
}

function ConversationCard({ enquiry, draft, setDraft }: { enquiry: MyEnquiry; draft: string; setDraft: (text: string) => void }) {
  const { theme, radius } = useTokens();
  const { fs } = useResponsive();
  const { api } = useSession();
  const [count, setCount] = useState(PAGE);
  const q = useClientQuery(keys.myConversation(enquiry.id, count), () => getConversation(api, enquiry.id, count), {
    refetchInterval: REFRESH_MS,
    // The shorter conversation stays on screen while the longer one loads.
    placeholderData: (previous) => previous,
  });
  const send = useSendMessage();
  const read = useStudioMutation((sequence: number) => markRead(api, enquiry.id, sequence), () => ({ kind: "myMessage", enquiryId: enquiry.id }));
  const c = q.data;

  // What is on screen has been read. One try for each newest message; a failure leaves it as new.
  const tried = useRef(0);
  const { mutate: sendRead } = read;
  useEffect(() => {
    if (!c || !c.unread || c.latest <= tried.current) return;
    if (sendRead(c.latest)) tried.current = c.latest;
  }, [c, sendRead]);

  const submit = () => {
    const text = draft.trim();
    if (text) send.mutate({ enquiryId: enquiry.id, text }, { onSuccess: () => setDraft("") });
  };

  return (
    <Card style={{ padding: fs(20), gap: 14 }}>
      <View>
        <Display size={24}>{enquiry.event_type}</Display>
        <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11, color: theme.ink.tertiary, marginTop: 4 }}>{enquiry.reference}</Text>
      </View>
      {q.isPending ? <Loading label="Loading messages" /> : null}
      {q.isError ? <LoadFailed text={portalLoadMessage(q.error)} busy={q.isFetching} onRetry={() => { q.refetch(); }} /> : null}
      {c?.hasEarlier ? <Button label="Show earlier messages" variant="ghost" busy={q.isPlaceholderData} onPress={() => setCount((n) => n + PAGE)} /> : null}
      {c && !c.messages.length ? <Body muted>No messages yet.</Body> : null}
      {c?.messages.map((m) => {
        const mine = m.sender_scope === "client";
        return (
          <View key={m.id} testID={mine ? "message-mine" : "message-studio"} style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "85%", gap: 4, padding: 12, borderRadius: radius.sm, borderWidth: 1, borderColor: mine ? theme.border.gold : theme.border.subtle, backgroundColor: mine ? theme.brand.goldMuted : theme.surface.canvas }}>
            <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 10, color: theme.ink.tertiary }}>{`${mine ? "You" : "The studio"} · ${localDateTime(m.created_at)}`}</Text>
            <Text selectable style={{ fontFamily: "Inter_400Regular", fontSize: fs(14), lineHeight: fs(14) * 1.5, color: theme.ink.primary }}>{m.text}</Text>
          </View>
        );
      })}
      {c ? (
        <View style={{ gap: 10 }}>
          <TextInput value={draft} onChangeText={setDraft} editable={!send.isPending} multiline maxLength={MESSAGE_LIMIT}
            accessibilityLabel="Your message to the studio" placeholder="Write to the studio…" placeholderTextColor={theme.ink.tertiary}
            style={{ minHeight: 88, textAlignVertical: "top", padding: 12, borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs, backgroundColor: theme.surface.raised, fontFamily: "Inter_400Regular", fontSize: 15, color: theme.ink.primary }} />
          {send.isError ? <Alert text={sendFailedMessage(send.error)} /> : null}
          <Button label="Send message" icon="arrow" busy={send.isPending} disabled={!draft.trim()} onPress={submit} />
        </View>
      ) : null}
    </Card>
  );
}
