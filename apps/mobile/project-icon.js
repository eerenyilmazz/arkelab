import { useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, AppState, Easing, View } from "react-native";

const forms = [
  { id: "pebble", label: "Pebble", body: [9, 12, 46, 40, 19, -12] },
  { id: "cloud", label: "Cloud", body: [6, 24, 52, 26, 13], lobes: [[11, 18, 23, 25, 12], [30, 12, 24, 29, 12]] },
  { id: "tile", label: "Karo", body: [12, 12, 40, 40, 10, -14] },
  { id: "spark", label: "Spark", body: [15, 15, 34, 34, 12], lobes: [[25, 5, 14, 54, 7, 45], [25, 5, 14, 54, 7, -45], [6, 25, 52, 14, 7]] },
  { id: "flower", label: "Flower", body: [10, 17, 44, 31, 15], lobes: [[16, 9, 22, 45, 11, -24], [28, 10, 22, 45, 11, 30]] },
  { id: "drop", label: "Damla", body: [13, 13, 38, 41, 19, 15], lobes: [[17, 8, 25, 31, 9, -24]] },
  { id: "twin", label: "Twins", body: [8, 19, 47, 31, 15, -9], lobes: [[10, 12, 30, 34, 15, -16], [28, 14, 27, 33, 13, 22]] },
  { id: "oval", label: "Oval", body: [5, 15, 54, 35, 17, 9] },
  { id: "orbit", label: "Orbit", body: [12, 12, 40, 40, 20], lobes: [[4, 26, 56, 12, 6, -23]] },
  { id: "gem", label: "Kristal", body: [12, 12, 40, 40, 12, 39] },
  { id: "leaf", label: "Yaprak", body: [9, 15, 46, 34, 16, -24], lobes: [[29, 10, 24, 30, 9, 30]] },
  { id: "capsule", label: "Capsule", body: [10, 9, 44, 46, 21, 17] },
];
const previousIcons = ["⌘", "◈", "▤", "◇", "◉", "▣", "✦", "⌁"];
export const PROJECT_FORMS = forms.map(({ id, label }) => ({ id, label }));
export const PROJECT_COLORS = [
  ["#F6F5EF", "Beyaz"], ["#AE744C", "Cinnamon"], ["#FA4F69", "Red"],
  ["#FF783F", "Turuncu"], ["#FFC357", "Kehribar"], ["#F4DC49", "Yellow"],
  ["#26CE82", "Green"], ["#28CAB8", "Turkuaz"], ["#459DFF", "Mavi"],
  ["#A37BF7", "Mor"], ["#F252A8", "Pembe"], ["#A0A5B2", "Gri"],
];
const oldDefaults = ["#d6a584", "#b6c7aa", "#8fb3c9", "#c99a8f", "#a99bc4", "#c9b77a", "#8fc4b3", "#c48fa9"];

export function projectAppearance(id, value) {
  const seed = [...String(id)].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
  const legacy = previousIcons.indexOf(value?.icon);
  const icon = forms.find((form) => form.id === value?.icon) || forms[legacy >= 0 ? legacy : seed % forms.length];
  const color = /^#[a-f\d]{6}$/i.test(value?.color || "") ? value.color : oldDefaults[seed % oldDefaults.length];
  return { icon: icon.id, color };
}

// A single loop serves all visible project icons on a screen.
export function useProjectIconMotion(enabled = true) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!enabled) return;
    let reduced = true;
    let appState = AppState.currentState;
    let animation;
    let alive = true;
    const sync = () => {
      animation?.stop();
      progress.setValue(0);
      if (reduced || (appState && appState !== "active")) return;
      animation = Animated.loop(Animated.timing(progress, {
        toValue: 1, duration: 3600, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
      }));
      animation.start();
    };
    const motion = AccessibilityInfo.addEventListener("reduceMotionChanged", value => { reduced = value; sync(); });
    const state = AppState.addEventListener("change", value => { appState = value; sync(); });
    AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (alive) { reduced = value; sync(); }
    }).catch(() => {});
    return () => { alive = false; motion.remove(); state.remove(); animation?.stop(); progress.setValue(0); };
  }, [enabled, progress]);
  return progress;
}

export function ProjectIcon({ id, appearance, size = 52, motion }) {
  const { icon, color } = projectAppearance(id, appearance);
  const { body, lobes = [] } = forms.find(form => form.id === icon);
  const unit = size / 64;
  const direction = forms.findIndex(form => form.id === icon) % 2 ? -1 : 1;
  const transform = motion ? [
    { translateY: motion.interpolate({ inputRange: [0, .25, .5, .75, 1], outputRange: [0, -2.6 * unit, 0, 1.2 * unit, 0] }) },
    { rotate: motion.interpolate({ inputRange: [0, .28, .65, 1], outputRange: ["0deg", `${5 * direction}deg`, `${-4 * direction}deg`, "0deg"] }) },
  ] : undefined;
  const blink = motion?.interpolate({ inputRange: [0, .71, .735, .765, 1], outputRange: [1, 1, .12, 1, 1] });
  return <Animated.View pointerEvents="none" style={{ width: size, height: size, transform }}>
    {[body, ...lobes].map(([x, y, width, height, radius, angle], index) => <View key={index} style={{
      position: "absolute", left: x * unit, top: y * unit, width: width * unit, height: height * unit,
      borderRadius: radius * unit, backgroundColor: color, transform: angle ? [{ rotate: angle + "deg" }] : undefined,
    }}/>)}
    {[24, 34].map(x => <Animated.View key={x} style={{
      position: "absolute", left: x * unit, top: 26 * unit, width: 6.5 * unit, height: 13 * unit,
      borderRadius: 4 * unit, backgroundColor: "#20221f", transform: blink ? [{ scaleY: blink }] : undefined,
    }}/>)}
  </Animated.View>;
}
