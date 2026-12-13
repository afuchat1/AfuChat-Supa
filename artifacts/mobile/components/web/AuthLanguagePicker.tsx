import React from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import LanguageDropdown from "@/components/onboarding/LanguageDropdown";
import ThemeToggleButton from "@/components/ui/ThemeToggleButton";
import { DEFAULT_UI_LANGUAGE, UI_LANGUAGE_OPTIONS } from "@/lib/languageOptions";
import { useLanguage } from "@/context/LanguageContext";

const DESKTOP_BREAKPOINT = 1024;

/** Theme switch and compact language selector pinned to the top-right of the auth screens. */
export default function AuthLanguagePicker() {
  const { preferredLang, setPreferredLang } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktopWeb = Platform.OS === "web" && width >= DESKTOP_BREAKPOINT;

  return (
    <View
      style={[
        styles.wrap,
        { top: desktopWeb ? 28 : Math.max(insets.top, 12) + 6, right: desktopWeb ? 28 : 18 },
      ]}
    >
      <ThemeToggleButton />
      <LanguageDropdown
        compact
        options={UI_LANGUAGE_OPTIONS}
        value={preferredLang ?? DEFAULT_UI_LANGUAGE}
        onChange={(code) => { void setPreferredLang(code); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", zIndex: 20, flexDirection: "row", alignItems: "center", gap: 10 },
});
