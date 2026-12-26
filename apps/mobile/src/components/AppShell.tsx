/**
 * AppShell — the adaptive application frame shared by the client and admin
 * route groups. Composes a header, the routed <Slot/>, and an AdaptiveNav
 * that is a BOTTOM TAB BAR on compact widths and a SIDE RAIL on wide widths
 * (tablet / landscape). Layout is chosen from measured runtime geometry, so
 * rotation and split-view resize switch it instantly.
 *
 * Tablet is NOT a stretched phone: the rail is a distinct navigation layout,
 * and screens themselves reflow via useResponsive (see each screen).
 */
import React from "react";
import { View, Text, Pressable, ScrollView, Modal, Platform } from "react-native";
import { Slot, usePathname, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "~/theme/ThemeProvider";
import { useTokens } from "~/theme/useTokens";
import { useResponsive } from "~/hooks/useResponsive";
import { Icon, IconName } from "./Icon";
import { LogoMark } from "./Logo";
import { useLuma } from "./Luma";
import { useSession } from "~/state/session";
import { useStudio } from "~/state/studio";
import { initialsOf } from "~/data/studio";

/** Web only: the other portal's sign-in, reached without signing out of this one. */
function switchTarget(status: string): { role: "staff" | "client"; label: string } | null {
  if (Platform.OS !== "web") return null;
  if (status === "staff") return { role: "client", label: "Switch to client portal" };
  if (status === "client") return { role: "staff", label: "Switch to studio portal" };
  return null;
}

/** The signed-in client, or null in the studio portal. Client controls never fall back to seeded people. */
function useSignedInClient() {
  const { status, identity } = useSession();
  return status === "client" ? identity : null;
}

/** A person's initials, or the user icon when their name gives none. */
function Initials({ name }: { name: string }) {
  const { theme } = useTokens();
  const initials = initialsOf(name);
  if (!initials) return <Icon name="user" size={18} color={theme.brand.gold} />;
  return <Text style={{ fontFamily: "Cinzel_600SemiBold", fontSize: 11, color: theme.brand.gold }}>{initials}</Text>;
}

/** The page colour behind the cards in the approved design: a shade under the white header and rail. */
const PAGE_BG = { light: "#eef1f4", dark: "#0a0a0a" } as const;

export interface NavItem { name: string; label: string; icon: IconName; href: string; badge?: number; }

/** Unread marker on a nav icon — 8pt gold dot, ringed so it reads on any surface. */
function NavIcon({ item, on, size = 22 }: { item: NavItem; on: boolean; size?: number }) {
  const { theme } = useTokens();
  return (
    <View>
      <Icon name={item.icon} size={size} color={on ? theme.brand.gold : theme.ink.tertiary} />
      {item.badge ? (
        // The dot shows no number; its label carries the count for assistive technology.
        <View testID={`nav-badge-${item.name}`} accessibilityLabel={`${item.badge} new`} style={{ position: "absolute", top: -2, right: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: theme.brand.gold, borderWidth: 2, borderColor: theme.surface.raised }} />
      ) : null}
    </View>
  );
}

/**
 * maxTabs caps the bottom tab bar: any surfaces beyond it move into a More
 * sheet. The side rail always carries the full set, so this only ever adapts
 * BELOW the wide breakpoint.
 */
export function AppShell({ items, roleLabel, maxTabs }: { items: NavItem[]; roleLabel: string; maxTabs?: number }) {
  const { theme } = useTokens();
  const { name: scheme } = useTheme();
  const { isWide } = useResponsive();
  const client = useSignedInClient();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const router = useRouter();
  const luma = useLuma();
  // usePathname() omits route groups ("/bookings", never "/(admin)/bookings"),
  // so compare against each href with its group segments stripped.
  const matched = items.find((i) => {
    const bare = i.href.replace(/\/\([^)]+\)/g, "") || "/";
    return pathname === bare || pathname.startsWith(bare + "/");
  });
  const active = matched ?? items[0];
  // A screen reachable outside the nav set (e.g. profile) still names itself.
  const title = matched
    ? matched.label
    : (pathname.split("/").filter(Boolean).pop() ?? "").replace(/^./, (c) => c.toUpperCase());

  const header = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: insets.top + 10, paddingBottom: 10, minHeight: insets.top + 56, backgroundColor: theme.surface.raised, borderBottomWidth: 1, borderColor: theme.border.subtle }}>
      {!isWide ? <LogoMark size={32} variant="onDark" /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 2, fontSize: 9, fontWeight: "600", color: theme.brand.gold }}>{roleLabel}</Text>
        <Text numberOfLines={1} style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 22, color: theme.ink.primary }}>{title}</Text>
      </View>
      {client ? (
        <Pressable onPress={() => router.replace("/(client)/profile" as any)} accessibilityRole="button" accessibilityLabel="Your profile" style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: theme.border.gold, backgroundColor: theme.brand.goldMuted, alignItems: "center", justifyContent: "center" }}>
          <Initials name={client.name} />
        </Pressable>
      ) : null}
      <Pressable onPress={luma.open} accessibilityRole="button" accessibilityLabel="Ask Luma" style={{ width: 44, height: 44, borderWidth: 1, borderColor: theme.border.default, borderRadius: 4, alignItems: "center", justifyContent: "center" }}>
        <Icon name="sparkle" size={20} color={theme.brand.gold} />
      </Pressable>
    </View>
  );

  const content = (
    <View style={{ flex: 1, minWidth: 0 }}>
      {header}
      <View style={{ flex: 1, backgroundColor: PAGE_BG[scheme === "dark" ? "dark" : "light"] }}>
        <Slot />
      </View>
    </View>
  );

  if (isWide) {
    return (
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: theme.surface.canvas }}>
        <SideRail items={items} activeHref={active.href} onNav={(h) => router.replace(h as any)} insets={insets} />
        {content}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.surface.canvas }}>
      {content}
      <BottomBar items={items} activeHref={active.href} onNav={(h) => router.replace(h as any)} insetBottom={insets.bottom} maxTabs={maxTabs} />
    </View>
  );
}

function SideRail({ items, activeHref, onNav, insets }: { items: NavItem[]; activeHref: string; onNav: (h: string) => void; insets: { top: number; bottom: number } }) {
  const { theme } = useTokens();
  const { width } = useResponsive();
  const { signOut, status, identity } = useSession();
  const router = useRouter();
  // Navigate only after sign-out finishes, so no new sign-in can start while it is still running.
  // AppShell unmounts while signing out (SessionGate shows the splash); router.replace still works
  // because expo-router's useRouter() returns the global imperative router.
  const leave = async () => { await signOut(); router.replace("/marketing"); };
  const other = switchTarget(status);
  const showLabels = width >= 1000;
  const railW = showLabels ? 236 : 74;
  return (
    <View style={{ width: railW, backgroundColor: theme.surface.raised, borderRightWidth: 1, borderColor: theme.border.subtle, paddingTop: insets.top + 18, paddingBottom: insets.bottom + 12, paddingHorizontal: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8, minHeight: 44, marginBottom: 10 }}>
        <LogoMark size={34} variant="onDark" />
        {showLabels ? (
          <View>
            <Text style={{ fontFamily: "Cinzel_600SemiBold", fontSize: 12, lineHeight: 15, letterSpacing: 1.7, color: theme.ink.primary }}>ILLUMINATE</Text>
            <Text style={{ fontFamily: "Cinzel_600SemiBold", fontSize: 10, lineHeight: 13, letterSpacing: 2.8, color: theme.brand.gold }}>STUDIOS</Text>
          </View>
        ) : null}
      </View>
      <View style={{ height: 1, backgroundColor: theme.border.subtle, marginHorizontal: 8, marginBottom: 10 }} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 3 }} showsVerticalScrollIndicator={false}>
      {items.map((it) => {
        const on = activeHref === it.href;
        return (
          // Icons only below 1000, so each control carries its own name.
          <Pressable key={it.name} onPress={() => onNav(it.href)} accessibilityLabel={showLabels ? undefined : it.badge ? `${it.label}, ${it.badge} new` : it.label} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 46, paddingHorizontal: 10, borderLeftWidth: 2, borderLeftColor: on ? theme.brand.gold : "transparent", borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: on ? theme.brand.goldMuted : "transparent" }}>
            <NavIcon item={it} on={on} />
            {showLabels ? <Text style={{ fontFamily: on ? "Inter_600SemiBold" : "Inter_500Medium", fontSize: 12.5, color: on ? theme.brand.gold : theme.ink.tertiary }}>{it.label}</Text> : null}
          </Pressable>
        );
      })}
      </ScrollView>
      {status === "staff" && identity ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: showLabels ? "flex-start" : "center", gap: 10, marginTop: 8, paddingTop: 12, paddingBottom: 4, paddingHorizontal: showLabels ? 10 : 0, borderTopWidth: 1, borderColor: theme.border.subtle }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: theme.surface.inset, borderWidth: 1, borderColor: theme.border.default }}>
            <Initials name={identity.name} />
          </View>
          {showLabels ? (
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 15, color: theme.brand.gold }}>{identity.name}</Text>
              <Text style={{ fontFamily: "Inter_500Medium", textTransform: "uppercase", letterSpacing: 1.6, fontSize: 9, color: theme.ink.tertiary }}>Studio staff</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {other ? (
        <Pressable onPress={() => router.push(`/sign-in?role=${other.role}` as any)} accessibilityRole="button" accessibilityLabel={other.label} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, paddingHorizontal: 12, borderRadius: 4 }}>
          <Icon name="user" size={22} color={theme.ink.tertiary} />
          {showLabels ? <Text style={{ fontFamily: "Inter_500Medium", fontSize: 12.5, color: theme.ink.tertiary }}>{other.label}</Text> : null}
        </Pressable>
      ) : null}
      <Pressable onPress={leave} accessibilityRole="button" accessibilityLabel="Sign out" style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, paddingHorizontal: 12, borderRadius: 4 }}>
        <Icon name="logout" size={22} color={theme.ink.tertiary} />
        {showLabels ? <Text style={{ fontFamily: "Inter_500Medium", fontSize: 12.5, color: theme.ink.tertiary }}>Sign out</Text> : null}
      </Pressable>
    </View>
  );
}

function BottomBar({ items, activeHref, onNav, insetBottom, maxTabs }: { items: NavItem[]; activeHref: string; onNav: (h: string) => void; insetBottom: number; maxTabs?: number }) {
  // Staff see the studio identity from Site Content; a client sees only who they signed in as.
  const manager = useStudio().identity.manager;
  const client = useSignedInClient();
  const { theme } = useTokens();
  const { signOut, status } = useSession();
  const router = useRouter();
  const other = switchTarget(status);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const menuLabel = client ? "More, including your account" : "More studio surfaces";
  const split = maxTabs != null && items.length > maxTabs;
  const bar = split ? items.slice(0, maxTabs) : items;
  const rest = split ? items.slice(maxTabs) : [];
  const moreOn = rest.some((i) => i.href === activeHref);
  const go = (h: string) => { setMoreOpen(false); onNav(h); };
  const leave = async () => { setMoreOpen(false); await signOut(); router.replace("/marketing" as any); };
  const switchRole = () => { setMoreOpen(false); router.push(`/sign-in?role=${other!.role}` as any); };

  return (
    <View style={{ flexDirection: "row", backgroundColor: theme.surface.raised, borderTopWidth: 1, borderColor: theme.border.subtle, paddingBottom: insetBottom }}>
      {bar.map((it) => {
        const on = activeHref === it.href;
        return (
          <Pressable key={it.name} onPress={() => onNav(it.href)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ flex: 1, minWidth: 0, minHeight: 56, alignItems: "center", justifyContent: "center", gap: 3, paddingVertical: 6 }}>
            {on ? <View style={{ position: "absolute", top: 0, width: 26, height: 2, borderRadius: 2, backgroundColor: theme.brand.gold }} /> : null}
            <NavIcon item={it} on={on} />
            <Text numberOfLines={1} style={{ fontFamily: on ? "Inter_600SemiBold" : "Inter_500Medium", fontSize: 9.5, letterSpacing: 0.2, color: on ? theme.brand.gold : theme.ink.tertiary }}>{it.label}</Text>
          </Pressable>
        );
      })}

      {split ? (
        <Pressable onPress={() => setMoreOpen(true)} accessibilityRole="button" accessibilityLabel={menuLabel} style={{ flex: 1, minWidth: 0, minHeight: 56, alignItems: "center", justifyContent: "center", gap: 3, paddingVertical: 6 }}>
          {moreOn ? <View style={{ position: "absolute", top: 0, width: 26, height: 2, borderRadius: 2, backgroundColor: theme.brand.gold }} /> : null}
          <Icon name="more" size={22} color={moreOn ? theme.brand.gold : theme.ink.tertiary} />
          <Text style={{ fontFamily: moreOn ? "Inter_600SemiBold" : "Inter_500Medium", fontSize: 9.5, letterSpacing: 0.2, color: moreOn ? theme.brand.gold : theme.ink.tertiary }}>More</Text>
        </Pressable>
      ) : null}

      <Modal visible={moreOpen} transparent animationType="slide" onRequestClose={() => setMoreOpen(false)} accessibilityLabel={menuLabel}>
        {/* The scrim and the panel only catch taps; Close and Escape are the keyboard's way out. */}
        <Pressable tabIndex={-1} onPress={() => setMoreOpen(false)} style={{ flex: 1, backgroundColor: theme.scrim, justifyContent: "flex-end" }}>
          <Pressable tabIndex={-1} onPress={() => {}} style={{ backgroundColor: theme.surface.raised, borderTopLeftRadius: 12, borderTopRightRadius: 12, borderTopWidth: 1, borderColor: theme.border.gold, paddingBottom: insetBottom + 14 }}>
            <View style={{ alignItems: "center", paddingTop: 10, paddingBottom: 4 }}>
              <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: theme.border.default }} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 14 }}>
              <View style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.border.default, backgroundColor: theme.surface.inset, alignItems: "center", justifyContent: "center" }}>
                {client ? <Initials name={client.name} /> : <Text style={{ fontFamily: "Cinzel_600SemiBold", fontSize: 11, color: theme.brand.gold }}>{initialsOf(manager.name) || "IS"}</Text>}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontFamily: "CormorantGaramond_600SemiBold", fontSize: 19, color: theme.brand.gold }}>{client ? client.name || client.email : manager.name || "Illuminate Studios"}</Text>
                <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.8, fontSize: 9, color: theme.ink.tertiary }}>{client ? "Client portal" : manager.title || "Studio Manager"}</Text>
              </View>
              <Pressable onPress={() => setMoreOpen(false)} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                <Icon name="close" size={20} color={theme.ink.tertiary} />
              </Pressable>
            </View>
            <View style={{ paddingHorizontal: 10, gap: 2 }}>
              {rest.map((it) => {
                const on = activeHref === it.href;
                return (
                  <Pressable key={it.name} onPress={() => go(it.href)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 12, borderRadius: 4, backgroundColor: on ? theme.brand.goldMuted : "transparent" }}>
                    <NavIcon item={it} on={on} />
                    <Text style={{ flex: 1, fontFamily: on ? "Inter_600SemiBold" : "Inter_500Medium", fontSize: 13.5, color: on ? theme.brand.gold : theme.ink.secondary }}>{it.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ height: 1, backgroundColor: theme.border.subtle, marginHorizontal: 18, marginVertical: 14 }} />
            <View style={{ paddingHorizontal: 18, gap: 10 }}>
              {client ? (
                <Pressable onPress={() => go("/(client)/profile")} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 48, borderWidth: 1, borderColor: theme.border.default, borderRadius: 3 }}>
                  <Icon name="user" size={16} color={theme.ink.secondary} />
                  <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.4, fontSize: 11, color: theme.ink.secondary }}>Your profile</Text>
                </Pressable>
              ) : null}
              {other ? (
                <Pressable onPress={switchRole} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 48, borderWidth: 1, borderColor: theme.border.default, borderRadius: 3 }}>
                  <Icon name="user" size={16} color={theme.ink.secondary} />
                  <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.4, fontSize: 11, color: theme.ink.secondary }}>{other.label}</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={leave} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 48, borderWidth: 1, borderColor: theme.border.default, borderRadius: 3 }}>
                <Icon name="logout" size={16} color={theme.ink.secondary} />
                <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.4, fontSize: 11, color: theme.ink.secondary }}>Sign out</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
