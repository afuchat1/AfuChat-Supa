import React from "react";
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native";
import AfuLogo from "@/components/ui/AfuLogo";
import AfuChatWordmark from "@/components/ui/AfuChatWordmark";
import { useTheme } from "@/hooks/useTheme";

type AfuBrandLockupProps = {
  size?: number;
  style?: StyleProp<ViewStyle>;
  wordmarkColor?: string;
  gap?: number;
};

const SYMBOL_BOX_SCALE = 1.3;

/** Horizontal, theme-aware AfuChat brand lockup. */
export default function AfuBrandLockup({
  size = 20,
  style,
  wordmarkColor,
  gap = 4,
}: AfuBrandLockupProps) {
  const { colors } = useTheme();
  const brandColor = wordmarkColor ?? colors.text;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="AfuChat"
      style={[styles.row, { gap }, style]}
    >
      <AfuLogo size={size * SYMBOL_BOX_SCALE} color={brandColor} />
      <AfuChatWordmark
        style={[
          styles.wordmark,
          { color: brandColor, fontSize: size, lineHeight: size },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
  },
  wordmark: {
    fontFamily: "Inter_700Bold",
    fontWeight: "700",
    letterSpacing: -0.3,
    includeFontPadding: false,
    flexShrink: 1,
  },
});
