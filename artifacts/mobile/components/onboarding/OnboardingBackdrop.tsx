import React from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import Colors from "@/constants/colors";
import { useTheme } from "@/hooks/useTheme";

export const ONBOARDING_THEME = {
  background: Colors.light.background,
  gradientTop: Colors.light.background,
  gradientMiddle: Colors.light.background,
  orbBlue: Colors.brand,
  orbPurple: Colors.brand,
  text: Colors.light.text,
  textSecondary: Colors.light.textSecondary,
  textMuted: Colors.light.textMuted,
  inputBackground: Colors.light.inputBg,
  border: Colors.light.border,
} as const;

function SoftOrb({ cx, cy, size, color, intensity = 1 }: { cx: number; cy: number; size: number; color: string; intensity?: number }) {
  return (
    <>
      <View style={{ position: "absolute", left: cx - size * 0.75, top: cy - size * 0.75, width: size * 1.5, height: size * 1.5, borderRadius: size * 0.75, backgroundColor: color, opacity: 0.07 * intensity }} />
      <View style={{ position: "absolute", left: cx - size * 0.5, top: cy - size * 0.5, width: size, height: size, borderRadius: size * 0.5, backgroundColor: color, opacity: 0.11 * intensity }} />
      <View style={{ position: "absolute", left: cx - size * 0.27, top: cy - size * 0.27, width: size * 0.54, height: size * 0.54, borderRadius: size * 0.27, backgroundColor: color, opacity: 0.16 * intensity }} />
    </>
  );
}

export default function OnboardingBackdrop({ intensity = 1 }: { intensity?: number } = {}) {
  const { width, height } = useWindowDimensions();
  const { colors } = useTheme();
  const desktopWeb = Platform.OS === "web" && width >= 1024;
  const orbScale = desktopWeb ? 1.22 : 1;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} />
      <SoftOrb cx={width * (desktopWeb ? 0.84 : 0.85)} cy={height * (desktopWeb ? 0.14 : 0.08)} size={280 * orbScale} color={colors.accent} intensity={intensity} />
      <SoftOrb cx={width * (desktopWeb ? 0.12 : 0.10)} cy={height * 0.55} size={220 * orbScale} color={colors.accent} intensity={intensity} />
      <SoftOrb cx={width * (desktopWeb ? 0.68 : 0.55)} cy={height * 0.85} size={180 * orbScale} color={colors.accent} intensity={intensity} />
    </View>
  );
}