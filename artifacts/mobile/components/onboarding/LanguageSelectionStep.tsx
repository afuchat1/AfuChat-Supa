import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLanguage } from "@/context/LanguageContext";
import { useTheme } from "@/hooks/useTheme";
import { LANGUAGE_FLAGS, UI_LANGUAGE_OPTIONS } from "@/lib/languageOptions";
import AfuBrandLockup from "@/components/ui/AfuBrandLockup";
import ThemeToggleButton from "@/components/ui/ThemeToggleButton";
import { DESKTOP_CARD_SHADOW } from "@/constants/desktopCardShadow";
import AuthDesktopHero from "@/components/web/AuthDesktopHero";
import OnboardingBackdrop, { ONBOARDING_THEME } from "@/components/onboarding/OnboardingBackdrop";
import LanguageDropdown from "@/components/onboarding/LanguageDropdown";
import BrandGlobe from "@/components/onboarding/BrandGlobe";
import { detectGeo } from "@/lib/geoDetect";
import { suggestLanguageForCountry } from "@/lib/languageSuggestion";

type LanguageSelectionStepProps = {
  onComplete: () => void;
};

export default function LanguageSelectionStep({ onComplete }: LanguageSelectionStepProps) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const { setPreferredLang, t, preferredLang } = useLanguage();
  // English is the default language; a stored preference wins on later visits.
  const [selected, setSelected] = useState<string>(() =>
    preferredLang && LANGUAGE_FLAGS[preferredLang] ? preferredLang : "en",
  );
  const [saving, setSaving] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(278);
  const [suggested, setSuggested] = useState<string | null>(null);
  const [detectedCountry, setDetectedCountry] = useState<string | null>(null);
  const continueLabel = t("Continue");
  const isMobile = screenWidth < 600;
  const desktopWeb = Platform.OS === "web" && screenWidth >= 1024;
  const contentWidth = Math.max(0, Math.min(desktopWeb ? 920 : 560, screenWidth - (desktopWeb ? 80 : 32)));
  const headerWidth = isMobile ? screenWidth : contentWidth;

  useEffect(() => {
    // Detect the visitor's country once. It only marks a suggested language —
    // the app stays on English until the person picks one from the dropdown.
    let active = true;
    detectGeo()
      .then((geo) => {
        if (!active || !geo?.countryCode) return;
        setDetectedCountry(geo.countryName || geo.countryCode);
        setSuggested(suggestLanguageForCountry(geo.countryCode));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  function selectLanguage(code: string) {
    setSelected(code);
    // Apply the language immediately so this screen updates as soon as the
    // user selects an option. The provider handles persistence and sync.
    void setPreferredLang(code);
  }

  async function continueSelection() {
    if (saving) return;
    setSaving(true);
    try {
      await setPreferredLang(selected);
    } catch {
      // The local preference is written before optional remote profile sync.
    } finally {
      setSaving(false);
      onComplete();
    }
  }

  // Desktop web: brand column with the mascots on the left, language card on the right.
  if (desktopWeb) {
    return (
      <View style={[styles.root, styles.rootDesktop, { backgroundColor: colors.background }]}>
        <StatusBar style={isDark ? "light" : "dark"} />
        <OnboardingBackdrop />
        <AuthDesktopHero showBrand={false} />

        <View style={styles.paneDesktop}>
          <View style={styles.paneTopActions}>
            <ThemeToggleButton size={38} />
          </View>
          <View
            style={[
              styles.cardDesktop,
              DESKTOP_CARD_SHADOW,
              {
                backgroundColor: colors.cardSurface,
                borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(23,20,74,0.07)",
              },
            ]}
          >
            <AfuBrandLockup size={36} style={styles.cardBrand} />
            <View style={[styles.globeBadge, styles.globeBadgeDesktop]}>
              <BrandGlobe size={76} />
            </View>
            <Text
              style={[styles.title, styles.titleDesktop, { color: colors.text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
            >
              {t("Choose your language")}
            </Text>

            <View style={styles.dropdownDesktop}>
              <LanguageDropdown
                options={UI_LANGUAGE_OPTIONS}
                value={selected}
                onChange={selectLanguage}
                suggestedCode={suggested}
                detectedCountry={detectedCountry}
              />
            </View>

            <Pressable
              onPress={continueSelection}
              disabled={saving}
              style={({ pressed }) => [
                styles.continueButton,
                styles.continueButtonDesktop,
                { backgroundColor: colors.accent },
                pressed && styles.continueButtonPressed,
              ]}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving }}
              accessibilityLabel={continueLabel}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Text
                    style={styles.continueText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                  >
                    {continueLabel}
                  </Text>
                  <Text style={styles.continueArrow}>→</Text>
                </>
              )}
            </Pressable>
            <Text style={[styles.requiredHint, { color: colors.textSecondary }]}>
              {t("You can change this later in Settings.")}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <OnboardingBackdrop />

      <View style={[styles.headerPositioner, desktopWeb && styles.headerPositionerDesktop]}>
        <View
          style={[
            styles.header,
            isMobile && styles.headerMobile,
            desktopWeb && styles.headerDesktop,
            {
              width: headerWidth,
              paddingTop: desktopWeb ? 24 : insets.top + (isMobile ? 16 : 24),
              backgroundColor: colors.background,
            },
          ]}
          onLayout={(event) => {
            const measuredHeight = Math.ceil(event.nativeEvent.layout.height);
            if (measuredHeight > 0 && measuredHeight !== headerHeight) {
              setHeaderHeight(measuredHeight);
            }
          }}
        >
          <View style={styles.headerInner}>
            <View style={styles.headerTopRow}>
              <AfuBrandLockup size={desktopWeb ? 24 : 26} />
              <ThemeToggleButton size={38} />
            </View>

            <View style={[styles.hero, isMobile && styles.heroMobile]}>
              <View style={styles.globeBadge}>
                <BrandGlobe size={64} />
              </View>
              <Text
                style={[styles.title, { color: colors.text }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.72}
              >
                {t("Choose your language")}
              </Text>
            </View>
          </View>
        </View>
      </View>

      <View
        style={[
          styles.content,
          desktopWeb && styles.contentDesktop,
          {
            paddingTop: desktopWeb ? 30 : headerHeight + 24,
            paddingBottom: 28,
          },
        ]}
      >
        <View style={{ width: contentWidth, maxWidth: 560, alignSelf: "center" }}>
          <LanguageDropdown
            options={UI_LANGUAGE_OPTIONS}
            value={selected}
            onChange={selectLanguage}
            suggestedCode={suggested}
            detectedCountry={detectedCountry}
          />
        </View>
      </View>

      <View
        style={[
          styles.bottomFooter,
          desktopWeb && styles.bottomFooterDesktop,
          {
            backgroundColor: colors.background,
            paddingBottom: desktopWeb ? Math.max(insets.bottom, 34) : Math.max(insets.bottom, 8),
          },
        ]}
      >
        <Pressable
          onPress={continueSelection}
          disabled={saving}
          style={({ pressed }) => [
            styles.continueButton,
            { backgroundColor: colors.accent },
            pressed && styles.continueButtonPressed,
          ]}
          accessibilityRole="button"
          accessibilityState={{ disabled: saving }}
          accessibilityLabel={continueLabel}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Text
                style={styles.continueText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {continueLabel}
              </Text>
              <Text style={styles.continueArrow}>→</Text>
            </>
          )}
        </Pressable>
        <Text style={[styles.requiredHint, { color: colors.textSecondary }]}>
          {t("You can change this later in Settings.")}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: ONBOARDING_THEME.background, overflow: "hidden" },
  rootDesktop: { flexDirection: "row" },
  paneDesktop: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "auto" as any,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 40,
  },
  cardDesktop: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: "auto" as any,
    width: "100%",
    maxWidth: 480,
    alignItems: "center",
    paddingHorizontal: 40,
    paddingTop: 40,
    paddingBottom: 34,
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
  },
  paneTopActions: {
    position: "absolute",
    top: 24,
    right: 40,
    zIndex: 2,
    flexDirection: "row",
    alignItems: "center",
  },
  cardBrand: { marginBottom: 18 },
  globeBadgeDesktop: { marginTop: 0, marginBottom: 20 },
  titleDesktop: { fontSize: 30, lineHeight: 38, letterSpacing: -0.8 },
  dropdownDesktop: { width: "100%", marginTop: 28 },
  continueButtonDesktop: { marginTop: 28, minHeight: 52 },
  content: { flex: 1, paddingHorizontal: 22 },
  contentDesktop: { paddingHorizontal: 40, justifyContent: "center" },
  headerPositioner: {
    position: "absolute", top: 0, left: 0, right: 0, zIndex: 10, elevation: 10,
    alignItems: "center",
  },
  headerPositionerDesktop: {
    position: "relative",
    top: undefined,
    left: undefined,
    right: undefined,
    paddingTop: 67,
  },
  header: {
    paddingHorizontal: 22,
    // Keep the header opaque; its rendered background follows the selected theme.
    backgroundColor: ONBOARDING_THEME.gradientTop,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: "hidden",
    ...Platform.select({
      ios: { shadowColor: "#000000", shadowOpacity: 0.24, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
      android: { elevation: 8 },
      web: { boxShadow: "0 10px 26px rgba(0,0,0,0.24)" } as any,
    }),
  },
  headerMobile: {
    paddingHorizontal: 24,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  headerDesktop: {
    borderRadius: 28,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    paddingTop: 22,
    paddingBottom: 14,
  },
  headerInner: { width: "100%", maxWidth: 560, alignSelf: "center" },
  headerTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bottomFooter: {
    position: "relative",
    alignItems: "center",
    paddingTop: 18, paddingHorizontal: 22,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    overflow: "hidden",
    ...Platform.select({
      ios: { shadowColor: "#000000", shadowOpacity: 0.30, shadowRadius: 20, shadowOffset: { width: 0, height: -8 } },
      android: { elevation: 12 },
      web: { boxShadow: "0 -10px 28px rgba(0,0,0,0.24)" } as any,
    }),
  },
  bottomFooterDesktop: {
    position: "relative",
    width: "100%",
    maxWidth: 920,
    alignSelf: "center",
    borderRadius: 24,
    marginTop: 16,
    marginBottom: 24,
    paddingTop: 18,
    paddingBottom: 18,
  },
  brandLockup: { flexDirection: "row", alignItems: "center", gap: 10, alignSelf: "center", flexShrink: 0 },
  brandIconFrame: {
    width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center",
    backgroundColor: "transparent",
  },
  brandText: { color: "#FFFFFF", fontSize: 22, lineHeight: 28, fontFamily: "Inter_700Bold", fontWeight: "700", letterSpacing: -0.5, includeFontPadding: false, paddingRight: 4 },
  brandCaption: { color: "rgba(188,215,255,0.58)", fontSize: 8, lineHeight: 10, letterSpacing: 1.8, fontFamily: "Inter_700Bold", marginTop: 1 },
  hero: { width: "100%", alignItems: "center", marginTop: 26, marginBottom: 16 },
  heroMobile: { marginTop: 20, marginBottom: 14 },
  globeBadge: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
    marginBottom: 14,
  },
  title: {
    width: "100%",
    color: "#FFFFFF",
    fontSize: 28,
    lineHeight: 34,
    textAlign: "center",
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.7,
    includeFontPadding: false,
    flexShrink: 1,
    minWidth: 0,
    ...Platform.select({
      web: { whiteSpace: "nowrap" } as any,
    }),
  },
  continueButton: {
    width: "100%", maxWidth: 560, minHeight: 50, alignSelf: "center", borderRadius: 999,
    backgroundColor: "#167EFF", flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 10,
    ...Platform.select({
      ios: { shadowColor: "#167EFF", shadowOpacity: 0.42, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
      android: { elevation: 7 },
      web: { boxShadow: "0 6px 22px rgba(22,126,255,0.35)" } as any,
    }),
  },
  continueButtonPressed: { opacity: 0.84 },
  continueText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    flexShrink: 1,
    minWidth: 0,
    textAlign: "center",
    ...Platform.select({
      web: { whiteSpace: "nowrap" } as any,
    }),
  },
  continueArrow: { color: "#FFFFFF", fontSize: 21, lineHeight: 24, fontFamily: "Inter_700Bold" },
  requiredHint: { color: "rgba(255,255,255,0.38)", fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 10 },
});