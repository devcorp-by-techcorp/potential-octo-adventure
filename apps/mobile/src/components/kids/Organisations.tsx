/**
 * Staff: the schools, centres and clubs that parents register with. Add one with its classes, open
 * registrations, share its linking code, and read who registered and exactly what they agreed to.
 */
import React from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { useSession } from "~/state/session";
import { Eyebrow, Display, Body, Card, Badge, Button } from "~/components/ui";
import { Alert } from "~/components/BookingDetail";
import { LoadFailed } from "~/components/LoadFailed";
import { Choice, Field, FormButtons, Label } from "~/components/kids/form";
import { PhotoDayCard, registeredLabel } from "~/components/kids/PhotoDays";
import { keys } from "~/query/keys";
import { useStudioMutation, useStudioQuery } from "~/query/QueryProvider";
import { newRequestId } from "~/api/publicEnquiry";
import { calendarLabel, melbourneDate } from "~/data/dates";
import { ENQUIRY_TYPES, GROUP_KINDS, STAFF_ROLES, TIERS, consentSummary, fullName, type GroupKind } from "~/data/kids";
import {
  createOrganisation, kidsErrorMessage, listOrganisations, listRegistrations, removeGroup, saveGroup, setRegistrationOpen,
  type OrgGroup, type Organisation, type StaffRegistration,
} from "~/api/kidsRegistration";

const LOAD_FAILED = "This could not be loaded. Please try again.";
const SAVE_FAILED = "This could not be saved. Please try again.";
const changed = () => ({ kind: "kidsOrganisation" }) as const;

/** On a phone it shows the list, then one school at a time; wider screens show both side by side. */
export function Organisations({ selected, onSelect }: { selected: string | null; onSelect: (id: string | null) => void }) {
  const { space } = useTokens();
  const { width } = useResponsive();
  const { api } = useSession();
  const list = useStudioQuery(keys.kidsOrganisations(), () => listOrganisations(api));
  const [adding, setAdding] = React.useState(false);
  const twoPane = width >= 900;

  if (list.isPending) return <ActivityIndicator accessibilityLabel="Loading organisations" />;
  if (list.isError) return <LoadFailed text={kidsErrorMessage(list.error, LOAD_FAILED)} busy={list.isFetching} onRetry={() => list.refetch()} />;
  const items = list.data.items;
  const org = items.find((o) => o.id === selected) ?? (twoPane ? items[0] : undefined);
  const alone = !twoPane && !!org;

  return (
    <View style={{ gap: space.s4 }}>
      {alone ? <View style={{ alignItems: "flex-start" }}><Button label="All schools and clubs" icon="arrowL" variant="ghost" onPress={() => onSelect(null)} /></View> : adding
        ? <NewOrganisation onCancel={() => setAdding(false)} onSaved={(o) => { setAdding(false); onSelect(o.id); }} />
        : <Button label="Add a school or club" onPress={() => setAdding(true)} />}
      {!items.length && !adding ? <Body muted>No schools, centres or clubs yet.</Body> : null}
      {items.length && !alone ? (
        <View style={{ flexDirection: twoPane ? "row" : "column", gap: space.s5, alignItems: "flex-start" }}>
          <View style={{ flex: twoPane ? 1 : undefined, alignSelf: "stretch", gap: 8, minWidth: 0 }}>
            {items.map((o) => <OrganisationRow key={o.id} org={o} on={o.id === org?.id} onPress={() => onSelect(o.id)} />)}
          </View>
          {org ? (
            <View style={{ flex: 1.4, alignSelf: "stretch", minWidth: 0 }}>
              <OrganisationDetail key={org.id} org={org} />
            </View>
          ) : null}
        </View>
      ) : null}
      {alone ? <OrganisationDetail key={org.id} org={org} /> : null}
    </View>
  );
}

function OrganisationRow({ org, on, onPress }: { org: Organisation; on: boolean; onPress: () => void }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={org.name}>
      <Card gold={on} style={{ padding: 16, gap: 6, backgroundColor: on ? theme.brand.goldMuted : theme.surface.raised }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
          <Text style={{ flex: 1, minWidth: 0, fontFamily: "Inter_600SemiBold", fontSize: fs(13.5), color: theme.ink.primary }}>{org.name}</Text>
          <Badge label={org.registration_open ? "Open" : "Closed"} tone={org.registration_open ? "success" : "muted"} />
        </View>
        <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontStyle: "italic", fontSize: 13, color: theme.ink.tertiary }}>{org.type}</Text>
        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: theme.brand.gold }}>
          {org.groups.length} {org.groups.length === 1 ? "group" : "groups"} · {org.registered} registered
        </Text>
      </Card>
    </Pressable>
  );
}

function OrganisationDetail({ org }: { org: Organisation }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const { api } = useSession();
  const [editing, setEditing] = React.useState<string | null>(null); // a group's id, or "new"
  const open = useStudioMutation((value: boolean) => setRegistrationOpen(api, org, value), changed, { refreshOnError: changed });
  const remove = useStudioMutation((id: string) => removeGroup(api, org.id, id), changed, { refreshOnError: changed });
  const failure = open.error ?? remove.error;
  const contact = [org.contact_name, org.contact_role].filter(Boolean).join(", ");

  return (
    <View style={{ gap: 12 }}>
      <Card style={{ padding: fs(20), gap: 10 }}>
        <Label>{org.type}</Label>
        <Display size={24}>{org.name}</Display>
        {contact ? <Body muted size={13}>{contact}</Body> : null}
        <Label>Linking code</Label>
        <Text selectable style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 22, letterSpacing: 2, color: theme.brand.gold }}>{org.code}</Text>
        <Body muted size={13}>
          {org.registration_open
            ? "Registrations are open. Parents with this code can register their children."
            : "Registrations are closed. The code does nothing until you open them."}
        </Body>
        <Button label={org.registration_open ? "Close registrations" : "Open registrations"} variant={org.registration_open ? "ghost" : "primary"}
          disabled={!org.registration_open && !org.groups.length} busy={open.isPending} onPress={() => { remove.reset(); open.mutate(!org.registration_open); }} />
        {!org.groups.length ? <Body muted size={13}>Add a class, group or team first.</Body> : null}
        {failure ? <Alert text={kidsErrorMessage(failure, SAVE_FAILED)} /> : null}
      </Card>

      <Eyebrow>Photo day</Eyebrow>
      <PhotoDayCard org={org} />

      <Eyebrow>Classes, groups and teams</Eyebrow>
      {org.groups.map((g) => editing === g.id ? (
        <GroupForm key={g.id} orgId={org.id} group={g} onDone={() => setEditing(null)} />
      ) : (
        <Card key={g.id} style={{ padding: 16, gap: 8 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 19, color: theme.ink.primary }}>{g.name}</Text>
            <Badge label={g.kind} />
          </View>
          <Body muted size={12}>{[g.lead, g.lead_role].filter(Boolean).join(" · ")}</Body>
          <Body size={12.5}>{`${org.registered_by_group[g.id] ?? 0} registered`}</Body>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button label="Edit" variant="ghost" accessibilityLabel={`Edit ${g.name}`} onPress={() => setEditing(g.id)} />
            <Button label="Remove" variant="ghost" accessibilityLabel={`Remove ${g.name}`} busy={remove.isPending && remove.variables === g.id}
              onPress={() => { open.reset(); remove.mutate(g.id); }} />
          </View>
        </Card>
      ))}
      {editing === "new"
        ? <GroupForm orgId={org.id} onDone={() => setEditing(null)} />
        : <Button label="Add a class, group or team" variant="ghost" onPress={() => setEditing("new")} />}

      <Eyebrow>Registrations</Eyebrow>
      <Body size={13}>{`${registeredLabel(org)} in total`}</Body>
      <Registrations org={org} />
    </View>
  );
}

function Registrations({ org }: { org: Organisation }) {
  // One entry per loaded page: the first has no cursor, each later one the previous next_cursor.
  const [pages, setPages] = React.useState<(string | undefined)[]>([undefined]);
  return (
    <View style={{ gap: 8 }}>
      {pages.map((after, i) => (
        <RegistrationsPage key={after ?? "first"} org={org} after={after} last={i === pages.length - 1} onMore={(next) => setPages((p) => [...p, next])} />
      ))}
    </View>
  );
}

function RegistrationsPage({ org, after, last, onMore }: { org: Organisation; after?: string; last: boolean; onMore: (next: string) => void }) {
  const { api } = useSession();
  const q = useStudioQuery(keys.kidsRegistrations(org.id, { after }), () => listRegistrations(api, org.id, after));
  if (q.isPending) return <ActivityIndicator accessibilityLabel="Loading registrations" />;
  if (q.isError) return <LoadFailed text={kidsErrorMessage(q.error, LOAD_FAILED)} busy={q.isFetching} onRetry={() => q.refetch()} />;
  const { items, next_cursor } = q.data;
  return (
    <>
      {after ? null : (
        <Body muted size={13}>
          {items.length ? "Each card is one family's form: the children and what was agreed for each, then the parent or guardian who filled it in." : "No one has registered yet."}
        </Body>
      )}
      {items.map((r) => <RegistrationCard key={r.id} registration={r} org={org} />)}
      {last && next_cursor ? <Button label="More registrations" variant="ghost" onPress={() => onMore(next_cursor)} /> : null}
    </>
  );
}

/** One family's form: each child with what was agreed for them, then who registered them. */
function RegistrationCard({ registration: r, org }: { registration: StaffRegistration; org: Organisation }) {
  const { theme } = useTokens();
  const second = r.second_guardian;
  return (
    <Card style={{ padding: 16, gap: 14 }}>
      <Label>{`Registered ${calendarLabel(melbourneDate(r.created_at))}`}</Label>
      {r.children.map((c) => {
        const group = org.groups.find((g) => g.id === c.group_id);
        const siblings = r.family.filter((f) => f.uid !== c.uid);
        return (
          <View key={c.uid} style={{ gap: 8, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: theme.border.subtle }}>
            <Label>Child</Label>
            <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 21, color: theme.ink.primary }}>{fullName(c)}</Text>
            <Detail label="Child's number" value={c.uid} mono />
            <Detail label="School or club" value={org.name} />
            <Detail label={group?.kind ?? "Class"} value={group?.name ?? ""} />
            <Detail label={group?.lead_role || "Teacher or leader"} value={group?.lead ?? ""} />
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

function NewOrganisation({ onCancel, onSaved }: { onCancel: () => void; onSaved: (org: Organisation) => void }) {
  const { api } = useSession();
  // One id per form, so a retry never adds a second organisation.
  const [id] = React.useState(newRequestId);
  const [v, setV] = React.useState({ name: "", type: ENQUIRY_TYPES[2], contact_name: "", contact_role: "" });
  const save = useStudioMutation(() => createOrganisation(api, id, v), changed);
  const [missing, setMissing] = React.useState(false);
  const submit = () => {
    setMissing(!v.name.trim());
    if (v.name.trim()) save.mutate(undefined, { onSuccess: onSaved });
  };
  return (
    <Card gold style={{ padding: 18, gap: 14 }}>
      <Eyebrow>New school or club</Eyebrow>
      <Field label="Name" value={v.name} onChange={(name) => setV((s) => ({ ...s, name }))} />
      <Choice label="Type" options={ENQUIRY_TYPES} value={v.type} onChange={(type) => setV((s) => ({ ...s, type }))} />
      <Field label="Contact name (optional)" value={v.contact_name} onChange={(contact_name) => setV((s) => ({ ...s, contact_name }))} />
      <Field label="Contact role (optional)" value={v.contact_role} onChange={(contact_role) => setV((s) => ({ ...s, contact_role }))} />
      {missing ? <Alert text="Add a name." /> : save.isError ? <Alert text={kidsErrorMessage(save.error, SAVE_FAILED)} /> : null}
      <FormButtons label="Save school or club" busy={save.isPending} onSave={submit} onCancel={onCancel} />
    </Card>
  );
}

function GroupForm({ orgId, group, onDone }: { orgId: string; group?: OrgGroup; onDone: () => void }) {
  const { api } = useSession();
  const [id] = React.useState(() => group?.id ?? newRequestId());
  const [v, setV] = React.useState({ name: group?.name ?? "", kind: group?.kind ?? ("Class" as GroupKind), lead: group?.lead ?? "", lead_role: group?.lead_role ?? STAFF_ROLES[0] });
  const save = useStudioMutation(() => saveGroup(api, orgId, id, v), changed);
  const [missing, setMissing] = React.useState(false);
  const submit = () => {
    const ready = !!v.name.trim() && !!v.lead.trim();
    setMissing(!ready);
    if (ready) save.mutate(undefined, { onSuccess: onDone });
  };
  return (
    <Card gold style={{ padding: 18, gap: 14 }}>
      <Field label="Class, group or team name" value={v.name} onChange={(name) => setV((s) => ({ ...s, name }))} />
      <Choice label="Kind" options={GROUP_KINDS} value={v.kind} onChange={(kind) => setV((s) => ({ ...s, kind }))} />
      <Field label="Teacher, coach or leader" value={v.lead} onChange={(lead) => setV((s) => ({ ...s, lead }))} />
      <Choice label="Their role" options={STAFF_ROLES} value={v.lead_role} onChange={(lead_role) => setV((s) => ({ ...s, lead_role }))} />
      {missing ? <Alert text="Add a name and a teacher, coach or leader." /> : save.isError ? <Alert text={kidsErrorMessage(save.error, SAVE_FAILED)} /> : null}
      <FormButtons label="Save group" busy={save.isPending} onSave={submit} onCancel={onDone} />
    </Card>
  );
}
