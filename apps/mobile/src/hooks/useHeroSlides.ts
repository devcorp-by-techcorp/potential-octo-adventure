/**
 * Which front-page slide is showing. It moves on by itself every 6.5 seconds while the page is in
 * front of the visitor, and stops for good once they choose a slide (as in the prototype). It never
 * moves by itself when the device asks for reduced motion, or until that is known.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, type GestureResponderEvent } from "react-native";
import { useFocusEffect } from "expo-router";

const SLIDE_MS = 6500;
const SWIPE = 48;
// The browser gives a touch's place only in changedTouches; phones give it there too.
const place = (e: GestureResponderEvent) => { const t = e.nativeEvent.changedTouches?.[0] ?? e.nativeEvent; return { x: t.pageX, y: t.pageY }; };

export function useHeroSlides(count: number, suspended: boolean) {
  const [index, setIndex] = useState(0);
  const [auto, setAuto] = useState(true);
  const [reduced, setReduced] = useState(true);
  const touch = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((on) => { if (live) setReduced(on); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => { live = false; sub?.remove(); };
  }, []);

  useFocusEffect(useCallback(() => {
    if (!auto || reduced || suspended) return undefined;
    const timer = setInterval(() => {
      if (AppState.currentState !== "active") return;
      setIndex((i) => (i + 1) % count);
    }, SLIDE_MS);
    return () => clearInterval(timer);
  }, [auto, reduced, suspended, count]));

  const go = (next: number) => { setAuto(false); setIndex((next + count) % count); };
  return {
    index, go, reduced,
    swipe: {
      onTouchStart: (e: GestureResponderEvent) => { touch.current = place(e); },
      onTouchEnd: (e: GestureResponderEvent) => {
        const from = touch.current; touch.current = null;
        if (!from) return;
        const to = place(e), dx = to.x - from.x, dy = to.y - from.y;
        if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy) * 1.4) go(index + (dx < 0 ? 1 : -1));
      },
    },
  };
}
