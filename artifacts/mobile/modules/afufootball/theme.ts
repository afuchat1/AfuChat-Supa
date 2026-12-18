/**
 * AfuFootball design tokens.
 *
 * One native-looking vocabulary shared by every football screen: iOS type
 * ramp (large title → footnote), inset grouped surfaces, hairlines and the
 * system status colours. Everything derives from the app theme so light and
 * dark follow the rest of AfuChat.
 */
import { StyleSheet } from "react-native";
import { STATUS } from "@/constants/colors";
import { useTheme } from "@/hooks/useTheme";

export function useFootballTheme() {
  const { colors, isDark } = useTheme();
  return {
    isDark,
    page: colors.background,
    card: colors.surface,
    chip: colors.backgroundTertiary,
    label: colors.text,
    secondary: colors.textSecondary,
    tertiary: colors.textMuted,
    accent: colors.accent,
    onAccent: "#FFFFFF",
    separator: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)",
    pressed: isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)",
    field: isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)",
    live: STATUS.error,
    liveSoft: isDark ? "rgba(255,59,48,0.18)" : "rgba(255,59,48,0.10)",
    success: STATUS.success,
    successSoft: isDark ? "rgba(52,199,89,0.18)" : "rgba(52,199,89,0.12)",
    warning: STATUS.warning,
  };
}

export type FootballTheme = ReturnType<typeof useFootballTheme>;

export const typography = StyleSheet.create({
  largeTitle: { fontFamily: "Inter_700Bold", fontSize: 32, lineHeight: 36, letterSpacing: -0.8 },
  title: { fontFamily: "Inter_700Bold", fontSize: 20, lineHeight: 25, letterSpacing: -0.4 },
  navTitle: { fontFamily: "Inter_600SemiBold", fontSize: 17, lineHeight: 22, letterSpacing: -0.3 },
  headline: { fontFamily: "Inter_600SemiBold", fontSize: 16, lineHeight: 21, letterSpacing: -0.2 },
  body: { fontFamily: "Inter_400Regular", fontSize: 15, lineHeight: 20 },
  bodyStrong: { fontFamily: "Inter_600SemiBold", fontSize: 15, lineHeight: 20, letterSpacing: -0.2 },
  subhead: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 18 },
  subheadStrong: { fontFamily: "Inter_600SemiBold", fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 16 },
  overline: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  score: { fontFamily: "Inter_700Bold", fontSize: 17, lineHeight: 22, letterSpacing: 0.2 },
  bigScore: { fontFamily: "Inter_700Bold", fontSize: 34, lineHeight: 40, letterSpacing: -1 },
});

export const radius = { card: 14, control: 10, pill: 999 };
