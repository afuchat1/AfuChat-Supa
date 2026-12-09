import React from "react";
import { Image, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/hooks/useTheme";
import { GlassBackButton } from "@/components/ui/GlassBackButton";
import AfuBrandLockup from "@/components/ui/AfuBrandLockup";

const GOOGLE_PLAY_URL = "https://play.google.com/store/apps/details?id=com.afuchat.mobile";
const GOOGLE_PLAY_LOGO = require("@/assets/images/Google_Play_logo.png");

type Props = {
  title: string;
  description?: string;
};

export function MobileOnlyView({ title, description }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const openGooglePlay = () => {
    Linking.openURL(GOOGLE_PLAY_URL).catch(() => {});
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <GlassBackButton onPress={() => router.back()} icon="chevron-back" />
        <Text style={[styles.headerTitle, { color: colors.text }]}>{title}</Text>
        <View style={{ width: 52 }} />
      </View>

      <View style={styles.body}>
        <AfuBrandLockup size={30} wordmarkColor={colors.text} gap={7} />
        <View style={[styles.iconWrap, { backgroundColor: "#258FE5" + "18" }]}>
          <Ionicons name="phone-portrait" size={56} color="#258FE5" />
        </View>
        <Text style={[styles.headline, { color: colors.text }]}>
          Get AfuChat on your phone
        </Text>
        <Text style={[styles.subtext, { color: colors.textSecondary }]}>
          {description ||
            `${title} is available on the AfuChat mobile app. Download AfuChat from Google Play to continue.`}
        </Text>

        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Download AfuChat on Google Play"
          onPress={openGooglePlay}
          style={({ pressed }) => [
            styles.downloadButton,
            { backgroundColor: "#258FE5", borderColor: "#258FE5" },
            pressed && styles.downloadButtonPressed,
          ]}
        >
          <Image source={GOOGLE_PLAY_LOGO} style={styles.googlePlayLogo} resizeMode="contain" />
          <View style={styles.downloadCopy}>
            <Text style={[styles.storeLabel, { color: "#FFFFFF" }]}>DOWNLOAD AFUCHAT</Text>
            <Text style={[styles.storeName, { color: "#FFFFFF" }]}>Google Play</Text>
          </View>
          <Ionicons name="open-outline" size={18} color={colors.textSecondary} />
        </Pressable>
        <Text style={[styles.availabilityNote, { color: colors.textMuted }]}>
          Desktop support is planned for a future update.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  headerTitle: {
    flex: 1,
    textAlign: "center",
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
  },
  body: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    gap: 16,
  },
  iconWrap: {
    width: 100,
    height: 100,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  headline: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    letterSpacing: -0.3,
  },
  subtext: {
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 22,
  },
  downloadButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    width: "100%",
    maxWidth: 320,
    minHeight: 76,
  },
  downloadButtonPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.98 }],
  },
  googlePlayLogo: {
    width: 52,
    height: 52,
  },
  downloadCopy: {
    flex: 1,
    gap: 3,
  },
  storeLabel: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.7,
  },
  storeName: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  availabilityNote: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 19,
  },
});
