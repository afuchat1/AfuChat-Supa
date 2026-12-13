import React from "react";
import { Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "@/components/ui/SafeGradient";
import AfuBrandLockup from "@/components/ui/AfuBrandLockup";
import Image from "@/components/ui/OptimizedImage";
import { useLanguage } from "@/context/LanguageContext";
import Colors from "@/constants/colors";

export const AUTH_DESKTOP_BREAKPOINT = 1024;

// Transparent figurine art: the three mascots that greet visitors on wide screens.
const HERO_ART = require("@/assets/illustrations/fig-hero-trio.webp");

const HIGHLIGHTS = [
  { icon: "chatbubbles-outline", label: "Private, real-time conversations" },
  { icon: "people-outline", label: "Communities and channels" },
  { icon: "sparkles-outline", label: "Calls, moments, and AI in one place" },
] as const;

type AuthDesktopHeroProps = {
  /** Hide the top brand lockup when the form card already carries the logo. */
  showBrand?: boolean;
};

/** Brand column shown beside the auth forms on wide screens. Renders nothing on mobile. */
export default function AuthDesktopHero({ showBrand = true }: AuthDesktopHeroProps) {
  const { width } = useWindowDimensions();
  const { t } = useLanguage();
  if (Platform.OS !== "web" || width < AUTH_DESKTOP_BREAKPOINT) return null;

  return (
    <View style={styles.hero}>
      <LinearGradient
        colors={[Colors.brand, Colors.brandDark]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.glow, styles.glowTop]} />
      <View style={[styles.glow, styles.glowBottom]} />

      {showBrand ? (
        <View style={styles.top}>
          <AfuBrandLockup size={34} wordmarkColor="#FFFFFF" />
        </View>
      ) : null}

      <View style={styles.body}>
        <Text style={styles.title}>{t("Connect, share, be you.")}</Text>
        <Text style={styles.subtitle}>
          {t("Everything you love about AfuChat, with room to breathe on the big screen.")}
        </Text>
        <View style={styles.highlights}>
          {HIGHLIGHTS.map((item) => (
            <View key={item.label} style={styles.highlightRow}>
              <View style={styles.highlightIcon}>
                <Ionicons name={item.icon as any} size={15} color="#FFFFFF" />
              </View>
              <Text style={styles.highlightText}>{t(item.label)}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.artWrap} pointerEvents="none">
        <Image source={HERO_ART} style={styles.art} resizeMode="contain" />
      </View>

      <Text style={styles.footer}>{`© ${new Date().getFullYear()} AfuChat Technologies Limited`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    width: "44%",
    maxWidth: 640,
    minWidth: 380,
    flexShrink: 0,
    overflow: "hidden",
    paddingHorizontal: 56,
    paddingTop: 34,
    paddingBottom: 28,
    justifyContent: "space-between",
  },
  glow: { position: "absolute", borderRadius: 999, backgroundColor: "#FFFFFF" },
  glowTop: { width: 460, height: 460, top: -160, right: -150, opacity: 0.08 },
  glowBottom: { width: 380, height: 380, bottom: -140, left: -120, opacity: 0.06 },
  top: { flexDirection: "row", alignItems: "center" },
  body: { flex: 1, justifyContent: "center", paddingVertical: 18 },
  // Figurine group sits between the highlights and the footer. It is the first
  // element to give up height on short screens so the copy never collides.
  artWrap: {
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: 300,
    minHeight: 96,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  art: { width: "100%", height: "100%" },
  title: {
    flexShrink: 0,
    fontSize: 44,
    lineHeight: 52,
    fontFamily: "Inter_700Bold",
    letterSpacing: -1.4,
    color: "#FFFFFF",
  },
  subtitle: {
    flexShrink: 0,
    fontSize: 16,
    lineHeight: 26,
    fontFamily: "Inter_400Regular",
    color: "rgba(255,255,255,0.78)",
    marginTop: 16,
    maxWidth: 400,
  },
  highlights: { flexShrink: 0, marginTop: 28, gap: 14 },
  highlightRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  highlightIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  highlightText: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_500Medium",
    color: "rgba(255,255,255,0.92)",
  },
  footer: {
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
    color: "rgba(255,255,255,0.6)",
  },
});
