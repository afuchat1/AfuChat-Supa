import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/context/LanguageContext";
import { safeRouter } from "@/lib/navUtils";

/**
 * Right-hand pane of the desktop chats screen when no conversation is open.
 * Keeps the desktop layout calm and gives the list a clear call to action.
 */
export default function ChatsWelcomePane() {
  const { colors } = useTheme();
  const { t } = useLanguage();

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.iconWrap, { backgroundColor: colors.accent + "14" }]}>
        <Ionicons name="chatbubbles-outline" size={36} color={colors.accent} />
      </View>
      <Text style={[styles.title, { color: colors.text }]}>{t("Chats")}</Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {t("Select a chat to start messaging")}
      </Text>
      <TouchableOpacity
        onPress={() => safeRouter.push("/chat/new" as any)}
        activeOpacity={0.85}
        accessibilityRole="button"
        style={[styles.button, { backgroundColor: colors.accent }]}
      >
        <Ionicons name="create-outline" size={18} color="#fff" />
        <Text style={styles.buttonText}>{t("New chat")}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 32,
  },
  iconWrap: {
    width: 76,
    height: 76,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  title: { fontSize: 22, lineHeight: 28, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 320,
  },
  button: {
    marginTop: 10,
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    cursor: "pointer" as any,
  },
  buttonText: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
});
