import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLanguage } from "@/context/LanguageContext";
import { useTheme } from "@/hooks/useTheme";
import { getSessionEndReason, type SessionEndReason } from "@/lib/sessionEndReason";

/**
 * Tells the user why they are back on the sign-in screen.
 *
 * A session only ends on its own when the server refused the stored
 * credentials, so there is always something concrete to say. Rendering nothing
 * when there is no recorded reason keeps a normal visit to this screen clean.
 */
export default function SessionEndedNotice() {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const [reason, setReason] = useState<SessionEndReason | null>(null);

  useEffect(() => {
    setReason(getSessionEndReason());
  }, []);

  if (!reason) return null;

  const message =
    reason === "revoked"
      ? t("You were signed out elsewhere. Please sign in again.")
      : t("Your session expired. Please sign in again.");

  return (
    <View
      style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.border }]}
      accessibilityRole="alert"
    >
      <Ionicons name="information-circle-outline" size={17} color={colors.textSecondary} />
      <Text style={[styles.text, { color: colors.textSecondary }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 18,
  },
  text: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    lineHeight: 17,
  },
});
