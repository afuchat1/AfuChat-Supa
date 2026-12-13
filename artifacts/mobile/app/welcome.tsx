import React, { useRef, useState, useEffect } from "react";
import {
  Animated,
  Image as RNImage,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import Image from "@/components/ui/OptimizedImage";
import AfuBrandLockup from "@/components/ui/AfuBrandLockup";
import ThemeToggleButton from "@/components/ui/ThemeToggleButton";

const IL_MESSAGING  = require("@/assets/illustrations/fig-chat.webp");
const IL_COMMUNITY  = require("@/assets/illustrations/fig-community.webp");
const IL_AI         = require("@/assets/illustrations/fig-ai.webp");
const IL_WALLET     = require("@/assets/illustrations/fig-wallet.webp");
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "@/components/ui/SafeGradient";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useTheme } from "@/hooks/useTheme";
import { storage, KEYS } from "@/lib/storage/mmkv";
import * as Haptics from "@/lib/haptics";
import Colors from "@/constants/colors";
import { DESKTOP_CARD_SHADOW } from "@/constants/desktopCardShadow";
import LanguageSelectionStep from "@/components/onboarding/LanguageSelectionStep";
import OnboardingBackdrop from "@/components/onboarding/OnboardingBackdrop";

// ─── Slide data ────────────────────────────────────────────────────────────────
const SLIDES = [
  {
    accent: Colors.brand,
    accentAlt: "#7B5EA7",
    title: "welcome.slide_connect_title",
    subtitle: "welcome.slide_connect_subtitle",
    action: "welcome.slide_connect_action",
    illustration: "messaging",
    orb1: { x: 0.15, y: 0.12, size: 280, color: Colors.brand, opacity: 0.18 },
    orb2: { x: 0.85, y: 0.35, size: 220, color: "#7B5EA7", opacity: 0.14 },
    orb3: { x: 0.5, y: 0.58, size: 160, color: Colors.brand, opacity: 0.08 },
  },
  {
    accent: "#AF52DE",
    accentAlt: "#FF6B9D",
    title: "welcome.slide_people_title",
    subtitle: "welcome.slide_people_subtitle",
    action: "welcome.slide_people_action",
    illustration: "community",
    orb1: { x: 0.8, y: 0.08, size: 260, color: "#AF52DE", opacity: 0.18 },
    orb2: { x: 0.1, y: 0.42, size: 200, color: "#FF6B9D", opacity: 0.12 },
    orb3: { x: 0.6, y: 0.62, size: 180, color: "#7B2FBE", opacity: 0.10 },
  },
  {
    accent: "#FF9500",
    accentAlt: "#FF6B35",
    title: "welcome.slide_create_title",
    subtitle: "welcome.slide_create_subtitle",
    action: "welcome.slide_create_action",
    illustration: "ai",
    orb1: { x: 0.5, y: 0.05, size: 300, color: "#FF6B35", opacity: 0.16 },
    orb2: { x: 0.15, y: 0.45, size: 200, color: "#FF9500", opacity: 0.12 },
    orb3: { x: 0.85, y: 0.55, size: 150, color: "#FFD060", opacity: 0.10 },
  },
  {
    accent: "#34C759",
    accentAlt: "#00D4AA",
    title: "welcome.slide_value_title",
    subtitle: "welcome.slide_value_subtitle",
    action: "welcome.slide_value_action",
    illustration: "wallet",
    orb1: { x: 0.2, y: 0.10, size: 240, color: "#00D4AA", opacity: 0.16 },
    orb2: { x: 0.82, y: 0.38, size: 220, color: "#34C759", opacity: 0.14 },
    orb3: { x: 0.45, y: 0.60, size: 170, color: "#00B884", opacity: 0.09 },
  },
];

const SWIPE_THRESHOLD = 52;

// ─── Illustration sources (all pre-loaded at require time) ────────────────────
const IL_SOURCES: { key: string; src: any }[] = [
  { key: "messaging", src: IL_MESSAGING },
  { key: "community", src: IL_COMMUNITY },
  { key: "ai",        src: IL_AI },
  { key: "wallet",    src: IL_WALLET },
];

type OnboardingPageProps = {
  slide: (typeof SLIDES)[number];
  pageIndex: number;
  slideIndex: number;
  totalPages: number;
  width: number;
  height: number;
  topInset: number;
  bottomInset: number;
  activeIndex: number;
  onNext: (index: number) => void;
  onSkip: () => void;
  onSelect: (index: number) => void;
};

function OnboardingPage({
  slide,
  pageIndex,
  slideIndex,
  totalPages,
  width,
  height,
  topInset,
  bottomInset,
  activeIndex,
  onNext,
  onSkip,
  onSelect,
}: OnboardingPageProps) {
  const isLast = pageIndex === totalPages - 1;
  const { t } = useLanguage();
  const { colors, isDark } = useTheme();
  const desktopWeb = Platform.OS === "web" && width >= 1024;
  // Percentage padding would resolve against the full slide track on web, so
  // the desktop gutter is derived from this page's own width instead.
  const pagePad = desktopWeb ? Math.max(32, Math.round(width * 0.08)) : 0;

  return (
    <View style={[s.page, desktopWeb && s.pageDesktop, { width, height, backgroundColor: colors.background }, desktopWeb && { paddingHorizontal: pagePad }]}>
      {/* Every page owns its illustration, background orbs, header, and CTA.
          The parent track moves this complete surface as one unit. */}
      <OnboardingBackdrop />
      <View style={[s.illustrationBg, desktopWeb && s.illustrationBgDesktop, { pointerEvents: "none" }]}>
        <Image
          source={IL_SOURCES[slideIndex].src}
          style={s.illustrationBgImage}
          resizeMode="contain"
        />
      </View>

      <View style={[s.topBar, { paddingTop: topInset + 12, paddingHorizontal: pagePad }]}>
        <View style={[s.topBarInner, desktopWeb && s.topBarInnerDesktop]}>
          <View style={s.topBarBrand}>
            {desktopWeb && pageIndex > 0 ? (
              <TouchableOpacity
                onPress={() => onSelect(pageIndex - 1)}
                accessibilityRole="button"
                accessibilityLabel={t("Back")}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <View style={[s.backButton, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Ionicons name="chevron-back" size={20} color={colors.text} />
                </View>
              </TouchableOpacity>
            ) : null}
            {desktopWeb ? null : <AfuBrandLockup size={26} />}
          </View>
          <View style={s.topBarActions}>
          <ThemeToggleButton size={38} />
          <TouchableOpacity onPress={onSkip} hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }}>
            <View style={[s.skipPill, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text
                style={[s.skipText, { color: colors.textSecondary }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {t("welcome.skip")}
              </Text>
            </View>
          </TouchableOpacity>
          </View>
        </View>
      </View>

      <View style={[
        s.card,
        desktopWeb && [s.cardDesktop, { backgroundColor: colors.cardSurface, borderColor: colors.border }],
        { paddingBottom: desktopWeb ? 36 : Math.max(bottomInset, 20) + 8 },
      ]}>
        <LinearGradient
          colors={[slide.accent + "55", slide.accentAlt + "30", "transparent"]}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
          style={s.cardTopBorder}
        />

        {desktopWeb ? (
          <View style={s.cardBrand}>
            <AfuBrandLockup size={36} />
          </View>
        ) : null}

        <View>
          <Text style={[s.title, { color: colors.text }]}>{t(slide.title)}</Text>
          <Text style={[s.subtitle, { color: colors.textSecondary }]}>{t(slide.subtitle)}</Text>
        </View>

        <View style={s.progressRow}>
          {Array.from({ length: totalPages }, (_, i) => {
            const active = i === activeIndex;
            return (
              <TouchableOpacity
                key={i}
                onPress={() => onSelect(i)}
                hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
              >
                <View style={[s.progressSegment, { backgroundColor: colors.border }]}>
                  <LinearGradient
                    colors={active ? [slide.accent, slide.accentAlt] : ["transparent", "transparent"]}
                    start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                    style={[StyleSheet.absoluteFill, { borderRadius: 2 }]}
                  />
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity style={s.ctaWrap} onPress={() => onNext(pageIndex)} activeOpacity={0.84}>
          <LinearGradient
            colors={[slide.accent, slide.accentAlt]}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={s.cta}
          >
            <Text
              style={s.ctaText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
            >
              {t(slide.action)}
            </Text>
          <View style={[s.ctaArrowCircle, { backgroundColor: colors.surface }]}>
              <Ionicons name={isLast ? "checkmark" : "arrow-forward"} size={22} color={colors.text} />
            </View>
          </LinearGradient>
        </TouchableOpacity>

        <View style={s.hintRow}>
          <Text
            style={[s.hintText, { color: colors.textMuted }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}
          >
            {t("welcome.already_have_account")}{" "}
          </Text>
          <TouchableOpacity onPress={onSkip} hitSlop={8}>
            <Text
              style={[s.hintLink, { color: slide.accent }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
            >
              {t("welcome.sign_in")}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

// ─── Main component ────────────────────────────────────────────────────────────
export default function WelcomeScreen() {
  const { user, isAuthenticated } = useAuth();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: SW, height: SH } = useWindowDimensions();
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
  const isBusyRef = useRef(false);
  const pageX = useRef(new Animated.Value(0)).current;
  // The language step is the required first page of this route. It is always
  // rendered first, so a reload or a stored preference can never drop a
  // visitor past it.
  const totalPages = SLIDES.length + 1;
  const totalPagesRef = useRef(totalPages);
  totalPagesRef.current = totalPages;
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderRelease: (_, g) => {
        // The language step cannot be swiped away from: only its Continue
        // button moves the flow forward.
        if (activeIndexRef.current === 0) return;
        if (g.dx < -SWIPE_THRESHOLD) goTo(activeIndexRef.current + 1);
        else if (g.dx > SWIPE_THRESHOLD) goTo(activeIndexRef.current - 1);
      },
    }),
  ).current;

  useEffect(() => {
    // A cached offline identity is not a signed-in account. Skipping the
    // welcome flow is only allowed with a live session.
    if (!user || !isAuthenticated) return;
    router.replace("/(tabs)/discover");
  }, [user, isAuthenticated]);

  function goTo(nextIdx: number) {
    const current = activeIndexRef.current;
    if (isBusyRef.current || nextIdx === current || nextIdx < 0 || nextIdx >= totalPagesRef.current) return;
    isBusyRef.current = true;
    activeIndexRef.current = nextIdx;
    setActiveIndex(nextIdx);
    Haptics.selectionAsync();
    Animated.timing(pageX, {
      toValue: -nextIdx * SW,
      duration: 360,
      useNativeDriver: Platform.OS !== "web",
    }).start(({ finished }) => {
      isBusyRef.current = false;
      if (!finished) {
        pageX.setValue(-activeIndexRef.current * SW);
      }
    });
  }

  const finish = () => {
    if (isBusyRef.current) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    try { storage.setBoolean(KEYS.ONBOARDING_DONE, true); } catch {}
    // The root auth-group transition is directional, so login slides in rather
    // than replacing the onboarding screen as an instant jump.
    router.replace("/(auth)/login");
  };

  const goNext = (index: number) => {
    if (index < totalPages - 1) goTo(index + 1);
    else finish();
  };

  return (
    <View style={[s.root, { backgroundColor: colors.background }]} {...panResponder.panHandlers}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Animated.View
        style={[
          s.pageTrack,
          { width: SW * totalPages, height: SH, transform: [{ translateX: pageX }] },
        ]}
      >
        <View style={{ width: SW, height: SH }}>
          <LanguageSelectionStep onComplete={() => goNext(0)} />
        </View>
        {SLIDES.map((slide, index) => (
          <OnboardingPage
            key={index}
            slide={slide}
            pageIndex={index + 1}
            slideIndex={index}
            totalPages={totalPages}
            width={SW}
            height={SH}
            topInset={Platform.OS === "web" && SW >= 1024 ? Math.max(insets.top, 67) : insets.top}
            bottomInset={insets.bottom}
            activeIndex={activeIndex}
            onNext={goNext}
            onSkip={finish}
            onSelect={goTo}
          />
        ))}
      </Animated.View>
    </View>
  );
}

// ─── Screen styles ─────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  pageTrack: {
    flexDirection: "row",
  },
  page: {
    flexShrink: 0,
    overflow: "hidden",
  },
  pageDesktop: {
    flexDirection: "row",
    alignItems: "center",
    // The card is the only in-flow child; keep it against the right gutter,
    // clear of the illustration on the left.
    justifyContent: "flex-end",
  },

  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 10,
  },
  topBarInner: {
    width: "100%",
    maxWidth: 560,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
  },
  topBarInnerDesktop: { maxWidth: "100%" as any, paddingHorizontal: 0 },
  topBarBrand: { flexDirection: "row", alignItems: "center", gap: 12 },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  topBarActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  logoImg: {
    width: 26,
    height: 26,
  },
  logoText: {
    color: "#fff",
    fontSize: 17,
    lineHeight: 22,
    fontFamily: "Inter_700Bold",
    fontWeight: "700",
    letterSpacing: -0.3,
    includeFontPadding: false,
    paddingRight: 4,
  },
  skipPill: {
    backgroundColor: "rgba(255,255,255,0.10)",
    paddingHorizontal: 15,
    paddingVertical: 7,
    borderRadius: 999,
  },
  skipText: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  stepPill: {
    backgroundColor: "rgba(255,255,255,0.10)",
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
  },
  stepText: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },

  // Illustration sits in the background layer behind orbs + gradient.
  // Full-width, anchored to the top half of the screen so it blends naturally.
  illustrationBg: {
    position: "absolute",
    left: 0, right: 0,
    top: 0,
    height: "62%" as any,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 8,
  },
  illustrationBgDesktop: {
    left: "2%" as any,
    right: "auto",
    top: "8%" as any,
    width: "49%" as any,
    height: "88%" as any,
    justifyContent: "center",
    paddingBottom: 0,
  },
  illustrationBgImage: {
    width: "100%" as any,
    height: "100%" as any,
  },
  languageIllustration: {
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 36,
  },
  languageGlobe: {
    width: 190,
    height: 190,
    borderRadius: 95,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(30,126,255,0.13)",
    borderWidth: 1,
    borderColor: "rgba(145,194,255,0.34)",
  },

  card: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "auto" as any,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    justifyContent: "flex-end",
    paddingHorizontal: 26,
    paddingTop: 24,
  },
  cardDesktop: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: "auto" as any,
    width: "42%" as any,
    // Centered like the language card so the panel floats in the middle of
    // the gutter instead of sitting against the bottom edge.
    alignSelf: "center",
    maxWidth: 470,
    justifyContent: "center",
    paddingHorizontal: 40,
    paddingTop: 44,
    borderRadius: 30,
    borderWidth: StyleSheet.hairlineWidth,
    ...DESKTOP_CARD_SHADOW,
  },
  cardBrand: { alignItems: "center", marginBottom: 22 },
  cardTopBorder: {
    position: "absolute",
    top: 0, left: 26, right: 26,
    height: 1.5,
    borderRadius: 1,
    marginBottom: 0,
  },

  title: {
    fontSize: 38,
    fontFamily: "Inter_700Bold",
    letterSpacing: -1,
    lineHeight: 46,
    color: "#FFFFFF",
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    lineHeight: 23,
    color: "rgba(255,255,255,0.60)",
    marginBottom: 28,
  },

  progressRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 22,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    overflow: "hidden",
  },
  languageOptionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 22,
  },
  languageOption: {
    flexGrow: 1,
    flexBasis: "46%" as any,
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 11,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.13)",
  },
  languageOptionSelected: {
    backgroundColor: "rgba(30,126,255,0.23)",
    borderColor: "rgba(125,190,255,0.88)",
  },
  languageFlag: {
    fontSize: 20,
    lineHeight: 24,
    marginRight: 8,
  },
  languageOptionName: {
    flex: 1,
    color: "rgba(255,255,255,0.82)",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  languageOptionNameSelected: {
    color: "#FFFFFF",
  },
  languageRadio: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  languageRadioSelected: {
    borderColor: "#72B5FF",
    backgroundColor: "rgba(114,181,255,0.13)",
  },
  languageRadioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#72B5FF",
  },

  ctaWrap: {
    borderRadius: 999,
    overflow: "hidden",
    marginBottom: 16,
  },
  ctaWrapDisabled: {
    opacity: 0.9,
  },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 62,
    gap: 12,
    paddingHorizontal: 16,
  },
  ctaText: {
    color: "#fff",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
    flexShrink: 1,
    minWidth: 0,
    textAlign: "center",
    ...Platform.select({
      web: { whiteSpace: "nowrap" } as any,
    }),
  },
  ctaTextDisabled: {
    color: "rgba(255,255,255,0.45)",
  },
  ctaArrowCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  ctaArrowCircleDisabled: {
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  ctaArrow: {
    fontSize: 21,
    fontFamily: "Inter_700Bold",
  },

  hintRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
  },
  hintText: {
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    color: "rgba(255,255,255,0.30)",
    flexShrink: 1,
    minWidth: 0,
    ...Platform.select({
      web: { whiteSpace: "nowrap" } as any,
    }),
  },
  hintLink: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    flexShrink: 1,
    minWidth: 0,
    ...Platform.select({
      web: { whiteSpace: "nowrap" } as any,
    }),
  },
});
