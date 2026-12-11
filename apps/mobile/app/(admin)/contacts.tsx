/**
 * Contacts — the studio's clients, from the backend (`GET /api/studio/contacts`): the client
 * identities invited to the portal through an enquiry, paged with "More clients". A client opens
 * to the enquiries they were granted (paged the same way), where staff can revoke one grant
 * through the real endpoint.
 *
 * Trimmed in step 2 (plan Task 9): the Contacts (all) and Partners tabs, add contact, tags, phone,
 * the portal "assigned" toggle, the stage filter, the searches and the card's booking line.
 * Partners are added in Finance → Suppliers' own form, as in _ds, until step 4.
 */
import React from "react";
import { View, Text, ScrollView, Pressable, Modal, ActivityIndicator } from "react-native";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Eyebrow, Display, Body, Card, Badge, Button } from "~/components/ui";
import { Icon } from "~/components/Icon";
import { useSession } from "~/state/session";
import { keys } from "~/query/keys";
import { useStudioQuery, useStudioMutation } from "~/query/QueryProvider";
import { calendarLabel } from "~/data/dates";
import {
  listContacts, getContact, revokeGrant, revokeErrorMessage, contactsLoadMessage, relationshipActive,
  type ContactSummary, type ContactRelationship,
} from "~/api/studio/contacts";

const initials = (name: string) =>
  name.split(" ").filter((w) => /[a-z]/i.test(w[0] ?? "")).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const accessLabel = (enabled: boolean) => (enabled ? "Access enabled" : "Access disabled");

export default function Contacts() {
  const { space } = useTokens();
  const { gutter } = useResponsive();
  // One entry per loaded page: the first page has no cursor, each later one the previous next_cursor.
  const [pages, setPages] = React.useState<(string | undefined)[]>([undefined]);
  const [open, setOpen] = React.useState<string | null>(null);

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, gap: space.s5 }}>
      <View>
        <Eyebrow>Clients</Eyebrow>
        <Body muted size={13} style={{ marginTop: 8, maxWidth: 640 }}>
          Clients who accepted a portal invitation from an enquiry. Open one to see the enquiries they can reach.
        </Body>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {pages.map((after, i) => (
          <ClientPage key={after ?? "first"} after={after} first={i === 0} last={i === pages.length - 1}
            onMore={(next) => setPages((p) => [...p, next])} onOpen={setOpen} />
        ))}
      </View>
      {open ? <ClientDetail key={open} id={open} onClose={() => setOpen(null)} /> : null}
    </ScrollView>
  );
}

/** One page of clients, laid out as cards in the shared grid. */
function ClientPage({ after, first, last, onMore, onOpen }: {
  after?: string; first: boolean; last: boolean; onMore: (next: string) => void; onOpen: (id: string) => void;
}) {
  const { api } = useSession();
  const q = useStudioQuery(keys.contactList({ after }), () => listContacts(api, { after }));
  if (q.isPending) return <Loading label={first ? "Loading clients" : "Loading more clients"} />;
  if (q.isError) return <LoadError error={q.error} onRetry={() => q.refetch()} busy={q.isFetching} />;
  const { items, next_cursor } = q.data;
  return (
    <>
      {items.map((c) => <ClientCard key={c.id} client={c} onPress={() => onOpen(c.id)} />)}
      {first && !items.length ? (
        <Card style={{ padding: 36, alignItems: "center", width: "100%", gap: 8 }}>
          <Display size={19}>No clients yet.</Display>
          <Body muted size={13} style={{ textAlign: "center" }}>A client appears here once they accept a portal invitation from an enquiry.</Body>
        </Card>
      ) : null}
      {last && next_cursor ? (
        <View style={{ width: "100%" }}>
          <Button label="More clients" variant="ghost" onPress={() => onMore(next_cursor)} />
        </View>
      ) : null}
    </>
  );
}

function ClientCard({ client, onPress }: { client: ContactSummary; onPress: () => void }) {
  const { theme } = useTokens();
  const { fs, width } = useResponsive();
  const cols = width >= 1040 ? 3 : width >= 680 ? 2 : 1;
  const label = accessLabel(client.enabled);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${client.name}, ${label}`}
      style={({ pressed }) => ({ width: cols === 1 ? "100%" : undefined, flexGrow: 1, flexBasis: cols === 1 ? "100%" : 240, minHeight: 44, opacity: pressed ? 0.85 : 1 })}>
      <Card style={{ padding: 18 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10, marginBottom: 14 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: theme.border.default, backgroundColor: theme.surface.inset, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontFamily: "Cinzel_600SemiBold", fontSize: 13, color: theme.brand.gold }}>{initials(client.name) || "—"}</Text>
          </View>
          <Badge label={label} tone={client.enabled ? "success" : "muted"} />
        </View>
        <Text numberOfLines={1} style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13.5), color: theme.ink.primary }}>{client.name}</Text>
        <Text numberOfLines={1} style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 14, color: theme.ink.secondary, marginTop: 4 }}>{client.email}</Text>
      </Card>
    </Pressable>
  );
}

/** The client's identity and relationships, as a side sheet (wide) or a full sheet (compact). */
function ClientDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { theme, space } = useTokens();
  const { gutter, width } = useResponsive();
  const { api } = useSession();
  const head = useStudioQuery(keys.contactDetail(id, {}), () => getContact(api, id, {}));
  const [pages, setPages] = React.useState<(string | undefined)[]>([undefined]);
  const identity = head.data?.identity;

  return (
    <Modal visible transparent animationType={width >= 760 ? "fade" : "slide"} onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityLabel="Close client" style={{ flex: 1, backgroundColor: theme.scrim, flexDirection: "row", justifyContent: "flex-end" }}>
        <Pressable onPress={() => {}} accessibilityViewIsModal style={{ width: width >= 760 ? "66.666%" : "100%", height: "100%", backgroundColor: theme.surface.canvas, borderLeftWidth: 1, borderLeftColor: theme.border.gold }}>
          <ScrollView contentContainerStyle={{ padding: gutter, paddingTop: gutter + 24, gap: space.s4 }}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Eyebrow>Client</Eyebrow>
                {identity ? (
                  <>
                    <Display size={28} style={{ marginTop: 6 }}>{identity.name}</Display>
                    <Text selectable style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11.5, color: theme.ink.tertiary, marginTop: 6 }}>{identity.email}</Text>
                  </>
                ) : null}
              </View>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                <Icon name="close" size={20} color={theme.ink.tertiary} />
              </Pressable>
            </View>
            {head.isPending ? <Loading label="Loading client" /> : null}
            {head.isError ? <LoadError error={head.error} onRetry={() => head.refetch()} busy={head.isFetching} /> : null}
            {identity ? (
              <>
                <Card style={{ padding: 18, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                  <View style={{ flex: 1, minWidth: 180 }}>
                    <Label>Client portal</Label>
                    <Body size={13} style={{ marginTop: 4 }}>{identity.enabled ? "The portal account is enabled." : "The portal account is disabled."}</Body>
                  </View>
                  <Badge label={accessLabel(identity.enabled)} tone={identity.enabled ? "success" : "muted"} />
                </Card>
                <Eyebrow>Enquiries</Eyebrow>
                <View style={{ gap: 10 }}>
                  {pages.map((after, i) => (
                    <RelationshipPage key={after ?? "first"} clientId={id} clientName={identity.name} after={after}
                      first={i === 0} last={i === pages.length - 1} onMore={(next) => setPages((p) => [...p, next])} />
                  ))}
                </View>
              </>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function RelationshipPage({ clientId, clientName, after, first, last, onMore }: {
  clientId: string; clientName: string; after?: string; first: boolean; last: boolean; onMore: (next: string) => void;
}) {
  const { api } = useSession();
  // The first page shares its key, and so its request, with the identity header; the header shows
  // its loading and error states.
  const q = useStudioQuery(keys.contactDetail(clientId, { after }), () => getContact(api, clientId, { after }));
  if (q.isPending) return first ? null : <Loading label="Loading more enquiries" />;
  if (q.isError) return first ? null : <LoadError error={q.error} onRetry={() => q.refetch()} busy={q.isFetching} />;
  const { relationships, next_cursor } = q.data;
  return (
    <>
      {relationships.map((r) => <Relationship key={r.grant_id} rel={r} clientId={clientId} clientName={clientName} />)}
      {first && !relationships.length ? (
        <Card style={{ padding: 30, alignItems: "center" }}><Display size={19}>No enquiries shared with this client.</Display></Card>
      ) : null}
      {last && next_cursor ? <Button label="More relationships" variant="ghost" onPress={() => onMore(next_cursor)} /> : null}
    </>
  );
}

/** One grant: the enquiry it opens, whether access is active, and the revoke with its confirmation. */
function Relationship({ rel, clientId, clientName }: { rel: ContactRelationship; clientId: string; clientName: string }) {
  const { theme } = useTokens();
  const { api } = useSession();
  const [confirming, setConfirming] = React.useState(false);
  const [error, setError] = React.useState("");
  // The relationship as it was when the backend confirmed the revoke; a failed or dropped request
  // never sets it. Refreshed data replaces it, so the backend stays authoritative.
  const [revokedFrom, setRevokedFrom] = React.useState<ContactRelationship | null>(null);
  const revoke = useStudioMutation(
    (v: { enquiryId: string; grantId: string }) => revokeGrant(api, v.enquiryId, v.grantId),
    () => ({ kind: "grantRevoke", clientId })
  );
  const active = relationshipActive(rel, revokedFrom);
  const enquiry = rel.enquiry;

  const end = () => {
    if (!enquiry) return;
    setError("");
    revoke.mutate({ enquiryId: enquiry.id, grantId: rel.grant_id }, {
      onSuccess: () => { setRevokedFrom(rel); setConfirming(false); },
      onError: (e) => setError(revokeErrorMessage(e)),
    });
  };

  return (
    <View testID={`relationship-${rel.grant_id}`}>
      <Card style={{ padding: 18, gap: 12 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 180 }}>
            {enquiry ? (
              <>
                <Text selectable style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 11.5, color: theme.ink.tertiary }}>{enquiry.reference}</Text>
                <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 20, color: theme.ink.primary, marginTop: 4 }}>{enquiry.name}</Text>
                <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12.5, color: theme.brand.gold, marginTop: 4 }}>{`${enquiry.event_type} · ${calendarLabel(enquiry.preferred_date)}`}</Text>
              </>
            ) : <Body muted size={13}>This enquiry is no longer on file.</Body>}
          </View>
          <View accessibilityLiveRegion="polite">
            <Badge label={active ? "Access active" : "Access ended"} tone={active ? "success" : "muted"} />
          </View>
        </View>
        {active && enquiry && !confirming ? (
          <Button label="Revoke access" variant="ghost" onPress={() => { setConfirming(true); setError(""); }} />
        ) : null}
        {active && enquiry && confirming ? (
          <View style={{ gap: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.border.subtle }}>
            <Body size={13}>{`This ends ${clientName}'s access to ${enquiry.reference} and cancels any pending invitations for it.`}</Body>
            {error ? <Alert text={error} /> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <Button label="End access" onPress={end} busy={revoke.isPending} />
              <Button label="Cancel" variant="ghost" disabled={revoke.isPending} onPress={() => { setConfirming(false); setError(""); }} />
            </View>
          </View>
        ) : null}
      </Card>
    </View>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  const { theme } = useTokens();
  return <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.5, fontSize: 9, color: theme.ink.tertiary }}>{children}</Text>;
}

function Loading({ label }: { label: string }) {
  const { theme } = useTokens();
  return (
    <View accessibilityLabel={label} style={{ width: "100%", minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 }}>
      <ActivityIndicator size="small" color={theme.brand.gold} />
      <Body muted size={13}>{`${label}…`}</Body>
    </View>
  );
}

function LoadError({ error, onRetry, busy }: { error: unknown; onRetry: () => void; busy: boolean }) {
  return (
    <View style={{ width: "100%", gap: 10 }}>
      <Alert text={contactsLoadMessage(error)} />
      <Button label="Try again" variant="ghost" onPress={onRetry} busy={busy} />
    </View>
  );
}

function Alert({ text }: { text: string }) {
  const { theme, radius } = useTokens();
  return (
    <View accessibilityRole="alert" style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.xs, borderWidth: 1, borderColor: theme.status.warning, backgroundColor: theme.surface.inset }}>
      <Body size={12.5}>{text}</Body>
    </View>
  );
}
