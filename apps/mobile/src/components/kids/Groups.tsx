/**
 * Staff: one organisation's classes, groups and teams. The organisation shows a tile for each and
 * the photo day's running order; a tile opens the group, with its photo time and who registered.
 */
import React from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { useSession } from "~/state/session";
import { Eyebrow, Display, Body, Card, Badge, Button } from "~/components/ui";
import { Icon } from "~/components/Icon";
import { Alert } from "~/components/BookingDetail";
import { LoadFailed } from "~/components/LoadFailed";
import { Choice, Field, FormButtons, Label } from "~/components/kids/form";
import { expectedChildren, groupCount } from "~/components/kids/PhotoDays";
import { keys } from "~/query/keys";
import { useStudioMutation, useStudioQuery } from "~/query/QueryProvider";
import { newRequestId } from "~/api/publicEnquiry";
import { calendarLabel, melbourneDate } from "~/data/dates";
import { GROUP_KINDS, STAFF_ROLES, TIERS, consentSummary, fullName, type GroupKind } from "~/data/kids";
import { endsSameDay, nextSlot, parseTypedTime, runningOrder, slotLabel, timeLabel, type PhotoSlot } from "~/data/photoSchedule";
import {
  kidsErrorMessage, listRegistrations, removeGroup, saveGroup, savePhotoSlot,
  type OrgGroup, type Organisation, type StaffRegistration,
} from "~/api/kidsRegistration";

const LOAD_FAILED = "This could not be loaded. Please try again.";
const SAVE_FAILED = "This could not be saved. Please try again.";
const changed = () => ({ kind: "kidsOrganisation" }) as const;
const PLURALS: Record<GroupKind, string> = { Class: "Classes", Team: "Teams", Group: "Groups" };
type OpenGroup = (id: string) => void;

/** How many classes, teams and groups there are, and how many children have registered. */
export function OrganisationTotals({ org }: { org: Organisation }) {
  const { theme } = useTokens();
  const expected = expectedChildren(org);
  const kinds = GROUP_KINDS.map((kind) => [PLURALS[kind], String(org.groups.filter((g) => g.kind === kind).length)]).filter(([, n]) => n !== "0");
  const figures = [...(kinds.length ? kinds : [["Classes", "0"]]), ["Registered", expected ? `${org.registered}/${expected}` : String(org.registered)]];
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 26, rowGap: 10, paddingVertical: 10, borderTopWidth: 1, borderBottomWidth: 1, borderColor: theme.border.subtle }}>
      {figures.map(([label, value]) => (
        <View key={label} style={{ gap: 4 }}>
          <Label>{label}</Label>
          <Display size={24}>{value}</Display>
        </View>
      ))}
    </View>
  );
}

/** One tile each: name, teacher, photo time, and registered out of expected. */
export function GroupTiles({ org, onOpen }: { org: Organisation; onOpen: OpenGroup }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const groups = [...org.groups].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return (
    <View style={{ gap: 8 }}>
      {groups.map((g) => (
        <Pressable key={g.id} onPress={() => onOpen(g.id)} accessibilityRole="button" accessibilityLabel={`Open ${g.name}, ${g.lead}, ${groupCount(org, g)}`}>
          <Card style={{ minHeight: 60, paddingVertical: 12, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: fs(19), color: theme.ink.primary }}>{g.name}</Text>
              <Body muted size={12.5}>{g.lead}</Body>
            </View>
            <View style={{ alignItems: "flex-end", gap: 3 }}>
              <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13.5, color: theme.brand.gold }}>{groupCount(org, g)}</Text>
              {org.photo_day && g.photo_slot ? <Body muted size={11.5}>{timeLabel(g.photo_slot.time)}</Body> : null}
            </View>
            <Icon name="chevronR" size={16} color={theme.ink.tertiary} />
          </Card>
        </Pressable>
      ))}
    </View>
  );
}

/** The photo day in time order, and the groups still without a time. */
export function Schedule({ org, onOpen }: { org: Organisation; onOpen: OpenGroup }) {
  const { theme } = useTokens();
  const order = runningOrder(org.groups);
  const waiting = org.groups.filter((g) => !g.photo_slot);
  return (
    <>
      <Eyebrow>Running order</Eyebrow>
      {!org.photo_day ? <Body muted size={13}>Book the photo day first, then give each class, group or team a time.</Body> : (
        <>
          {order.length ? (
            <Card style={{ overflow: "hidden" }}>
              {order.map(({ group: g, slot, clash }, i) => (
                <Pressable key={g.id} onPress={() => onOpen(g.id)} accessibilityRole="button" accessibilityLabel={`${slotLabel(slot)}, ${g.name}, ${g.lead}`}
                  style={{ minHeight: 56, paddingVertical: 10, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 12, borderTopWidth: i ? 1 : 0, borderTopColor: theme.border.subtle }}>
                  <View style={{ width: 70, gap: 2 }}>
                    <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13, color: theme.brand.gold }}>{timeLabel(slot.time)}</Text>
                    <Body muted size={11}>{`${slot.minutes} min`}</Body>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13.5, color: theme.ink.primary }}>{g.name}</Text>
                    <Body muted size={12}>{`${g.lead} · ${groupCount(org, g)}`}</Body>
                    {clash ? <Body size={12} style={{ color: theme.status.warning }}>{`Overlaps with ${clash}`}</Body> : null}
                  </View>
                  <Icon name="chevronR" size={16} color={theme.ink.tertiary} />
                </Pressable>
              ))}
            </Card>
          ) : null}
          {waiting.length ? <Body muted size={13}>{order.length ? `No time yet: ${waiting.map((g) => g.name).join(", ")}.` : "No times set yet. Open a class, group or team below to give it one."}</Body> : null}
        </>
      )}
    </>
  );
}

/** One class, group or team. */
export function GroupDetail({ org, group, onBack }: { org: Organisation; group: OrgGroup; onBack: () => void }) {
  const { fs } = useResponsive();
  const { api } = useSession();
  const [editing, setEditing] = React.useState(false);
  const remove = useStudioMutation(() => removeGroup(api, org.id, group.id), changed, { refreshOnError: changed });
  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignItems: "flex-start" }}><Button label={`Back to ${org.name}`} icon="arrowL" variant="ghost" onPress={onBack} /></View>
      {editing ? <GroupForm orgId={org.id} group={group} onDone={() => setEditing(false)} /> : (
        <Card style={{ padding: fs(20), gap: 10 }}>
          <Label>{group.kind}</Label>
          <Display size={24}>{group.name}</Display>
          <Body muted size={13}>{[group.lead, group.lead_role].filter(Boolean).join(" · ")}</Body>
          <Label>Registered</Label>
          <Display size={24}>{group.expected ? groupCount(org, group) : String(org.registered_by_group[group.id] ?? 0)}</Display>
          {!group.expected ? <Body muted size={13}>Edit this to add how many children are expected.</Body> : null}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button label="Edit" variant="ghost" accessibilityLabel={`Edit ${group.name}`} onPress={() => { remove.reset(); setEditing(true); }} />
            <Button label="Remove" variant="ghost" accessibilityLabel={`Remove ${group.name}`} busy={remove.isPending} onPress={() => remove.mutate(undefined, { onSuccess: onBack })} />
          </View>
          {remove.isError ? <Alert text={kidsErrorMessage(remove.error, SAVE_FAILED)} /> : null}
        </Card>
      )}
      <Eyebrow>Photo time</Eyebrow>
      <PhotoTime org={org} group={group} />
      <Eyebrow>Who has registered</Eyebrow>
      <Registrations org={org} group={group} />
    </View>
  );
}

function PhotoTime({ org, group }: { org: Organisation; group: OrgGroup }) {
  const [editing, setEditing] = React.useState(false);
  const slot = group.photo_slot;
  const clash = runningOrder(org.groups).find((r) => r.group.id === group.id)?.clash;
  const { theme } = useTokens();
  if (!org.photo_day) return <Body muted size={13}>Book the photo day for this school or club first.</Body>;
  if (editing) return <PhotoTimeForm org={org} group={group} onDone={() => setEditing(false)} />;
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <Body size={13.5}>{slot ? slotLabel(slot) : "No time set yet."}</Body>
      <Body muted size={12.5}>{`${org.photo_day.label} · ${calendarLabel(org.photo_day.date)}`}</Body>
      {clash ? <Body size={12.5} style={{ color: theme.status.warning }}>{`Overlaps with ${clash}`}</Body> : null}
      <View style={{ alignItems: "flex-start" }}>
        <Button label={slot ? "Change time" : "Set time"} variant="ghost" accessibilityLabel={`${slot ? "Change" : "Set"} photo time for ${group.name}`} onPress={() => setEditing(true)} />
      </View>
    </Card>
  );
}

function PhotoTimeForm({ org, group, onDone }: { org: Organisation; group: OrgGroup; onDone: () => void }) {
  const { api } = useSession();
  // The time when the form opened. `group` refreshes meanwhile, and a change shows below the fields.
  const [base] = React.useState(group.photo_slot);
  const [v, setV] = React.useState(() => {
    const from = group.photo_slot ?? nextSlot(org.groups);
    return { time: from ? timeLabel(from.time) : "", minutes: from ? String(from.minutes) : "" };
  });
  const [problem, setProblem] = React.useState("");
  const now = group.photo_slot;
  const save = useStudioMutation((slot: PhotoSlot | null) => savePhotoSlot(api, org.id, group.id, now, slot), changed, { refreshOnError: changed });
  const moved = now?.time !== base?.time || now?.minutes !== base?.minutes;
  const send = (slot: PhotoSlot | null) => save.mutate(slot, { onSuccess: onDone });
  const submit = () => {
    const time = parseTypedTime(v.time), minutes = Number(v.minutes);
    const wrong = !time ? "Enter the start time, for example 9:30 am."
      : !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 600) ? "Enter how many minutes it takes as a whole number."
      : !endsSameDay({ time, minutes }) ? "This would finish after midnight." : "";
    setProblem(wrong);
    if (!wrong && time) send({ time, minutes });
  };
  return (
    <Card gold style={{ padding: 18, gap: 14 }}>
      <Field label="Start time" value={v.time} placeholder="9:30 am" onChange={(time) => setV((s) => ({ ...s, time }))} />
      <Field label="Minutes needed" value={v.minutes} numeric onChange={(minutes) => setV((s) => ({ ...s, minutes }))} />
      {problem ? <Alert text={problem} /> : save.isError ? <Alert text={kidsErrorMessage(save.error, SAVE_FAILED)} /> : null}
      {moved ? <Body size={13}>{now ? `The saved time is now ${slotLabel(now)}.` : "It has no time saved now."}</Body> : null}
      <FormButtons label="Save time" busy={save.isPending} onSave={submit} onCancel={onDone} />
      {now ? <View style={{ alignItems: "flex-start" }}><Button label="Remove time" variant="ghost" disabled={save.isPending} onPress={() => { setProblem(""); send(null); }} /></View> : null}
    </Card>
  );
}

function Registrations({ org, group }: { org: Organisation; group: OrgGroup }) {
  // One entry per loaded page: the first has no cursor, each later one the previous next_cursor.
  const [pages, setPages] = React.useState<(string | undefined)[]>([undefined]);
  return (
    <View style={{ gap: 8 }}>
      {pages.map((after, i) => (
        <RegistrationsPage key={after ?? "first"} org={org} group={group} after={after} last={i === pages.length - 1} onMore={(next) => setPages((p) => [...p, next])} />
      ))}
    </View>
  );
}

function RegistrationsPage({ org, group, after, last, onMore }: { org: Organisation; group: OrgGroup; after?: string; last: boolean; onMore: (next: string) => void }) {
  const { api } = useSession();
  const q = useStudioQuery(keys.kidsRegistrations(org.id, group.id, { after }), () => listRegistrations(api, org.id, group.id, after));
  if (q.isPending) return <ActivityIndicator accessibilityLabel="Loading registrations" />;
  if (q.isError) return <LoadFailed text={kidsErrorMessage(q.error, LOAD_FAILED)} busy={q.isFetching} onRetry={() => q.refetch()} />;
  const { items, next_cursor } = q.data;
  return (
    <>
      {after ? null : (
        <Body muted size={13}>
          {items.length ? "Each card is one family's form: the child and what was agreed for them, then the parent or guardian who filled it in." : "No one has registered yet."}
        </Body>
      )}
      {items.map((r) => <RegistrationCard key={r.id} registration={r} org={org} group={group} />)}
      {last && next_cursor ? <Button label="More registrations" variant="ghost" onPress={() => onMore(next_cursor)} /> : null}
    </>
  );
}

/** One family's form: their children in this group with what was agreed for them, then who registered them. */
function RegistrationCard({ registration: r, org, group }: { registration: StaffRegistration; org: Organisation; group: OrgGroup }) {
  const { theme } = useTokens();
  const second = r.second_guardian;
  return (
    <Card style={{ padding: 16, gap: 14 }}>
      <Label>{`Registered ${calendarLabel(melbourneDate(r.created_at))}`}</Label>
      {r.children.filter((c) => c.group_id === group.id).map((c) => {
        const siblings = r.family.filter((f) => f.uid !== c.uid);
        return (
          <View key={c.uid} style={{ gap: 8, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: theme.border.subtle }}>
            <Label>Child</Label>
            <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 21, color: theme.ink.primary }}>{fullName(c)}</Text>
            <Detail label="Child's number" value={c.uid} mono />
            <Detail label="School or club" value={org.name} />
            <Detail label={group.kind} value={group.name} />
            <Detail label={group.lead_role || "Teacher or leader"} value={group.lead} />
            <Detail label="Year level or age" value={c.year} />
            {siblings.map((f, i) => <Detail key={f.uid} label={i ? "" : "Linked siblings"} value={`${fullName(f)} (${f.uid})`} />)}
            <View style={{ gap: 6, marginTop: 6 }}>
              <Label>{`Photo consent for ${c.first}`}</Label>
              {consentSummary(c.consent, r.siblings_linked).excluded ? <Body size={13} style={{ color: theme.status.warning }}>Excluded from all photos</Body> : null}
              {/* Sibling photos are only offered to linked siblings. */}
              {TIERS.filter((t) => t.k !== "sibling" || r.siblings_linked).map((t) => <ConsentLine key={t.k} label={t.label} agreed={c.consent[t.k]} />)}
            </View>
          </View>
        );
      })}
      <View style={{ gap: 8 }}>
        <Label>Registered by (parent or guardian)</Label>
        <Detail label="Name" value={r.guardian.name} />
        <Detail label="Email" value={r.guardian.email} />
        <Detail label="Phone" value={r.guardian.phone} />
        {second ? <Detail label="Second guardian" value={[second.name, second.email].filter(Boolean).join(", ")} /> : null}
      </View>
    </Card>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const { theme } = useTokens();
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      <Text style={{ width: 118, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19, color: theme.ink.tertiary }}>{label}</Text>
      <Text selectable style={{ flex: 1, minWidth: 0, fontFamily: mono ? "JetBrainsMono_400Regular" : "Inter_500Medium", fontSize: 13, lineHeight: 19, color: mono ? theme.brand.gold : theme.ink.primary }}>{value || "Not given"}</Text>
    </View>
  );
}

function ConsentLine({ label, agreed }: { label: string; agreed: boolean }) {
  const { theme } = useTokens();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <Text style={{ flex: 1, minWidth: 0, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19, color: agreed ? theme.ink.primary : theme.ink.tertiary }}>{label}</Text>
      <Badge label={agreed ? "Agreed" : "Not agreed"} tone={agreed ? "success" : "muted"} />
    </View>
  );
}

export function GroupForm({ orgId, group, onDone }: { orgId: string; group?: OrgGroup; onDone: () => void }) {
  const { api } = useSession();
  const [id] = React.useState(() => group?.id ?? newRequestId());
  const [v, setV] = React.useState({ name: group?.name ?? "", kind: group?.kind ?? ("Class" as GroupKind), lead: group?.lead ?? "", lead_role: group?.lead_role ?? STAFF_ROLES[0], expected: group?.expected ? String(group.expected) : "" });
  const save = useStudioMutation((expected: number | null) => saveGroup(api, orgId, id, { ...v, expected }), changed);
  const [problem, setProblem] = React.useState("");
  const submit = () => {
    const expected = v.expected.trim() ? Number(v.expected) : null;
    const wrong = !v.name.trim() || !v.lead.trim() ? "Add a name and a teacher, coach or leader."
      : expected !== null && !(Number.isInteger(expected) && expected >= 1 && expected <= 1000) ? "Enter the number expected as a whole number." : "";
    setProblem(wrong);
    if (!wrong) save.mutate(expected, { onSuccess: onDone });
  };
  return (
    <Card gold style={{ padding: 18, gap: 14 }}>
      <Field label="Class, group or team name" value={v.name} onChange={(name) => setV((s) => ({ ...s, name }))} />
      <Choice label="Kind" options={GROUP_KINDS} value={v.kind} onChange={(kind) => setV((s) => ({ ...s, kind }))} />
      <Field label="Teacher, coach or leader" value={v.lead} onChange={(lead) => setV((s) => ({ ...s, lead }))} />
      <Choice label="Their role" options={STAFF_ROLES} value={v.lead_role} onChange={(lead_role) => setV((s) => ({ ...s, lead_role }))} />
      <Field label="Number of children expected (optional)" value={v.expected} numeric onChange={(expected) => setV((s) => ({ ...s, expected }))} />
      {problem ? <Alert text={problem} /> : save.isError ? <Alert text={kidsErrorMessage(save.error, SAVE_FAILED)} /> : null}
      <FormButtons label="Save group" busy={save.isPending} onSave={submit} onCancel={onDone} />
    </Card>
  );
}
