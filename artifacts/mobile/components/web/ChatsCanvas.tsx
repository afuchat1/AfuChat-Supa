import React from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { useTheme } from "@/hooks/useTheme";

// Full-display canvas for the desktop chats surface. The onboarding/auth
// backdrop is tuned for a narrow card, so its three small orbs huddle behind
// the menu; this spreads larger orbs across the whole viewport instead so the
// warm background reads everywhere and the raised cards float on top of it.
const ORBS = [
  { x: 0.1, y: 0.14, scale: 0.34, strength: 1 },
  { x: 0.62, y: 0.04, scale: 0.44, strength: 1.15 },
  { x: 0.92, y: 0.58, scale: 0.38, strength: 1 },
  { x: 0.42, y: 0.96, scale: 0.4, strength: 1.05 },
] as const;

function Orb({ cx, cy, size, color, strength }: { cx: number; cy: number; size: number; color: string; strength: number }) {
  return (
    <>
      <View style={{ position: "absolute", left: cx - size * 0.75, top: cy - size * 0.75, width: size * 1.5, height: size * 1.5, borderRadius: size * 0.75, backgroundColor: color, opacity: 0.1 * strength }} />
      <View style={{ position: "absolute", left: cx - size * 0.5, top: cy - size * 0.5, width: size, height: size, borderRadius: size * 0.5, backgroundColor: color, opacity: 0.15 * strength }} />
      <View style={{ position: "absolute", left: cx - size * 0.27, top: cy - size * 0.27, width: size * 0.54, height: size * 0.54, borderRadius: size * 0.27, backgroundColor: color, opacity: 0.22 * strength }} />
    </>
  );
}

export default function ChatsCanvas() {
  const { width, height } = useWindowDimensions();
  const { colors } = useTheme();
  const base = Math.max(width, height);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} />
      {ORBS.map((orb, index) => (
        <Orb
          key={index}
          cx={width * orb.x}
          cy={height * orb.y}
          size={base * orb.scale}
          color={colors.accent}
          strength={orb.strength}
        />
      ))}
    </View>
  );
}
