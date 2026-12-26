/**
 * "Begin an enquiry" — the studio site's tentative-request flow as a three-step
 * sheet: the date and session → your details → received.
 *
 * Choosing a date reserves nothing. A submission is a real record: it is sent to
 * the backend (`POST /api/bookings`), lands in the studio's Inquiries as a new
 * enquiry, and the backend's reference is shown. Dates before today in Melbourne
 * are refused; the backend checks again. No pricing is shown. Booked dates are
 * not struck through: there is no public availability endpoint (a recorded trim).
 *
 * One request_id per filled form, reused on every retry, so a resend after a lost
 * response never makes a duplicate; a new one after success or after a 409.
 *
 * Bottom sheet on a handset, centred panel when there is width.
 */
import React from "react";
import { View, Text, Pressable, Modal, ScrollView, TextInput, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Body, Button } from "~/components/ui";
import { Icon } from "~/components/Icon";
import { useSession } from "~/state/session";
import { ApiError } from "~/api/client";
import { addMonths, longDateLabel, melbourneToday, monthGrid, monthLabel } from "~/data/dates";
import {
  COLLECTION_CHOICES, ENQUIRY_LIMITS, EVENT_TYPES, buildSubmission, collectionValue, enquiryErrorMessage, newRequestId, submitEnquiry,
} from "~/api/publicEnquiry";
import type { CollectionChoice, EventType } from "~/api/publicEnquiry";
import type { LumaDraft } from "~/api/luma";

/** How far ahead the calendar opens, in months after the current Melbourne month. */
const MONTHS_AHEAD = 24;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** The backend's own email rule (entry.py `email_valid`). */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const pad2 = (n: number) => String(n).padStart(2, "0");
const BLANK = { name: "", email: "", phone: "", venue: "", message: "" };
export const CONSENT_LABEL = "I agree to Illuminate Studios contacting me about this enquiry";
const isChoice = (c: string | null | undefined): c is CollectionChoice => !!c && (COLLECTION_CHOICES as readonly string[]).includes(c);

/** Luma's date, if the calendar could offer it. */
function draftDate(draft: LumaDraft | undefined, today: string): string | null {
  const d = draft?.preferred_date;
  return d && d >= today && d.slice(0, 7) <= addMonths(today.slice(0, 7), MONTHS_AHEAD) ? d : null;
}

export const EnquirySheet: React.FC<{ visible: boolean; onClose: () => void; initialPackage?: string | null; draft?: LumaDraft }> = ({ visible, onClose, initialPackage, draft }) => {
  const { theme, radius } = useTokens();
  const { width, fs } = useResponsive();
  const insets = useSafeAreaInsets();
  // The public endpoint needs no session; the client works signed out.
  const { api } = useSession();

  // Melbourne decides "today", wherever the viewer is; re-read each time the sheet opens.
  const [today, setToday] = React.useState(melbourneToday);
  const [step, setStep] = React.useState<0 | 1 | 2>(0);
  // `draft`, what the visitor told Luma, fills the form once, when it first opens. All of it can be changed.
  const [date, setDate] = React.useState<string | null>(() => draftDate(draft, today));
  const [month, setMonth] = React.useState(() => (date ?? today).slice(0, 7));
  const [type, setType] = React.useState<EventType>(() => EVENT_TYPES.find((t) => t === draft?.event_type) ?? "Wedding");
  const [pkg, setPkg] = React.useState<CollectionChoice>(() => COLLECTION_CHOICES.find((c) => collectionValue(c) === draft?.collection) ?? "Signature");
  const [v, setV] = React.useState(() => ({
    name: draft?.name ?? "", email: draft?.email ?? "", phone: draft?.phone ?? "", venue: draft?.venue ?? "", message: draft?.message ?? "",
  }));
  const [consent, setConsent] = React.useState(false);
  const [error, setError] = React.useState("");
  const [ref, setRef] = React.useState("");
  const [sending, setSending] = React.useState(false);
  // One id per filled form, kept across retries; set synchronously so a double tap sends once.
  const [firstRequestId] = React.useState(newRequestId);
  const requestId = React.useRef(firstRequestId);
  const sendingRef = React.useRef(false);
  // The date the backend actually received, shown on the receipt.
  const [sentDate, setSentDate] = React.useState<string | null>(null);

  // Opening from a collection card preselects that collection.
  React.useEffect(() => { if (visible && isChoice(initialPackage)) setPkg(initialPackage); }, [visible, initialPackage]);
  React.useEffect(() => {
    if (!visible) return;
    const now = melbourneToday();
    setToday(now);
    setMonth((cur) => (cur < now.slice(0, 7) ? now.slice(0, 7) : cur));
    setDate((cur) => (cur && cur < now ? null : cur));
  }, [visible]);

  const close = () => {
    // A pending send owns the form until it settles, so its outcome lands on the form it sent.
    if (sendingRef.current) return;
    onClose();
    setError("");
    if (step === 2) { setStep(0); setDate(null); setV(BLANK); setConsent(false); setRef(""); setSentDate(null); } else setStep(0);
  };

  const first = today.slice(0, 7);
  const last = addMonths(first, MONTHS_AHEAD);
  const { lead, days } = monthGrid(month);
  const shift = (n: number) => {
    const key = addMonths(month, n);
    if (key < first) return setError("Earlier dates have already passed.");
    if (key > last) return setError(`Dates after ${monthLabel(last)} are not open yet.`);
    setError(""); setMonth(key);
  };
  const kindOf = (iso: string) => (iso < today ? "past" : "open");
  const pick = (iso: string) => {
    if (kindOf(iso) === "past") return setError("That date has already passed.");
    setDate(iso); setError("");
  };

  const send = async () => {
    if (sendingRef.current || !date) return;
    sendingRef.current = true; setSending(true); setError("");
    const submitted = date;
    try {
      const receipt = await submitEnquiry(api, buildSubmission({ ...v, eventType: type, date: submitted, collection: pkg }, requestId.current));
      requestId.current = newRequestId();
      setSentDate(submitted); setRef(receipt.reference); setStep(2);
    } catch (e) {
      // A 409 means this id was already used with other details: the next send is a new form.
      if (e instanceof ApiError && e.kind === "conflict") requestId.current = newRequestId();
      setError(enquiryErrorMessage(e));
    } finally {
      sendingRef.current = false; setSending(false);
    }
  };

  const next = () => {
    if (step === 0) {
      if (!date) return setError("Choose a preferred date to continue.");
      if (date < today) return setError("That date has already passed.");
      setError(""); return setStep(1);
    }
    if (step === 1) {
      if (!v.name.trim()) return setError("A name is required.");
      if (!EMAIL_RE.test(v.email.trim())) return setError("A valid email is required — the studio replies there.");
      if (!consent) return setError("Please confirm we may contact you.");
      void send(); return;
    }
    close();
  };
  const back = () => { if (sendingRef.current) return; if (step === 0) return close(); setError(""); setStep(0); };

  const wide = width >= 640;
  const cell = Math.max(40, Math.min(48, Math.floor((Math.min(width, 560) - 40 - 6 * 4) / 7)));
  const label9 = { fontFamily: "Inter_600SemiBold", textTransform: "uppercase" as const, letterSpacing: 1.5, fontSize: 9.5, color: theme.ink.tertiary };
  const input = { minHeight: 46, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs, backgroundColor: theme.surface.raised, fontFamily: "Inter_400Regular", fontSize: 15, color: theme.ink.primary };
  const chip = (on: boolean) => ({ minHeight: 44, paddingHorizontal: 14, justifyContent: "center" as const, borderRadius: 999, borderWidth: 1, borderColor: on ? theme.brand.gold : theme.border.default, backgroundColor: on ? theme.brand.gold : theme.surface.raised });
  const chipText = (on: boolean) => ({ fontFamily: "Inter_600SemiBold", fontSize: 11.5, letterSpacing: 0.4, color: on ? theme.ink.inverse : theme.ink.secondary });
  const field = (k: Exclude<keyof typeof BLANK, "message">, label: string, placeholder: string, opts: { keyboard?: "email-address" | "phone-pad"; caps?: "none" | "words"; half?: boolean } = {}) => (
    <View style={{ flexBasis: opts.half && wide ? "47%" : "100%", flexGrow: 1, gap: 6 }}>
      <Text style={label9}>{label}</Text>
      <TextInput value={v[k]} onChangeText={(t) => { setV((s) => ({ ...s, [k]: t })); setError(""); }} placeholder={placeholder} placeholderTextColor={theme.ink.tertiary}
        accessibilityLabel={label} keyboardType={opts.keyboard} autoCapitalize={opts.caps} autoCorrect={false} maxLength={ENQUIRY_LIMITS[k]} style={input} />
    </View>
  );

  const stepLabel = ["Step 1 of 3 · The date", "Step 2 of 3 · Your details", "Step 3 of 3 · Received"][step];
  const title = ["Select a preferred date", "Tell us about the day", "Received for review"][step];

  return (
    <Modal visible={visible} transparent animationType={wide ? "fade" : "slide"} onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable onPress={close} accessibilityLabel="Close enquiry" style={{ flex: 1, backgroundColor: theme.scrim, justifyContent: wide ? "center" : "flex-end", alignItems: "center", padding: wide ? 20 : 0 }}>
          <Pressable onPress={() => {}} accessibilityViewIsModal
            style={[{ width: "100%", maxWidth: 560, maxHeight: wide ? "92%" : "94%", backgroundColor: theme.surface.canvas, borderWidth: 1, borderColor: theme.border.gold, overflow: "hidden" },
              wide ? { borderRadius: 8 } : { borderTopLeftRadius: 12, borderTopRightRadius: 12, borderBottomWidth: 0 }]}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 20, paddingTop: 18 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[label9, { color: theme.brand.gold }]}>{stepLabel}</Text>
                <Text accessibilityRole="header" style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: fs(26), color: theme.ink.primary, marginTop: 4 }}>{title}</Text>
              </View>
              <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                <Icon name="close" size={20} color={theme.ink.tertiary} />
              </Pressable>
            </View>
            <View style={{ flexDirection: "row", gap: 6, paddingHorizontal: 20, paddingTop: 12 }}>
              {[0, 1, 2].map((i) => <View key={i} style={{ flex: 1, height: 3, borderRadius: 999, backgroundColor: i <= step ? theme.brand.gold : theme.border.default }} />)}
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 16 }}>
              {step === 0 ? (
                <>
                  <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 20, color: theme.ink.secondary }}>
                    Choosing a date sends a tentative request for studio review — no date is reserved, held or confirmed by this form.
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Pressable onPress={() => shift(-1)} accessibilityRole="button" accessibilityLabel="Previous month" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs }}>
                      <Icon name="chevronL" size={18} color={theme.ink.secondary} />
                    </Pressable>
                    <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 20, color: theme.ink.primary }}>{monthLabel(month)}</Text>
                    <Pressable onPress={() => shift(1)} accessibilityRole="button" accessibilityLabel="Next month" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs }}>
                      <Icon name="chevronR" size={18} color={theme.ink.secondary} />
                    </Pressable>
                  </View>
                  <View style={{ alignSelf: "center", width: cell * 7 + 24 }}>
                    <View style={{ flexDirection: "row", gap: 4, marginBottom: 4 }}>
                      {WEEKDAYS.map((d) => <Text key={d} style={[label9, { width: cell, textAlign: "center", fontSize: 9 }]}>{d}</Text>)}
                    </View>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                      {Array.from({ length: lead }).map((_, i) => <View key={"l" + i} style={{ width: cell, height: cell }} />)}
                      {Array.from({ length: days }).map((_, i) => {
                        const iso = `${month}-${pad2(i + 1)}`;
                        const k = kindOf(iso), on = date === iso;
                        return (
                          <Pressable key={iso} onPress={() => pick(iso)} accessibilityRole="button" accessibilityState={{ selected: on, disabled: k !== "open" }}
                            accessibilityLabel={`${longDateLabel(iso)}${k === "past" ? ", past" : on ? ", selected" : ""}`}
                            style={{ width: cell, height: cell, alignItems: "center", justifyContent: "center", borderRadius: radius.xs, borderWidth: 1,
                              borderColor: on ? theme.brand.gold : k === "open" ? theme.border.default : theme.border.subtle,
                              backgroundColor: on ? theme.brand.gold : k === "past" ? "transparent" : theme.surface.raised }}>
                            <Text style={{ fontFamily: on ? "Inter_600SemiBold" : "Inter_400Regular", fontSize: 14, color: on ? theme.ink.inverse : k === "open" ? theme.ink.primary : theme.ink.tertiary, opacity: k === "past" ? 0.55 : 1 }}>{i + 1}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14, justifyContent: "center" }}>
                    {([["Available", theme.surface.raised, theme.border.default], ["Past", "transparent", theme.border.subtle]] as const).map(([l, bg, bd]) => (
                      <View key={l} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: bg, borderWidth: 1, borderColor: bd }} />
                        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: theme.ink.tertiary }}>{l}</Text>
                      </View>
                    ))}
                  </View>
                  <View style={{ height: 1, backgroundColor: theme.border.subtle }} />
                  <View style={{ gap: 8 }}>
                    <Text style={label9}>What kind of session?</Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {EVENT_TYPES.map((t) => (
                        <Pressable key={t} onPress={() => { setType(t); setError(""); }} accessibilityRole="button" accessibilityState={{ selected: type === t }} style={chip(type === t)}><Text style={chipText(type === t)}>{t}</Text></Pressable>
                      ))}
                    </View>
                  </View>
                  <View style={{ gap: 8 }}>
                    <Text style={label9}>Collection you have in mind</Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {COLLECTION_CHOICES.map((p) => (
                        <Pressable key={p} onPress={() => { setPkg(p); setError(""); }} accessibilityRole="button" accessibilityState={{ selected: pkg === p }} accessibilityLabel={`${p} collection`} style={chip(pkg === p)}><Text style={chipText(pkg === p)}>{p}</Text></Pressable>
                      ))}
                    </View>
                  </View>
                </>
              ) : null}

              {step === 1 ? (
                <>
                  <View style={{ paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.border.gold, borderRadius: radius.xs, backgroundColor: theme.brand.goldMuted }}>
                    <Text style={{ fontFamily: "Inter_500Medium", fontSize: 12.5, lineHeight: 18, color: theme.ink.primary }}>{[date ? longDateLabel(date) : "No date chosen", type, pkg].join("  ·  ")}</Text>
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                    {field("name", "Full name · required", "Who should we write to?", { caps: "words", half: true })}
                    {field("email", "Email · required", "you@email.com", { keyboard: "email-address", caps: "none", half: true })}
                    {field("phone", "Phone", "+61 4…", { keyboard: "phone-pad", half: true })}
                    {field("venue", "Venue or location", "Where is it happening?", { half: true })}
                  </View>
                  <View style={{ gap: 6 }}>
                    <Text style={label9}>A few words about the day</Text>
                    <TextInput value={v.message} onChangeText={(t) => setV((s) => ({ ...s, message: t }))} placeholder="Anything that would help us picture it…" placeholderTextColor={theme.ink.tertiary}
                      accessibilityLabel="A few words about the day" multiline numberOfLines={4} maxLength={ENQUIRY_LIMITS.message} style={[input, { minHeight: 96, textAlignVertical: "top" }]} />
                  </View>
                  <Pressable onPress={() => { setConsent((c) => !c); setError(""); }} accessibilityRole="checkbox" accessibilityState={{ checked: consent }} aria-checked={consent}
                    accessibilityLabel={CONSENT_LABEL} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, paddingVertical: 6 }}>
                    <View style={{ width: 22, height: 22, borderRadius: radius.xs, borderWidth: 1, borderColor: consent ? theme.brand.gold : theme.border.default, backgroundColor: consent ? theme.brand.gold : theme.surface.raised, alignItems: "center", justifyContent: "center" }}>
                      {consent ? <Icon name="check" size={14} color={theme.ink.inverse} /> : null}
                    </View>
                    <Body size={13} style={{ flex: 1, minWidth: 0 }}>{CONSENT_LABEL}</Body>
                  </Pressable>
                </>
              ) : null}

              {step === 2 ? (
                <View style={{ alignItems: "center", gap: 12, paddingVertical: 12 }}>
                  <View style={{ width: 56, height: 56, borderRadius: 28, borderWidth: 1, borderColor: theme.border.gold, backgroundColor: theme.brand.goldMuted, alignItems: "center", justifyContent: "center" }}>
                    <Icon name="check" size={28} color={theme.brand.gold} />
                  </View>
                  <Text selectable style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 18, letterSpacing: 1.5, color: theme.brand.gold }}>{ref}</Text>
                  <Text style={{ fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 22, color: theme.ink.secondary, textAlign: "center", maxWidth: 420 }}>
                    {sentDate ? `Your tentative request for ${longDateLabel(sentDate)} has been received for studio review. Nothing is reserved, held or confirmed until the studio confirms it with you.` : "Your tentative request has been received for studio review."}
                  </Text>
                </View>
              ) : null}

              {error ? (
                <View accessibilityRole="alert" style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.xs, borderWidth: 1, borderColor: theme.status.warning, backgroundColor: "rgba(212,163,86,0.12)" }}>
                  <Text style={{ fontFamily: "Inter_500Medium", fontSize: 12.5, lineHeight: 18, color: theme.ink.primary }}>{error}</Text>
                </View>
              ) : null}
            </ScrollView>

            <View style={{ flexDirection: "row", gap: 10, justifyContent: "flex-end", paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 + (wide ? 0 : insets.bottom), borderTopWidth: 1, borderTopColor: theme.border.subtle }}>
              {step < 2 ? <Button label={step === 0 ? "Cancel" : "Change date"} variant="ghost" onPress={back} disabled={step === 1 && sending} /> : null}
              <Button label={step === 0 ? "Continue" : step === 1 ? "Send tentative request" : "Close"} icon={step === 1 ? "arrow" : undefined} onPress={next} busy={step === 1 && sending} />
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
};
