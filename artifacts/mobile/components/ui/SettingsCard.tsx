import React from "react";
import {
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  TouchableOpacity,
  View,
  ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLanguage } from "@/context/LanguageContext";
import type { useTheme } from "@/hooks/useTheme";

type Colors = ReturnType<typeof useTheme>["colors"];

/**
 * The rounded section card used by the settings screen. Shared so every screen
 * that groups rows reads as the same surface instead of re-styling its own.
 */
export function SettingsSection({
  title,
  children,
  colors,
  style,
  labelStyle,
}: {
  title?: string;
  children: React.ReactNode;
  colors: Colors;
  style?: StyleProp<ViewStyle>;
  labelStyle?: StyleProp<TextStyle>;
}) {
  const { t } = useLanguage();
  return (
    <View style={[ss.section, style]}>
      {title && (
        <Text style={[ss.sectionLabel, { color: colors.textMuted }, labelStyle]}>
          {t(title)}
        </Text>
      )}
      <View style={[ss.card, { backgroundColor: colors.cardSurface }]}>
        {children}
      </View>
    </View>
  );
}

export function SettingsRow({
  icon,
  label,
  sublabel,
  value,
  badge,
  onPress,
  last,
  colors,
  accent,
  danger,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  sublabel?: string;
  value?: string;
  badge?: string;
  onPress?: () => void;
  last?: boolean;
  colors: Colors;
  accent: string;
  danger?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <>
      <TouchableOpacity
        style={ss.row}
        onPress={onPress}
        activeOpacity={onPress ? 0.7 : 1}
        disabled={!onPress}
      >
        <View style={ss.iconWrap}>
          <Ionicons name={icon} size={22} color={danger ? "#FF3B30" : colors.text} />
        </View>
        <View style={ss.rowText}>
          <Text style={[ss.rowLabel, { color: colors.text }]}>{t(label)}</Text>
          {sublabel && (
            <Text style={[ss.rowSub, { color: colors.textMuted }]} numberOfLines={1}>
              {t(sublabel)}
            </Text>
          )}
        </View>
        {value && (
          <Text style={[ss.rowValue, { color: colors.textMuted }]}>{value}</Text>
        )}
        {badge && (
          <View style={[ss.badge, { backgroundColor: accent + "22" }]}>
            <Text style={[ss.badgeText, { color: accent }]}>{t(badge)}</Text>
          </View>
        )}
        {onPress && (
          <Ionicons
            name="chevron-forward"
            size={15}
            color={colors.textMuted}
            style={{ marginLeft: 2 }}
          />
        )}
      </TouchableOpacity>
      {!last && <View style={[ss.divider, { backgroundColor: colors.separator }]} />}
    </>
  );
}

const ss = StyleSheet.create({
  section: { marginBottom: 20 },
  sectionLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.6,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  card: { borderRadius: 18, overflow: "hidden" },

  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 13, gap: 12 },
  iconWrap: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1 },
  rowLabel: { fontSize: 15, fontFamily: "Inter_500Medium" },
  rowSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  rowValue: { fontSize: 13, fontFamily: "Inter_400Regular" },
  badge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  divider: { height: 0.5, marginHorizontal: 16 },
});
