import { Platform, ViewStyle } from "react-native";

/**
 * Soft elevation shared by the desktop-only auth/welcome cards so they read as
 * a floating panel over the page background instead of a flat block.
 */
export const DESKTOP_CARD_SHADOW: ViewStyle = Platform.select({
  web: {
    shadowColor: "#17144A",
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.12,
    shadowRadius: 30,
  } as ViewStyle,
  default: {},
}) as ViewStyle;
