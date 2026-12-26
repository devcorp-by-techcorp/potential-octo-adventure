/**
 * IntakeScreen — the client's pre-shoot questionnaire stepper. The answers are sent as one message
 * in the conversation on their enquiry. Keyboard-aware, single-column form that reflows chip
 * options by available width.
 */
import React, { useState } from "react";
import { View, Text, ScrollView, TextInput, Pressable, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter } from "expo-router";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Display, Body, Button } from "~/components/ui";
import { Icon } from "~/components/Icon";
import { useSession } from "~/state/session";
import { FIELD_LIMIT, INTAKE_STEPS, NOTES_LIMIT, intakeMessage } from "~/data/intake";
import { melbourneToday } from "~/data/dates";
import { useClientQuery } from "~/query/QueryProvider";
import { keys } from "~/query/keys";
import { useSendMessage } from "~/hooks/useSendMessage";
import { leadBooking, listMyBookings, listMyEnquiries, portalLoadMessage, sendFailedMessage } from "~/api/clientPortal";
import { Alert } from "~/components/BookingDetail";
import { LoadFailed } from "~/components/LoadFailed";

export function IntakeScreen() {
  const { theme, radius } = useTokens();
  const { gutter } = useResponsive();
  const { api, identity } = useSession();
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const router = useRouter();
  const bookings = useClientQuery(keys.myBookings(), () => listMyBookings(api));
  const enquiries = useClientQuery(keys.myEnquiries(), () => listMyEnquiries(api));
  const send = useSendMessage();
  // The answers go to the conversation about the booking the home screen leads with, else the newest enquiry.
  const loading = bookings.isPending || enquiries.isPending;
  const failed = [bookings, enquiries].filter((q) => q.isError);
  const enquiryId = loading || failed.length ? null : leadBooking(bookings.data ?? [], melbourneToday())?.enquiry_id ?? enquiries.data?.[0]?.id ?? null;
  const [ans, setAns] = useState<Record<string, any>>({
    names: identity?.name ?? "", email: identity?.email ?? "", date: "", venue: "", guests: "", moments: {}, notes: "",
  });

  const set = (k: string, v: any) => setAns((a) => ({ ...a, [k]: v }));
  const toggleMoment = (m: string) => setAns((a) => { const n = { ...a.moments }; n[m] ? delete n[m] : (n[m] = true); return { ...a, moments: n }; });
  const cur = INTAKE_STEPS[step];
  const last = step === INTAKE_STEPS.length - 1;
  const submit = () => {
    if (enquiryId) send.mutate({ enquiryId, text: intakeMessage(ans) }, { onSuccess: () => setDone(true) });
  };

  if (done) {
    return (
      <ScrollView contentContainerStyle={{ padding: gutter, flexGrow: 1, justifyContent: "center" }}>
        <View style={{ maxWidth: 520, alignSelf: "center", alignItems: "center", borderWidth: 1, borderColor: theme.border.gold, borderRadius: radius.sm, backgroundColor: theme.surface.raised, padding: 40 }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: theme.brand.goldMuted, alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
            <Icon name="check" size={26} color={theme.brand.gold} />
          </View>
          <Display size={30} style={{ marginBottom: 8 }}>Thank you</Display>
          <Body muted style={{ textAlign: "center" }}>Your answers are with the studio, and you can see them in your inbox.</Body>
          <Button label="Open inbox" variant="ghost" style={{ marginTop: 20 }} onPress={() => router.replace("/(client)/inbox")} />
        </View>
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: gutter }} keyboardShouldPersistTaps="handled">
        <View style={{ maxWidth: 640, width: "100%", alignSelf: "center" }}>
          <Eyebrow>Wedding intake</Eyebrow>
          <Display size={36} style={{ marginTop: 6, marginBottom: 14 }}>{cur.title}</Display>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 22 }}>
            {INTAKE_STEPS.map((_, i) => (
              <View key={i} style={{ height: 5, width: i === step ? 28 : 8, borderRadius: 3, backgroundColor: i < step ? theme.brand.gold : i === step ? theme.brand.goldHover : theme.border.default }} />
            ))}
            <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11, color: theme.ink.tertiary, marginLeft: 6 }}>{step + 1} / {INTAKE_STEPS.length}</Text>
          </View>

          <View style={{ gap: 16 }}>
            {cur.fields.map((f: any) => (
              <View key={f.key}>
                <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 12, color: theme.ink.secondary, marginBottom: 6 }}>{f.label}</Text>
                {f.type === "chips" ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {f.options.map((o: string) => {
                      const on = !!ans.moments[o];
                      return (
                        <Pressable key={o} onPress={() => toggleMoment(o)} style={{ minHeight: 40, paddingVertical: 9, paddingHorizontal: 14, borderRadius: 9999, backgroundColor: on ? theme.brand.gold : theme.surface.raised, borderWidth: 1, borderColor: on ? theme.brand.gold : theme.border.default }}>
                          <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: on ? theme.ink.inverse : theme.ink.primary }}>{o}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <TextInput
                    value={ans[f.key]}
                    onChangeText={(v) => set(f.key, v)}
                    placeholder={f.ph}
                    placeholderTextColor={theme.ink.tertiary}
                    multiline={f.type === "area"}
                    maxLength={f.type === "area" ? NOTES_LIMIT : FIELD_LIMIT}
                    accessibilityLabel={f.label}
                    style={{ minHeight: f.type === "area" ? 110 : 46, textAlignVertical: f.type === "area" ? "top" : "center", paddingHorizontal: 14, paddingVertical: f.type === "area" ? 12 : 0, borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs, backgroundColor: theme.surface.raised, color: theme.ink.primary, fontSize: 15 }}
                  />
                )}
              </View>
            ))}
          </View>

          {last && failed.length ? <LoadFailed text={portalLoadMessage(failed[0].error)} busy={failed.some((q) => q.isFetching)} onRetry={() => failed.forEach((q) => { q.refetch(); })} /> : null}
          {last && !loading && !failed.length && !enquiryId ? <Body muted style={{ marginTop: 16 }}>You can send your answers once the studio has shared your enquiry with this account.</Body> : null}
          {send.isError ? <View style={{ marginTop: 16 }}><Alert text={sendFailedMessage(send.error)} /></View> : null}
          <View style={{ flexDirection: "row", gap: 10, marginTop: 26, alignItems: "center" }}>
            {step > 0 ? <Button label="Back" icon="chevronL" variant="ghost" onPress={() => setStep((s) => s - 1)} /> : null}
            <View style={{ flex: 1 }} />
            <Button label={last ? "Submit" : "Continue"} icon="chevronR" busy={send.isPending || (last && loading)} disabled={last && !enquiryId} onPress={() => (last ? submit() : setStep((s) => s + 1))} />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
