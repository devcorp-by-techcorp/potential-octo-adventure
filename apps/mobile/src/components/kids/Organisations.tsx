/**
 * Staff: the schools, centres and clubs that parents register with. Add one with its classes, open
 * registrations, share its linking code, and open each class to see who registered (Groups.tsx).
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
import { GroupDetail, GroupForm, GroupTiles, OrganisationTotals, Schedule } from "~/components/kids/Groups";
import { PhotoDayCard } from "~/components/kids/PhotoDays";
import { keys } from "~/query/keys";
import { useStudioMutation, useStudioQuery } from "~/query/QueryProvider";
import { newRequestId } from "~/api/publicEnquiry";
import { ENQUIRY_TYPES } from "~/data/kids";
import {
  createOrganisation, kidsErrorMessage, listOrganisations, setRegistrationOpen, type Organisation,
} from "~/api/kidsRegistration";

const LOAD_FAILED = "This could not be loaded. Please try again.";
const SAVE_FAILED = "This could not be saved. Please try again.";
const changed = () => ({ kind: "kidsOrganisation" }) as const;

/** On a phone it shows the list, then one school, then one of its groups; wider screens keep the list beside them. */
export function Organisations({ selected, group, onSelect }: { selected: string | null; group: string | null; onSelect: (id: string | null, group?: string) => void }) {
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
  const openGroup = org?.groups.find((g) => g.id === group);
  const detail = !org ? null : openGroup
    ? <GroupDetail key={openGroup.id} org={org} group={openGroup} onBack={() => onSelect(org.id)} />
    : <OrganisationDetail key={org.id} org={org} onGroup={(id) => onSelect(org.id, id)} />;

  return (
    <View style={{ gap: space.s4 }}>
      {alone ? openGroup ? null : <View style={{ alignItems: "flex-start" }}><Button label="All schools and clubs" icon="arrowL" variant="ghost" onPress={() => onSelect(null)} /></View> : adding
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
              {detail}
            </View>
          ) : null}
        </View>
      ) : null}
      {alone ? detail : null}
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

function OrganisationDetail({ org, onGroup }: { org: Organisation; onGroup: (id: string) => void }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const { api } = useSession();
  const [adding, setAdding] = React.useState(false);
  const open = useStudioMutation((value: boolean) => setRegistrationOpen(api, org, value), changed, { refreshOnError: changed });
  const contact = [org.contact_name, org.contact_role].filter(Boolean).join(", ");

  return (
    <View style={{ gap: 12 }}>
      <Card style={{ padding: fs(20), gap: 10 }}>
        <Label>{org.type}</Label>
        <Display size={24}>{org.name}</Display>
        {contact ? <Body muted size={13}>{contact}</Body> : null}
        <OrganisationTotals org={org} />
        <Label>Linking code</Label>
        <Text selectable style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 22, letterSpacing: 2, color: theme.brand.gold }}>{org.code}</Text>
        <Body muted size={13}>
          {org.registration_open
            ? "Registrations are open. Parents with this code can register their children."
            : "Registrations are closed. The code does nothing until you open them."}
        </Body>
        <Button label={org.registration_open ? "Close registrations" : "Open registrations"} variant={org.registration_open ? "ghost" : "primary"}
          disabled={!org.registration_open && !org.groups.length} busy={open.isPending} onPress={() => open.mutate(!org.registration_open)} />
        {!org.groups.length ? <Body muted size={13}>Add a class, group or team first.</Body> : null}
        {open.isError ? <Alert text={kidsErrorMessage(open.error, SAVE_FAILED)} /> : null}
      </Card>

      <Eyebrow>Photo day</Eyebrow>
      <PhotoDayCard org={org} />

      {org.groups.length ? <Schedule org={org} onOpen={onGroup} /> : null}

      <Eyebrow>Classes, groups and teams</Eyebrow>
      {org.groups.length ? <GroupTiles org={org} onOpen={onGroup} /> : null}
      {adding
        ? <GroupForm orgId={org.id} onDone={() => setAdding(false)} />
        : <Button label="Add a class, group or team" variant="ghost" onPress={() => setAdding(true)} />}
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
