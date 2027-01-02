/** The front page's rotating photographs and the controls for them (see useHeroSlides). */
import React from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { HERO_SLIDES } from "~/data/heroSlides";
import { proofUri } from "~/data/seed";
import { useTokens } from "~/theme/useTokens";
import { Icon } from "./Icon";

const Frame: React.FC<{ pid: string; kicker: string; shown: boolean; still: boolean }> = ({ pid, kicker, shown, still }) => {
  const opacity = React.useRef(new Animated.Value(shown ? 1 : 0)).current;
  React.useEffect(() => {
    const fade = Animated.timing(opacity, { toValue: shown ? 1 : 0, duration: still ? 0 : 900, useNativeDriver: Platform.OS !== "web" });
    fade.start();
    return () => fade.stop();
  }, [opacity, shown, still]);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} accessibilityElementsHidden={!shown} importantForAccessibility={shown ? "auto" : "no-hide-descendants"} aria-hidden={!shown}>
      <Image source={{ uri: proofUri(pid, 1400) }} accessibilityLabel={`${kicker} sample photograph`} style={{ width: "100%", height: "100%" }} contentFit="cover" />
    </Animated.View>
  );
};

/** Crossfading stack. A photograph is fetched once its slide is showing or comes next, not all at once. */
export const HeroPhotos: React.FC<{ index: number; still: boolean }> = ({ index, still }) => {
  const wanted = React.useRef(new Set<number>()).current;
  wanted.add(index).add((index + 1) % HERO_SLIDES.length);
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
      {HERO_SLIDES.map((s, i) => (wanted.has(i) ? <Frame key={s.pid} pid={s.pid} kicker={s.kicker} shown={i === index} still={still} /> : null))}
    </View>
  );
};

/** `wide`: there is room for seven finger-sized markers. Without it they only show the position; the arrows and a swipe do the moving. */
export const HeroControls: React.FC<{ index: number; go: (i: number) => void; wide: boolean }> = ({ index, go, wide }) => {
  const { radius } = useTokens();
  const two = (n: number) => String(n).padStart(2, "0");
  const step = (label: string, icon: "chevronL" | "chevronR", to: number) => (
    <Pressable onPress={() => go(to)} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(244,235,217,0.28)", borderRadius: radius.xs }}>
      <Icon name={icon} size={18} color="#f4ebd9" />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 }}>
      {step("Previous session", "chevronL", index - 1)}
      {step("Next session", "chevronR", index + 1)}
      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: wide ? 0 : 4 }}>
        {HERO_SLIDES.map((s, i) => {
          const bar = <View key={s.pid} style={{ flex: wide ? undefined : 1, height: 2, backgroundColor: i === index ? "#c9a96e" : "rgba(244,235,217,0.3)" }} />;
          return wide ? (
            <Pressable key={s.pid} onPress={() => go(i)} accessibilityRole="button" accessibilityLabel={`Show ${s.kicker}`} accessibilityState={{ selected: i === index }}
              style={{ width: 44, height: 44, justifyContent: "center", paddingHorizontal: 3 }}>{bar}</Pressable>
          ) : bar;
        })}
      </View>
      <Text style={{ fontFamily: "JetBrainsMono_400Regular", fontSize: 10.5, letterSpacing: 0.6, color: "rgba(244,235,217,0.6)" }}>
        {two(index + 1)} / {two(HERO_SLIDES.length)}
      </Text>
    </View>
  );
};
