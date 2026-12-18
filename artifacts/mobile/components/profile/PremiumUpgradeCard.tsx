import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLanguage } from "@/context/LanguageContext";
import { useTheme } from "@/hooks/useTheme";
import Colors from "@/constants/colors";

type Props = {
  onPress: () => void;
  /** Drops the card's own edges so a parent card can dock it flush. */
  docked?: boolean;
};

/**
 * The upgrade call to action. It renders on its own, or docked under the
 * favorite song so both share one rounded card.
 */
export function PremiumUpgradeCard({ onPress, docked = false }: Props) {
  const { t } = useLanguage();
  const { isDark } = useTheme();
  return (
    <TouchableOpacity
      style={[
        styles.card,
        docked ? styles.docked : styles.standalone,
        { backgroundColor: isDark ? "#0f1923" : "#1A1208", borderColor: Colors.gold + "33" },
      ]}
      onPress={onPress}
      activeOpacity={0.88}
      accessibilityRole="button"
      accessibilityLabel={t("profile.upgrade_to_premium")}
    >
      <View style={[styles.iconWrap, { backgroundColor: "#FFD60A18" }]}>
        <Ionicons name="diamond" size={20} color="#FFD60A" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{t("profile.upgrade_to_premium")}</Text>
        <Text style={styles.sub}>{t("profile.verified_perks")}</Text>
      </View>
      <View style={[styles.chip, { backgroundColor: "#FFD60A22" }]}>
        <Text style={styles.chipText}>{t("profile.upgrade")}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, flexDirection: "row", alignItems: "center", gap: 13, overflow: "hidden" },
  standalone: { marginTop: 14, marginHorizontal: 14, borderRadius: 16, borderWidth: 0.5 },
  docked: { borderRadius: 0 },
  iconWrap: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  title: { color: "#FFD60A", fontSize: 15, fontFamily: "Inter_700Bold" },
  sub: { color: "rgba(255,255,255,0.45)", fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  chipText: { color: "#FFD60A", fontSize: 12, fontFamily: "Inter_600SemiBold" },
});
