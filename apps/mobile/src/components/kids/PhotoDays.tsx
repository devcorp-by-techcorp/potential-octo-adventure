/**
 * Staff: the Kids workspace's Dashboard, Bookings, Shoot Tracker and Inquiries. All of them read the
 * same organisations as the Organisations tab, so a school added there is in every list. Enquiries
 * are the ones sent from the Kids forms; staff answer them in the main inbox.
 */
import React from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { useSession } from "~/state/session";
import { ApiError } from "~/api/client";
import { Eyebrow, Display, Body, Card, Badge, Button } from "~/components/ui";
import { Icon } from "~/components/Icon";
import { Alert } from "~/components/BookingDetail";
import { LoadFailed } from "~/components/LoadFailed";
import { Choice, Field, FormButtons } from "~/components/kids/form";
import { keys } from "~/query/keys";
import { useStudioMutation, useStudioQuery } from "~/query/QueryProvider";
import { calendarLabel, melbourneDate, melbourneToday, parseTypedDate, typedDate } from "~/data/dates";
import { enquiriesLoadMessage, listKidsEnquiries, statusLabel, type EnquirySummary } from "~/api/studio/enquiries";
import {
  PHOTO_DAY_STAGES, PHOTO_DAY_STATUSES, kidsErrorMessage, listOrganisations, savePhotoDay,
  type OrgGroup, type Organisation, type PhotoDay,
} from "~/api/kidsRegistration";

const SAVE_FAILED = "This could not be saved. Please try again.";
const changed = () => ({ kind: "kidsOrganisation" }) as const;
export const stageLabel = (day: PhotoDay) => PHOTO_DAY_STAGES.find(([k]) => k === day.stage)?.[1] ?? "";
export const registrationsLabel = (o: Organisation) => (o.registration_open ? "Registrations open" : "Registrations closed");
/** How many children are expected: every group's number added up, or the photo day's while a group has none. */
export const expectedChildren = (o: Organisation) =>
  o.groups.length && o.groups.every((g) => g.expected) ? o.groups.reduce((n, g) => n + (g.expected ?? 0), 0) : o.photo_day?.expected_children ?? null;
export const registeredLabel = (o: Organisation) => {
  const expected = expectedChildren(o);
  return expected ? `${o.registered} of ${expected} registered` : `${o.registered} registered`;
};
/** `"20/24"`, or `"20 registered"` while no number is expected. */
export const groupCount = (o: Organisation, g: OrgGroup) => {
  const n = o.registered_by_group[g.id] ?? 0;
  return g.expected ? `${n}/${g.expected}` : `${n} registered`;
};

// ── What every Kids list reads ────────────────────────────────────────────
export function useOrganisations() {
  const { api } = useSession();
  return useStudioQuery(keys.kidsOrganisations(), () => listOrganisations(api));
}
export function useKidsEnquiries() {
  const { api } = useSession();
  return useStudioQuery(keys.kidsEnquiries(), () => listKidsEnquiries(api));
}
/** Booked days first, soonest first, then the organisations with none, by name. */
export const byPhotoDay = (items: Organisation[]) =>
  [...items].sort((a, b) => (a.photo_day?.date ?? "9999").localeCompare(b.photo_day?.date ?? "9999") || a.name.localeCompare(b.name));
/** Photo days from today in Melbourne, soonest first. */
export const upcomingPhotoDays = (items: Organisation[]) => {
  const today = melbourneToday();
  return byPhotoDay(items).flatMap((o) => (o.photo_day && o.photo_day.date >= today ? [{ org: o, day: o.photo_day }] : []));
};
/** How many are new; "+" when older enquiries were not read. */
export const newCount = (page: { items: EnquirySummary[]; next_cursor: string | null }) =>
  `${page.items.filter((e) => e.studio_status === "new").length}${page.next_cursor ? "+" : ""}`;

export function OrganisationsState({ list, children }: { list: ReturnType<typeof useOrganisations>; children: (items: Organisation[]) => React.ReactNode }) {
  if (list.isPending) return <ActivityIndicator accessibilityLabel="Loading organisations" />;
  if (list.isError) return <LoadFailed text={kidsErrorMessage(list.error, "This could not be loaded. Please try again.")} busy={list.isFetching} onRetry={() => { list.refetch(); }} />;
  if (!list.data.items.length) return <Body muted size={13}>No schools or clubs yet. Add one under Organisations.</Body>;
  return <>{children(list.data.items)}</>;
}

export function EnquiriesState({ list, children }: { list: ReturnType<typeof useKidsEnquiries>; children: (items: EnquirySummary[]) => React.ReactNode }) {
  if (list.isPending) return <ActivityIndicator accessibilityLabel="Loading Kids inquiries" />;
  if (list.isError) return <LoadFailed text={enquiriesLoadMessage(list.error)} busy={list.isFetching} onRetry={() => { list.refetch(); }} />;
  if (!list.data.items.length) return <Body muted size={13}>No Kids inquiries yet.</Body>;
  return <>{children(list.data.items)}</>;
}

const useStyles = () => {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  return {
    title: { fontFamily: "Inter_600SemiBold", fontSize: fs(13.5), color: theme.ink.primary },
    italic: { fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic" as const, fontSize: 13.5, color: theme.ink.tertiary },
    small: { fontFamily: "Inter_400Regular", fontSize: 11.5, color: theme.ink.tertiary },
  };
};

/** Opens one school or club under Organisations. */
type OpenOrganisation = (id: string) => void;

// ── Dashboard ─────────────────────────────────────────────────────────────
export function KidsDashboard({ onTab, onOpen }: { onTab: (tab: "bookings" | "inquiries" | "orgs") => void; onOpen: OpenOrganisation }) {
  const { theme, space } = useTokens();
  const { fs, width } = useResponsive();
  const styles = useStyles();
  const organisations = useOrganisations();
  const enquiries = useKidsEnquiries();
  const items = organisations.isSuccess ? organisations.data.items : null;
  const upcoming = items ? upcomingPhotoDays(items) : [];
  const twoPane = width >= 900;
  const kpis: { label: string; value: string; hint: string; accent?: boolean; tab: "bookings" | "inquiries" | "orgs" }[] = [
    { label: "Upcoming photo days", value: items ? String(upcoming.length) : "—", hint: "booked with a date", tab: "bookings" },
    { label: "New inquiries", value: enquiries.isSuccess ? newCount(enquiries.data) : "—", hint: "awaiting studio review", accent: true, tab: "inquiries" },
    { label: "Children registered", value: items ? String(items.reduce((n, o) => n + o.registered, 0)) : "—", hint: "across every school and club", tab: "orgs" },
    { label: "Organisations", value: items ? String(items.length) : "—", hint: items ? `${items.filter((o) => o.registration_open).length} open for registration` : "linked by code", tab: "orgs" },
  ];
  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {kpis.map((k) => (
          <Pressable key={k.label} onPress={() => onTab(k.tab)} accessibilityRole="button" accessibilityLabel={`${k.label}: ${k.value}, ${k.hint}`} style={{ flexGrow: 1, flexBasis: width >= 420 ? 150 : "100%" }}>
          <Card gold={k.accent} style={{ flexGrow: 1, padding: fs(18) }}>
            <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.5, fontSize: 9, color: k.accent ? theme.brand.gold : theme.ink.tertiary }}>{k.label}</Text>
            <Display size={38} style={{ marginTop: 10, color: k.accent ? theme.brand.gold : theme.ink.primary }}>{k.value}</Display>
            <Text style={[styles.italic, { marginTop: 4 }]}>{k.hint}</Text>
          </Card>
          </Pressable>
        ))}
      </View>
      {enquiries.isError ? <LoadFailed text={enquiriesLoadMessage(enquiries.error)} busy={enquiries.isFetching} onRetry={() => { enquiries.refetch(); }} /> : null}
      <OrganisationsState list={organisations}>
        {(all) => (
          <View style={{ flexDirection: twoPane ? "row" : "column", gap: space.s5, alignItems: "flex-start" }}>
            <View style={{ flex: twoPane ? 1.4 : undefined, alignSelf: "stretch", minWidth: 0, gap: 12 }}>
              <Eyebrow>Upcoming photo days</Eyebrow>
              {upcoming.length ? (
                <Card style={{ overflow: "hidden" }}>
                  {upcoming.map(({ org, day }, i) => <UpcomingRow key={org.id} org={org} day={day} first={i === 0} onOpen={onOpen} />)}
                </Card>
              ) : <Body muted size={13}>No photo days booked yet. Add one under Bookings.</Body>}
            </View>
            <View style={{ flex: twoPane ? 1 : undefined, alignSelf: "stretch", minWidth: 0, gap: 12 }}>
              <Eyebrow>Registration progress</Eyebrow>
              {all.map((o) => <Progress key={o.id} org={o} onOpen={onOpen} />)}
            </View>
          </View>
        )}
      </OrganisationsState>
    </>
  );
}

function UpcomingRow({ org, day, first, onOpen }: { org: Organisation; day: PhotoDay; first: boolean; onOpen: OpenOrganisation }) {
  const { theme } = useTokens();
  const styles = useStyles();
  const [date, month] = calendarLabel(day.date).split(" ");
  return (
    <Pressable onPress={() => onOpen(org.id)} accessibilityRole="button" accessibilityLabel={`Open ${org.name}, photo day ${calendarLabel(day.date)}`} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, minHeight: 56, borderTopWidth: first ? 0 : 1, borderTopColor: theme.border.subtle }}>
      <View style={{ width: 46, alignItems: "center", borderRightWidth: 1, borderRightColor: theme.border.subtle, paddingRight: 12 }}>
        <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 22, lineHeight: 24, color: theme.brand.gold }}>{date}</Text>
        <Text style={{ fontFamily: "Inter_500Medium", fontSize: 9, letterSpacing: 0.9, textTransform: "uppercase", color: theme.ink.tertiary }}>{month}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title}>{org.name}</Text>
        <Text style={[styles.italic, { marginTop: 2 }]}>{`${day.label} · ${registeredLabel(org)}`}</Text>
      </View>
      <Badge label={day.status} tone={day.status === "Confirmed" ? "success" : "muted"} />
    </Pressable>
  );
}

function Progress({ org, onOpen }: { org: Organisation; onOpen: OpenOrganisation }) {
  const { theme } = useTokens();
  const styles = useStyles();
  const expected = expectedChildren(org);
  return (
    <Pressable onPress={() => onOpen(org.id)} accessibilityRole="button" accessibilityLabel={`Open ${org.name}, ${registrationsLabel(org)}, ${registeredLabel(org)}`}>
    <Card style={{ padding: 16, gap: 8 }}>
      <TitleRow org={org} />
      <Text style={styles.small}>{`${registrationsLabel(org)} · ${registeredLabel(org)}`}</Text>
      {expected ? (
        <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.border.default, overflow: "hidden" }}>
          <View style={{ height: "100%", width: `${Math.min(100, Math.round((org.registered / expected) * 100))}%`, backgroundColor: theme.brand.gold }} />
        </View>
      ) : null}
      {org.groups.map((g) => (
        <View key={g.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
          <Text style={[styles.small, { flex: 1, minWidth: 0, color: theme.ink.secondary }]}>{`${g.name} · ${g.lead}`}</Text>
          <Text style={styles.small}>{groupCount(org, g)}</Text>
        </View>
      ))}
    </Card>
    </Pressable>
  );
}

/** A school's name with the mark that says it opens. */
function TitleRow({ org }: { org: Organisation }) {
  const { theme } = useTokens();
  const styles = useStyles();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Text style={[styles.title, { flex: 1, minWidth: 0 }]}>{org.name}</Text>
      <Icon name="chevronR" size={16} color={theme.ink.tertiary} />
    </View>
  );
}

// ── Bookings ──────────────────────────────────────────────────────────────
export function KidsBookings({ onOpen }: { onOpen: OpenOrganisation }) {
  const organisations = useOrganisations();
  return (
    <OrganisationsState list={organisations}>
      {(items) => (
        <View style={{ gap: 14 }}>
          <Body muted size={13}>One photo day for each school or club.</Body>
          {byPhotoDay(items).map((o) => (
            <View key={o.id} style={{ gap: 8 }}>
              <Pressable onPress={() => onOpen(o.id)} accessibilityRole="button" accessibilityLabel={`Open ${o.name}`} style={{ minHeight: 44, justifyContent: "center" }}><TitleRow org={o} /></Pressable>
              <PhotoDayCard org={o} />
            </View>
          ))}
        </View>
      )}
    </OrganisationsState>
  );
}

/** One organisation's photo day: read it, book it, change it or take it away. */
export function PhotoDayCard({ org }: { org: Organisation }) {
  const styles = useStyles();
  const [editing, setEditing] = React.useState(false);
  const day = org.photo_day;
  if (editing) return <PhotoDayForm org={org} onDone={() => setEditing(false)} />;
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      {day ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <View style={{ flexGrow: 1, flexBasis: 180, minWidth: 0 }}>
            <Text style={styles.title}>{day.label}</Text>
            <Text style={[styles.italic, { marginTop: 2 }]}>{`${calendarLabel(day.date)} · ${registeredLabel(org)}`}</Text>
          </View>
          <Badge label={day.status} tone={day.status === "Confirmed" ? "success" : "muted"} />
        </View>
      ) : <Body muted size={13}>No photo day booked yet.</Body>}
      <View style={{ alignItems: "flex-start" }}>
        <Button label={day ? "Change photo day" : "Add photo day"} variant="ghost" accessibilityLabel={`${day ? "Change" : "Add"} photo day for ${org.name}`} onPress={() => setEditing(true)} />
      </View>
    </Card>
  );
}

function PhotoDayForm({ org, onDone }: { org: Organisation; onDone: () => void }) {
  const { api } = useSession();
  // The version these fields came from. `org` refreshes while the form is open, so saving with its
  // revision could silently replace a change someone else made.
  const [base, setBase] = React.useState(org);
  const day = base.photo_day;
  const [v, setV] = React.useState({
    label: day?.label ?? "Photo day", date: day ? typedDate(day.date) : "", status: day?.status ?? PHOTO_DAY_STATUSES[0],
    expected: day?.expected_children ? String(day.expected_children) : "",
  });
  const [problem, setProblem] = React.useState("");
  const save = useStudioMutation(({ over, next }: { over: Organisation; next: PhotoDay | null }) => savePhotoDay(api, over, next), changed, { refreshOnError: changed });
  // Refused because the organisation changed, and its latest version has arrived to compare with.
  const conflict = save.error instanceof ApiError && save.error.kind === "conflict" && org.revision !== base.revision;
  const removing = save.variables?.next === null;
  const saved = org.photo_day;
  const remove = (over: Organisation) => {
    setProblem("");
    setBase(over);
    save.mutate({ over, next: null }, { onSuccess: onDone });
  };
  const submit = (over: Organisation) => {
    const date = parseTypedDate(v.date);
    const expected = v.expected.trim() ? Number(v.expected) : null;
    const wrong = !v.label.trim() ? "Add a name for the photo day."
      : !date ? "Enter the date as day/month/year, for example 14/6/2027."
      : expected !== null && !(Number.isInteger(expected) && expected >= 1 && expected <= 10000) ? "Enter the number of children as a whole number." : "";
    setProblem(wrong);
    if (wrong || !date) return;
    setBase(over);
    save.mutate({ over, next: { label: v.label.trim(), date, status: v.status, stage: over.photo_day?.stage ?? "booked", expected_children: expected } }, { onSuccess: onDone });
  };
  return (
    <Card gold style={{ padding: 18, gap: 14 }}>
      <Field label="Photo day name" value={v.label} onChange={(label) => setV((s) => ({ ...s, label }))} />
      <Field label="Date" value={v.date} placeholder="Day/month/year" numeric onChange={(date) => setV((s) => ({ ...s, date }))} />
      <Choice label="Status" options={PHOTO_DAY_STATUSES} value={v.status} onChange={(status) => setV((s) => ({ ...s, status }))} />
      <Field label="Children expected (optional)" value={v.expected} numeric onChange={(expected) => setV((s) => ({ ...s, expected }))} />
      {problem ? <Alert text={problem} /> : save.isError && !conflict ? <Alert text={kidsErrorMessage(save.error, SAVE_FAILED)} /> : null}
      {conflict ? (
        <>
          <Alert text={`${org.name} was changed while you were editing. ${saved ? `The saved photo day is now ${saved.label}, ${calendarLabel(saved.date)}, ${saved.status}${saved.expected_children ? `, ${saved.expected_children} children expected` : ""}.` : "It has no photo day saved now."}`} />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button label="Keep what is saved" onPress={onDone} />
            {!removing ? <Button label="Save mine instead" variant="ghost" onPress={() => submit(org)} />
              : saved ? <Button label="Remove it anyway" variant="ghost" onPress={() => remove(org)} /> : null}
          </View>
        </>
      ) : <FormButtons label="Save photo day" busy={save.isPending} onSave={() => submit(base)} onCancel={onDone} />}
      {day && !conflict ? (
        <View style={{ alignItems: "flex-start" }}>
          <Button label="Remove photo day" variant="ghost" disabled={save.isPending} onPress={() => remove(base)} />
        </View>
      ) : null}
    </Card>
  );
}

// ── Shoot tracker ─────────────────────────────────────────────────────────
export function KidsTracker({ onOpen }: { onOpen: OpenOrganisation }) {
  const organisations = useOrganisations();
  return (
    <OrganisationsState list={organisations}>
      {(items) => (
        <View style={{ gap: 12 }}>
          <Body muted size={13}>Tap a school to open it, or a stage to move its photo day along.</Body>
          {byPhotoDay(items).map((o) => <TrackerCard key={o.id} org={o} onOpen={onOpen} />)}
        </View>
      )}
    </OrganisationsState>
  );
}

function TrackerCard({ org, onOpen }: { org: Organisation; onOpen: OpenOrganisation }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const styles = useStyles();
  const { api } = useSession();
  const move = useStudioMutation((next: PhotoDay) => savePhotoDay(api, org, next), changed, { refreshOnError: changed });
  const day = org.photo_day;
  const at = PHOTO_DAY_STAGES.findIndex(([k]) => k === day?.stage);
  return (
    <Card style={{ padding: fs(18), gap: 12 }}>
      <Pressable onPress={() => onOpen(org.id)} accessibilityRole="button" accessibilityLabel={`Open ${org.name}`} style={{ minHeight: 44, gap: 4 }}>
        <TitleRow org={org} />
        <Text style={styles.italic}>{day ? `${day.label} · ${calendarLabel(day.date)} · ${day.status}` : "No photo day booked yet. Open the school to add one."}</Text>
        <Text style={styles.small}>{`${registrationsLabel(org)} · ${registeredLabel(org)}`}</Text>
      </Pressable>
      {day ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {PHOTO_DAY_STAGES.map(([stage, label], i) => {
            const on = i === at, done = i < at;
            return (
              <Pressable key={stage} onPress={() => { if (!on) move.mutate({ ...day, stage }); }} disabled={move.isPending}
                accessibilityRole="button" accessibilityState={{ selected: on, disabled: move.isPending }} aria-selected={on} accessibilityLabel={`${org.name}: set stage ${label}`}
                style={{ flexGrow: 1, flexBasis: 120, minHeight: 44, gap: 6, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderRadius: 3, borderColor: on ? theme.border.gold : theme.border.subtle, backgroundColor: on ? theme.brand.goldMuted : theme.surface.raised }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: done || on ? theme.brand.gold : theme.border.default }} />
                <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 0.9, fontSize: 9.5, lineHeight: 13, color: on ? theme.brand.gold : done ? theme.ink.secondary : theme.ink.tertiary }}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {move.isError ? <Alert text={kidsErrorMessage(move.error, SAVE_FAILED)} /> : null}
    </Card>
  );
}

// ── Inquiries ─────────────────────────────────────────────────────────────
export function KidsInquiries() {
  const styles = useStyles();
  const router = useRouter();
  const enquiries = useKidsEnquiries();
  return (
    <EnquiriesState list={enquiries}>
      {(items) => (
        <View style={{ gap: 8 }}>
          <Body muted size={13}>From the Illuminate Kids enquiry forms, newest first. Tap one to read it and reply.</Body>
          {items.map((e) => (
            <Pressable key={e.id} onPress={() => router.push({ pathname: "/(admin)/inquiries", params: { inquiry: e.id } })} accessibilityRole="button" accessibilityLabel={`${e.name}, ${statusLabel(e.studio_status)}`}>
              <Card style={{ padding: 16, flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.title}>{e.name}</Text>
                  <Text style={[styles.italic, { marginTop: 2 }]}>{enquiryMeta(e)}</Text>
                </View>
                <Badge label={statusLabel(e.studio_status)} tone={e.studio_status === "new" ? "gold" : "muted"} />
              </Card>
            </Pressable>
          ))}
          {enquiries.data?.next_cursor ? <Body muted size={12.5}>Older ones are in the main Inquiries inbox.</Body> : null}
        </View>
      )}
    </EnquiriesState>
  );
}
export const enquiryMeta = (e: EnquirySummary) => `Prefers ${calendarLabel(e.preferred_date)} · received ${calendarLabel(melbourneDate(e.created_at))}`;
