/**
 * Admin bookings — master / detail, from the backend (`GET /api/studio/bookings`, latest update
 * first, 25 to a page by cursor, filtered by stage). A cursor belongs to the filter it came from, so
 * changing the filter starts again from page 1. `?id=<booking id>` opens that booking (the enquiry
 * detail's "Open booking" links here).
 *
 * This is a DISTINCT tablet layout, not a stretched phone: on wide screens the list and the detail
 * sit in two panes; on compact screens tapping a row opens the detail in a bottom-sheet Modal. The
 * switch is driven by measured width and flips live on rotation / resize.
 *
 * Trimmed in step 2 (Task 7): each row's value and venue line (bookings hold no price; the planned
 * location is in the detail), and the seeded "confirmed / pending" status for the backend's stages.
 */
import React from "react";
import { View, Text, ScrollView, Pressable, Modal } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { useShownRow } from "~/hooks/useShownRow";
import { Eyebrow, Display, Body, Card, Badge, Button } from "~/components/ui";
import { Icon } from "~/components/Icon";
import { BookingDetail, Alert, Loading, stageLabel, stageTone } from "~/components/BookingDetail";
import { KidsOverview } from "~/components/KidsOverview";
import { useSession } from "~/state/session";
import { keys } from "~/query/keys";
import type { BookingState } from "~/query/keys";
import { useStudioQuery } from "~/query/QueryProvider";
import { calendarLabel } from "~/data/dates";
import { listBookings, bookingsLoadMessage, BOOKING_STATE_LABELS, type BookingSummary } from "~/api/studio/bookings";

const PAGE = 25;
const STATES = Object.keys(BOOKING_STATE_LABELS) as BookingState[];
const FILTERS: [BookingState | undefined, string][] = [[undefined, "All"], ...STATES.map((s): [BookingState, string] => [s, BOOKING_STATE_LABELS[s]])];

/** What the list shows. The filter and cursor change together, in one update. */
interface ListView { state?: BookingState; cursor?: string }

export default function Bookings() {
  const { theme, space } = useTokens();
  const { gutter, isWide } = useResponsive();
  const insets = useSafeAreaInsets();
  const { api } = useSession();
  const params = useLocalSearchParams<{ id?: string }>();
  const linked = Array.isArray(params.id) ? params.id[0] : params.id;
  const [chosen, setChosen] = React.useState<string | null>(linked ?? null);
  // A booking opened from an enquiry ("Open booking") opens straight away.
  React.useEffect(() => { if (linked) setChosen(linked); }, [linked]);

  const [view, setView] = React.useState<ListView>({});
  const { state, cursor } = view;
  const listParams = { state, order: "updated" as const, cursor, limit: PAGE };
  const list = useStudioQuery(keys.bookingList(listParams), () => listBookings(api, listParams));
  const rows: BookingSummary[] = list.data?.items ?? [];
  const nextCursor = list.data?.next_cursor ?? null;
  const firstPage = cursor === undefined;
  const setFilter = (s: BookingState | undefined) => setView({ state: s, cursor: undefined });
  const goFirst = () => setView((v) => ({ ...v, cursor: undefined }));

  // With nothing chosen, the wide pane shows the first row and keeps it until the filter changes.
  const shown = useShownRow(state ?? "all", rows[0]?.id ?? null, isWide);
  const activeId = chosen ?? shown;

  // Unsaved detail edits are never dropped silently: closing the sheet or opening another booking
  // waits until they are saved or discarded. While edits are open the shown booking counts as chosen,
  // so a filter change cannot swap it out from under them.
  const [dirty, setDirty] = React.useState(false);
  const [leaveRefused, setLeaveRefused] = React.useState(false);
  React.useEffect(() => { if (!dirty) setLeaveRefused(false); else if (!chosen && activeId) setChosen(activeId); }, [dirty]);
  const open = (id: string | null) => {
    if (dirty && id !== activeId) { setLeaveRefused(true); return; }
    setChosen(id);
  };
  const leaveNotice = leaveRefused ? <Body size={12.5} style={{ color: theme.status.warning }}>Save, discard or reconcile your changes first.</Body> : null;

  const List = (
    <View style={{ flex: isWide ? 1 : undefined, minWidth: 0, gap: 12 }}>
      <Eyebrow>All bookings</Eyebrow>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ borderBottomWidth: 1, borderBottomColor: theme.border.subtle, flexGrow: 0 }} contentContainerStyle={{ gap: 4 }}>
        {FILTERS.map(([value, label]) => <FilterTab key={label} label={label} on={state === value} onPress={() => setFilter(value)} />)}
      </ScrollView>
      <View style={{ gap: 10 }}>
        {list.isPending ? <Loading label={firstPage ? "Loading bookings" : "Loading the next page"} /> : null}
        {list.isError ? (
          <View style={{ gap: 10 }}>
            <Alert text={bookingsLoadMessage(list.error, { cursorList: true })} />
            <Button label={firstPage ? "Try again" : "First page"} variant="ghost" busy={list.isFetching} onPress={() => { if (firstPage) list.refetch(); else goFirst(); }} />
          </View>
        ) : null}
        {rows.map((b) => <BookingRow key={b.id} b={b} on={isWide && activeId === b.id} onPress={() => open(b.id)} />)}
        {list.isSuccess && !rows.length ? (
          <Card style={{ padding: 36, alignItems: "center", gap: 6 }}>
            <Display size={19}>{firstPage && !state ? "No bookings yet." : "No bookings match this filter."}</Display>
            {firstPage && !state ? <Body muted size={12.5} style={{ textAlign: "center" }}>Create a planning booking from an enquiry.</Body> : null}
          </Card>
        ) : null}
        {list.isSuccess && (!firstPage || nextCursor) ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
            {!firstPage ? <Button label="First page" variant="ghost" onPress={goFirst} /> : null}
            {nextCursor ? <Button label="Next page" variant="ghost" onPress={() => setView((v) => ({ ...v, cursor: nextCursor }))} /> : null}
          </View>
        ) : null}
      </View>
      <View style={{ marginTop: 12 }}><KidsOverview kind="bookings" /></View>
    </View>
  );

  if (isWide) {
    return (
      <ScrollView contentContainerStyle={{ padding: gutter }}>
        <View style={{ flexDirection: "row", gap: space.s5, alignItems: "flex-start" }}>
          {List}
          {activeId ? (
            <View style={{ flex: 1.1, minWidth: 0, gap: 8 }}>
              {leaveNotice ? <View accessibilityRole="alert">{leaveNotice}</View> : null}
              <BookingDetail key={activeId} id={activeId} onDirtyChange={setDirty} />
            </View>
          ) : null}
        </View>
      </ScrollView>
    );
  }

  const close = () => open(null);
  return (
    <>
      <ScrollView contentContainerStyle={{ padding: gutter }}>{List}</ScrollView>
      <Modal visible={!!activeId} transparent animationType="slide" onRequestClose={close}>
        <Pressable onPress={close} accessibilityLabel="Close booking" style={{ flex: 1, backgroundColor: theme.scrim, justifyContent: "flex-end" }}>
          <Pressable onPress={() => {}} style={{ maxHeight: "92%", backgroundColor: theme.surface.raised, borderTopLeftRadius: 12, borderTopRightRadius: 12, paddingBottom: insets.bottom }}>
            <View style={{ alignItems: "center", paddingTop: 10 }}>
              <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: theme.border.default }} />
            </View>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 8, paddingHorizontal: 8, paddingLeft: gutter }}>
              {leaveNotice ? <View accessibilityRole="alert" style={{ flex: 1, minWidth: 0 }}>{leaveNotice}</View> : null}
              <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                <Icon name="close" size={18} color={theme.ink.secondary} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ padding: gutter, paddingTop: 0 }}>
              {activeId ? <BookingDetail key={activeId} id={activeId} onDirtyChange={setDirty} /> : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function BookingRow({ b, on, onPress }: { b: BookingSummary; on: boolean; onPress: () => void }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  const stage = stageLabel(b.state);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Booking ${b.reference}, ${b.client_name}, ${stage}`}
      style={({ pressed }) => ({ minHeight: 44, opacity: pressed ? 0.85 : 1 })}>
      <Card gold={on} style={{ padding: 16, flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontFamily: "Inter_600SemiBold", fontSize: fs(13.5), color: theme.ink.primary }}>{b.client_name}</Text>
          <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11.5, color: theme.ink.tertiary, marginTop: 3 }}>{`${b.event_type} · ${calendarLabel(b.scheduled_date)}`}</Text>
          <Text numberOfLines={1} style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 10.5, color: theme.ink.tertiary, marginTop: 3 }}>{b.reference}</Text>
        </View>
        <View style={{ alignItems: "flex-end", flexShrink: 0, maxWidth: "45%" }}>
          <Badge label={stage} tone={stageTone(b.state)} />
        </View>
      </Card>
    </Pressable>
  );
}

function FilterTab({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const { theme } = useTokens();
  const { fs } = useResponsive();
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} aria-selected={on}
      style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 12, justifyContent: "center", alignItems: "center", borderBottomWidth: 2, borderBottomColor: on ? theme.brand.gold : "transparent" }}>
      <Text style={{ fontFamily: on ? "Inter_600SemiBold" : "Inter_500Medium", textTransform: "uppercase", letterSpacing: 1.2, fontSize: fs(10.5), color: on ? theme.brand.gold : theme.ink.tertiary }}>{label}</Text>
    </Pressable>
  );
}
