import React from "react";
import { StyleProp, ViewStyle } from "react-native";
import { useThemeContext } from "@/context/ThemeContext";
import AfuBrandSymbol from "@/components/ui/AfuBrandSymbol";

/**
 * AfuChat brand symbol — theme-aware.
 */
export function AfuLogo({
  size = 72,
  style,
  forceTheme,
  color,
  visualScale = 1,
}: {
  size?: number;
  style?: StyleProp<ViewStyle>;
  forceTheme?: "dark" | "light";
  color?: string;
  /**
   * Enlarges the artwork inside its allocated box. The SVG viewBox includes
   * breathing room, so this preserves surrounding layout dimensions.
   */
  visualScale?: number;
}) {
  const { isDark } = useThemeContext();
  const resolved = forceTheme ?? (isDark ? "dark" : "light");

  return (
    <AfuBrandSymbol
      size={size}
      color={color ?? (resolved === "dark" ? "#FFFFFF" : "#000000")}
      visualScale={visualScale}
      style={style}
    />
  );
}

export default AfuLogo;
