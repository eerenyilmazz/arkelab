import { Platform } from "react-native";

// ArkeLab Desktop's palette (src/styles.css): ground, panel, border, ink, muted, accent, positive.
export const C = { bg: "#191918", surface: "#20201e", raised: "#2a2a27", line: "#343431", text: "#e9e7e1", muted: "#a4a49b", accent: "#d6a584", positive: "#b6c7aa", danger: "#e49084" };
export const MONO = Platform.OS === "ios" ? "Menlo" : "monospace";
