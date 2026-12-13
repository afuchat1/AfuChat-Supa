import React from "react";
import { Platform, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";

/**
 * Round icon button that flips the app between light and dark themes.
 * Shown on the welcome and auth screens, where the theme is free for everyone.
 */
export default function ThemeToggleButton({ size = 44 }: { size?: number }) {
  const { colors, isDark, setThemeMode } = useTheme();
  const label = isDark ? "Switch to light theme" : "Switch to dark theme";

  return (
    <Pressable
      testID="theme-toggle"
      onPress={() => setThemeMode(isDark ? "light" : "dark")}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: isDark }}
      hitSlop={8}
      style={({ pressed }) => [
        styles.button,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={isDark ? "sunny-outline" : "moon-outline"}
        size={Math.round(size * 0.45)}
        color={colors.text}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      ios: { shadowColor: "#000000", shadowOpacity: 0.14, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } },
      android: { elevation: 3 },
      web: { boxShadow: "0 4px 12px rgba(0,0,0,0.12)" } as any,
    }),
  },
  pressed: { opacity: 0.82 },
});
