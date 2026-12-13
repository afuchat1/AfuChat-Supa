import Colors from "@/constants/colors";
import { useThemeContext } from "@/context/ThemeContext";
import { useAppAccent } from "@/context/AppAccentContext";

export function useTheme() {
  const { isDark, themeMode, setThemeMode } = useThemeContext();
  const { accent } = useAppAccent();
  const baseColors = isDark ? Colors.dark : Colors.light;

  // The brand purple is too dark to read on a dark page, so dark mode uses the
  // lifted brand tint. Filled surfaces (chat bubbles) keep the deeper brand.
  const isBrandAccent = accent.toLowerCase() === Colors.brand.toLowerCase();
  const inkAccent = isDark && isBrandAccent ? Colors.brandOnDark : accent;

  const colors = {
    ...baseColors,
    accent: inkAccent,
    navigationActive: inkAccent,
    tint: inkAccent,
    tabIconSelected: inkAccent,
    online: inkAccent,
    unread: inkAccent,
    bubble: accent,
  };
  return { colors, isDark, themeMode, setThemeMode, accent: inkAccent };
}
