import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "@/components/ui/SafeGradient";
import { useLanguage } from "@/context/LanguageContext";
import Colors from "@/constants/colors";

type Props = {
  planLabel: string;
  onPress: () => void;
  colors: any;
};

/**
 * The member's active subscription, shown as a gold membership band. It is used
 * inside the docked favorite-song card and on its own when no song is saved.
 */
export function PremiumRow({ planLabel, onPress, colors }: Props) {
  const { t } = useLanguage();
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={t("profile.premium_active")}
    >
      <LinearGradient
        colors={["#FFDF8A", "#C8923A"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.icon}
      >
        <Ionicons name="diamond" size={14} color="#3A2606" />
      </LinearGradient>
      <View style={styles.text}>
        <Text style={[styles.label, { color: Colors.gold }]} numberOfLines={1}>
          {t("profile.premium_active").toUpperCase()}
        </Text>
        <Text style={[styles.plan, { color: colors.text }]} numberOfLines={1}>
          {planLabel}
        </Text>
      </View>
      <View style={[styles.chevron, { backgroundColor: Colors.gold + "1A" }]}>
        <Ionicons name="chevron-forward" size={13} color={Colors.gold} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 14, paddingVertical: 12 },
  icon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, minWidth: 0 },
  label: { fontSize: 10.5, fontFamily: "Inter_700Bold", letterSpacing: 0.8 },
  plan: { fontSize: 14.5, fontFamily: "Inter_600SemiBold", marginTop: 1 },
  chevron: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
