/**
 * Parent / guardian registration, saved by the backend (backend/kids_registration.py).
 *
 *  1. Linking code — ties the registration to one organisation. It works only
 *     while the studio has that organisation's registrations open.
 *  2. Register and give consent — guardian details, then each child: their
 *     class, group or team (listed with its primary staff member), name, year
 *     level and five consent options, every one of which starts off.
 *  3. Saved — each child's permanent unique number, group, siblings and consent.
 *
 * Nothing is kept on the device: what step 3 shows lasts for this visit only.
 */
import React from "react";
import { View, Text, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResponsive } from "~/hooks/useResponsive";
import { useSession } from "~/state/session";
import { ApiError } from "~/api/client";
import { newRequestId } from "~/api/publicEnquiry";
import {
  findOrganisation, kidsErrorMessage, submitRegistration, type OpenOrganisation, type RegisteredChild,
} from "~/api/kidsRegistration";
import { K, KIDS_EMAIL, TIERS, EMAIL_RE, blankDraftChild, consentSummary, groupLabel, fullName, type DraftChild } from "~/data/kids";
import {
  KF, KidsHeader, KEyebrow, KLabel, KBody, KButton, KShadowCard, KCard, KField, KAlert,
  KTagPill, KSwitchRow, KCheckRow, KSelect,
} from "~/components/kids/parts";

type Step = "code" | "form" | "account";

/** A registration saved during this visit. `family` is shared by the ones linked as siblings. */
interface Saved { id: string; org: OpenOrganisation; children: RegisteredChild[]; family: string | null; }

const UNAVAILABLE = `Registration is unavailable right now. Please try again, or email ${KIDS_EMAIL}.`;
/** The backend's limits. */
const LIMITS = { code: 40, name: 120, email: 254, phone: 40, year: 60, children: 10 } as const;

export default function KidsRegister() {
  const insets = useSafeAreaInsets();
  const { width } = useResponsive();
  const { api } = useSession();
  const scroller = React.useRef<ScrollView>(null);
  const top = () => scroller.current?.scrollTo({ y: 0, animated: false });

  const [step, setStep] = React.useState<Step>("code");
  const [code, setCode] = React.useState("");
  const [codeErr, setCodeErr] = React.useState("");
  const [org, setOrg] = React.useState<OpenOrganisation | null>(null);
  const [saved, setSaved] = React.useState<Saved[]>([]);
  const [g, setG] = React.useState({ name: "", email: "", phone: "" });
  const [g2On, setG2On] = React.useState(false);
  const [g2, setG2] = React.useState({ name: "", email: "" });
  const [kids, setKids] = React.useState<DraftChild[]>([blankDraftChild()]);
  // Off by default, like every consent option: siblings are linked only when the parent chooses it.
  const [linkSiblings, setLinkSiblings] = React.useState(false);
  const [attest, setAttest] = React.useState(false);
  const [err, setErr] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  // Set at once, so a double tap sends one request.
  const sending = React.useRef(false);
  // One id per filled form, reused on every retry, so a resend never registers a child twice.
  const [firstId] = React.useState(newRequestId);
  const requestId = React.useRef(firstId);

  const guardian = saved.length ? g : null;
  const pad = Math.round(Math.max(16, Math.min(28, width * 0.04)));
  const h1 = Math.round(Math.max(32, Math.min(44, width * 0.05)));
  const wide = width >= 520;
  const half = { flexBasis: wide ? "47%" : "100%", flexGrow: 1 } as const;

  // Linking joins the last registration made at this organisation, and any already linked to it.
  const previous = saved.filter((r) => r.org.code === org?.code).pop();
  const existing = saved.filter((r) => r === previous || (r.family && r.family === previous?.family)).flatMap((r) => r.children);
  const showSiblingLink = existing.length + kids.length > 1;
  const siblingOK = showSiblingLink && linkSiblings;
  const tiers = TIERS.filter((t) => t.k !== "sibling" || siblingOK);

  const setKid = (i: number, patch: Partial<DraftChild>) => { setKids((list) => list.map((k, j) => (j === i ? { ...k, ...patch } : k))); setErr(""); };

  /** Runs one request at a time; a second tap while it is out does nothing. */
  const once = async (work: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true; setBusy(true);
    try { await work(); } finally { sending.current = false; setBusy(false); }
  };
  const startForm = () => { requestId.current = newRequestId(); setKids([blankDraftChild()]); setLinkSiblings(false); setAttest(false); setErr(""); setStep("form"); top(); };

  const submitCode = () => once(async () => {
    if (!code.trim()) return setCodeErr("Enter the linking code from your organisation.");
    try {
      setOrg(await findOrganisation(api, code)); setCodeErr(""); startForm();
    } catch (e) { setCodeErr(kidsErrorMessage(e, UNAVAILABLE)); }
  });
  const changeCode = () => { setStep("code"); setCode(""); setOrg(null); setErr(""); top(); };

  const save = () => once(async () => {
    if (!org) return;
    if (!guardian && (!g.name.trim() || !EMAIL_RE.test(g.email.trim()))) return setErr("Add your full name and a valid email.");
    if (g2On && !g2.name.trim()) return setErr("Add the second guardian's name, or remove them.");
    if (g2On && g2.email.trim() && !EMAIL_RE.test(g2.email.trim())) return setErr("Check the second guardian's email.");
    if (kids.some((k) => !k.groupId)) return setErr("Choose a class, group or team for each child.");
    if (kids.some((k) => !k.first.trim() || !k.last.trim())) return setErr("Add a first and last name for each child.");
    if (!attest) return setErr("Confirm you are the parent, guardian or caregiver of each child.");
    setErr("");
    const linked = siblingOK ? previous : undefined;
    try {
      const receipt = await submitRegistration(api, {
        request_id: requestId.current,
        code: org.code,
        guardian: { name: g.name.trim(), email: g.email.trim(), phone: g.phone.trim() },
        second_guardian: g2On ? { name: g2.name.trim(), email: g2.email.trim() } : null,
        children: kids.map((k) => ({
          group_id: k.groupId, first: k.first.trim(), last: k.last.trim(), year: k.year.trim(),
          consent: { ...k.consent, sibling: siblingOK && !!k.consent.sibling },
        })),
        link_siblings: siblingOK,
        previous_id: linked?.id ?? null,
        attested: true,
      });
      const family = receipt.siblings_linked ? (linked ? linked.family ?? linked.id : receipt.id) : null;
      setSaved((list) => [
        ...list.map((r) => (r.id === linked?.id ? { ...r, family } : r)),
        { id: receipt.id, org, children: receipt.children, family },
      ]);
      setStep("account"); top();
    } catch (e) {
      // The organisation closed, or its classes changed: the form cannot be saved as it stands.
      if (e instanceof ApiError && e.kind === "not_found") return setErr("Registrations for this organisation have closed. Nothing was saved.");
      setErr(kidsErrorMessage(e, UNAVAILABLE));
    }
  });

  const groupOptions = (org?.groups ?? []).map((x) => ({ value: x.id, label: groupLabel(x) }));
  const siblingNames = [
    ...existing.map((c) => `${fullName(c)} (${c.uid})`),
    ...kids.map((k, i) => (k.first.trim() ? fullName(k) : `Child ${i + 1}`)),
  ].join(" · ");

  return (
    <View style={{ flex: 1, backgroundColor: K.ground }}>
      <KidsHeader>
        <Text numberOfLines={1} style={{ fontFamily: KF.semi, fontSize: 12, color: K.champagne }}>Parent registration</Text>
      </KidsHeader>
      <ScrollView ref={scroller} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: pad, paddingTop: Math.max(20, pad * 1.4), paddingBottom: insets.bottom + 64, gap: 18 }}>

        {step === "code" ? (
          <KShadowCard accent={K.gold} style={{ padding: Math.max(22, pad * 1.3), gap: 14 }}>
            <Text accessibilityRole="header" style={{ fontFamily: KF.display, fontSize: h1, lineHeight: h1, color: K.ink }}>Enter your linking code</Text>
            <KBody>Your centre, school or club sends this code when registrations open. It links your registration to that organisation.</KBody>
            <KField label="Linking code" mono value={code} onChangeText={(t) => { setCode(t.toUpperCase()); setCodeErr(""); }} placeholder="ILK-000000" maxLength={LIMITS.code} autoCapitalize="characters" onSubmit={submitCode} />
            {codeErr ? <KAlert>{codeErr}</KAlert> : null}
            <KButton label={busy ? "Checking…" : "Continue"} full height={52} onPress={submitCode} />
          </KShadowCard>
        ) : null}

        {step === "form" && org ? (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 20, backgroundColor: K.greenTint, borderWidth: 1.5, borderColor: K.green }}>
              <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
                <KLabel color={K.greenLink}>{org.type} · {org.code}</KLabel>
                <Text style={{ fontFamily: KF.display, fontSize: 22, lineHeight: 24, color: K.ink }}>{org.name}</Text>
              </View>
              <KButton label="Change code" variant="outline" height={44} onPress={changeCode} />
            </View>
            <Text accessibilityRole="header" style={{ fontFamily: KF.display, fontSize: h1, lineHeight: h1, color: K.ink }}>Register and give consent</Text>

            {guardian ? (
              <KCard>
                <KLabel>Registering as</KLabel>
                <Text style={{ fontFamily: KF.display, fontSize: 24, color: K.ink }}>{guardian.name}</Text>
                <Text style={{ fontFamily: KF.mono, fontSize: 12, color: K.muted }}>{guardian.email}</Text>
              </KCard>
            ) : (
              <KCard>
                <Text style={{ fontFamily: KF.display, fontSize: 24, color: K.ink }}>Parent, guardian or caregiver</Text>
                <KField label="Full name" maxLength={LIMITS.name} value={g.name} onChangeText={(v) => { setG((s) => ({ ...s, name: v })); setErr(""); }} autoCapitalize="words" />
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                  <KField style={half} label="Email" maxLength={LIMITS.email} value={g.email} onChangeText={(v) => { setG((s) => ({ ...s, email: v })); setErr(""); }} keyboardType="email-address" autoCapitalize="none" />
                  <KField style={half} label="Mobile" maxLength={LIMITS.phone} value={g.phone} onChangeText={(v) => setG((s) => ({ ...s, phone: v }))} keyboardType="phone-pad" />
                </View>
                {g2On ? (
                  <View style={{ gap: 10, paddingTop: 12, borderTopWidth: 1.5, borderStyle: "dashed", borderTopColor: "rgba(22,19,14,0.16)" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <Text style={{ fontFamily: KF.bold, fontSize: 14, color: K.ink }}>Second guardian</Text>
                      <KButton label="Remove" variant="danger" height={44} accessibilityLabel="Remove second guardian" onPress={() => { setG2On(false); setG2({ name: "", email: "" }); }} />
                    </View>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                      <KField style={half} label="Full name" maxLength={LIMITS.name} value={g2.name} onChangeText={(v) => { setG2((s) => ({ ...s, name: v })); setErr(""); }} autoCapitalize="words" />
                      <KField style={half} label="Email" maxLength={LIMITS.email} value={g2.email} onChangeText={(v) => setG2((s) => ({ ...s, email: v }))} keyboardType="email-address" autoCapitalize="none" />
                    </View>
                  </View>
                ) : (
                  <KButton label="+ Add a second guardian" variant="dashed" height={44} onPress={() => setG2On(true)} />
                )}
              </KCard>
            )}

            {kids.map((k, i) => {
              const anyOn = tiers.some((t) => k.consent[t.k]);
              return (
                <KShadowCard key={i} accent={K.green} offset={5} radius={24} style={{ padding: Math.max(18, pad), gap: 14 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: K.gold, alignItems: "center", justifyContent: "center" }}>
                        <Text style={{ fontFamily: KF.display, fontSize: 20, lineHeight: 24, color: K.ink }}>{i + 1}</Text>
                      </View>
                      <Text style={{ fontFamily: KF.display, fontSize: 24, color: K.ink }}>Child</Text>
                    </View>
                    {kids.length > 1 ? <KButton label="Remove" variant="danger" height={44} accessibilityLabel={`Remove child ${i + 1}`} onPress={() => setKids((list) => list.filter((_, j) => j !== i))} /> : null}
                  </View>
                  <KSelect label="Class, group or team" placeholder="Choose a class, group or team" value={k.groupId} options={groupOptions} onChange={(v) => setKid(i, { groupId: v })} />
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                    <KField style={half} label="First name" maxLength={LIMITS.name} value={k.first} onChangeText={(v) => setKid(i, { first: v })} autoCapitalize="words" />
                    <KField style={half} label="Last name" maxLength={LIMITS.name} value={k.last} onChangeText={(v) => setKid(i, { last: v })} autoCapitalize="words" />
                    <KField style={half} label="Year level or age group" maxLength={LIMITS.year} value={k.year} onChangeText={(v) => setKid(i, { year: v })} />
                  </View>
                  <View style={{ gap: 8 }}>
                    <KLabel>Consent</KLabel>
                    {tiers.map((t) => (
                      <KSwitchRow key={t.k} label={t.label} sub={t.sub} on={!!k.consent[t.k]} onToggle={() => setKid(i, { consent: { ...k.consent, [t.k]: !k.consent[t.k] } })} />
                    ))}
                    {!anyOn ? (
                      <View style={{ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, backgroundColor: K.errorBg }}>
                        <Text style={{ fontFamily: KF.body, fontSize: 13.5, lineHeight: 20, color: K.error }}>With no consent selected, this child will be excluded from all photos.</Text>
                      </View>
                    ) : null}
                  </View>
                </KShadowCard>
              );
            })}

            {kids.length < LIMITS.children ? <KButton label="+ Add another child" variant="dashed" full height={52} style={{ borderRadius: 20 }} onPress={() => setKids((list) => [...list, blankDraftChild()])} /> : null}

            {showSiblingLink ? (
              <KCheckRow on={linkSiblings} onToggle={() => setLinkSiblings((v) => !v)} label="Link these children as siblings">
                <Text style={{ fontFamily: KF.semi, fontSize: 14.5, color: K.ink }}>Link these children as siblings</Text>
                <Text style={{ fontFamily: KF.body, fontSize: 13, lineHeight: 19.5, color: K.greenLink }}>{siblingNames}</Text>
                <Text style={{ fontFamily: KF.body, fontSize: 13, lineHeight: 19.5, color: K.muted }}>Siblings can be in different classes or teams. Each child keeps their own permanent unique number.</Text>
              </KCheckRow>
            ) : null}

            <KCheckRow on={attest} onToggle={() => { setAttest((v) => !v); setErr(""); }} label="I am the parent, legal guardian or caregiver of each child registered here">
              <Text style={{ fontFamily: KF.body, fontSize: 14.5, lineHeight: 21, color: K.ink }}>I am the parent, legal guardian or caregiver of each child registered here, and the consent above is my choice.</Text>
            </KCheckRow>
            {err ? <KAlert>{err}</KAlert> : null}
            <KButton label={busy ? "Saving…" : "Save registration"} full height={56} onPress={save} />
          </>
        ) : null}

        {step === "account" ? (
          <>
            <View style={{ gap: 6 }}>
              <KEyebrow>Registration saved · {g.name.trim()}</KEyebrow>
              <Text accessibilityRole="header" style={{ fontFamily: KF.display, fontSize: h1, lineHeight: h1, color: K.ink }}>Your children</Text>
              <KBody size={14.5}>Each child has a unique number. Keep a note of it: it links your registration to their gallery once the shoot is complete.</KBody>
            </View>
            {saved.flatMap((r) => r.children.map((c) => {
              const group = r.org.groups.find((x) => x.id === c.group_id);
              const siblings = r.family ? saved.filter((x) => x.family === r.family).flatMap((x) => x.children).filter((x) => x.uid !== c.uid) : [];
              const consent = consentSummary(c.consent, !!r.family);
              return (
                <KShadowCard key={c.uid} accent={K.gold} offset={5} radius={24} style={{ padding: Math.max(18, pad) }}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                    <Text style={{ flex: 1, minWidth: 160, fontFamily: KF.display, fontSize: 26, lineHeight: 28, color: K.ink }}>{fullName(c)}</Text>
                    <View style={{ paddingVertical: 4, paddingHorizontal: 10, borderRadius: 8, backgroundColor: K.goldTint, borderWidth: 1.5, borderColor: K.gold }}>
                      <Text selectable style={{ fontFamily: KF.mono, fontSize: 13, color: K.ink }}>{c.uid}</Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: K.green }} />
                    <Text style={{ flex: 1, fontFamily: KF.body, fontSize: 13.5, lineHeight: 19, color: K.ink }}>{r.org.name}{group ? ` · ${groupLabel(group)}` : ""}</Text>
                  </View>
                  {siblings.length ? <Text style={{ fontFamily: KF.semi, fontSize: 13, lineHeight: 19.5, color: K.ink }}>Siblings: {siblings.map((x) => `${fullName(x)} (${x.uid})`).join(", ")}</Text> : null}
                  <Text style={{ fontFamily: KF.body, fontSize: 13, lineHeight: 19.5, color: consent.excluded ? K.error : K.greenLink }}>{consent.text}</Text>
                  <KTagPill label="Gallery opens after the shoot" bg={K.panel} />
                </KShadowCard>
              );
            }))}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <KButton label="Register another child" onPress={startForm} />
              <KButton label="Enter another linking code" variant="outline" onPress={changeCode} />
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
