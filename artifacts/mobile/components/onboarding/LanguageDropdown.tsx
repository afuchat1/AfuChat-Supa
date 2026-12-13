import React, { useEffect, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import FlagIcon from "@/components/ui/FlagIcon";
import { DESKTOP_CARD_SHADOW } from "@/constants/desktopCardShadow";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLanguage } from "@/context/LanguageContext";
import { useTheme } from "@/hooks/useTheme";

import type { LanguageOption } from "@/lib/languageOptions";

export type { LanguageOption };

type LanguageDropdownProps = {
  options: LanguageOption[];
  value: string;
  onChange: (code: string) => void;
  /** Language matching the detected country, marked in the list. */
  suggestedCode?: string | null;
  /** Detected country name, shown as context inside the open list. */
  detectedCountry?: string | null;
  /** Small pill trigger for headers and auth screens. */
  compact?: boolean;
};

export default function LanguageDropdown({
  options,
  value,
  onChange,
  suggestedCode,
  detectedCountry,
  compact = false,
}: LanguageDropdownProps) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  // Wide desktop web: open the list as a centred dialog with safe padding
  // instead of a sheet pinned to the bottom edge.
  const centeredSheet = Platform.OS === "web" && screenWidth >= 1024;
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.code === value) ?? options[0];

  // Web: the language list gets a visible, themed scrollbar so it reads as
  // scrollable. Native uses the platform indicator below.
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const id = "afu-language-scrollbar";
    document.getElementById(id)?.remove();
    const tag = document.createElement("style");
    tag.id = id;
    tag.textContent = `
      [data-afu-scroll="languages"] { scrollbar-width: thin; scrollbar-color: ${colors.textMuted} transparent; }
      [data-afu-scroll="languages"]::-webkit-scrollbar { width: 8px; }
      [data-afu-scroll="languages"]::-webkit-scrollbar-track { background: transparent; }
      [data-afu-scroll="languages"]::-webkit-scrollbar-thumb {
        background: ${colors.textMuted}80;
        border-radius: 999px;
      }
    `;
    document.head.appendChild(tag);
    return () => tag.remove();
  }, [colors.textMuted]);

  function chooseLanguage(code: string) {
    setOpen(false);
    if (code !== value) onChange(code);
  }

  return (
    <View style={[styles.wrapper, compact && styles.wrapperCompact]}>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={current?.name}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [
          styles.trigger,
          compact && styles.triggerCompact,
          { backgroundColor: colors.surface },
          compact && { borderColor: colors.border },
          pressed && styles.pressed,
        ]}
      >
        <View style={[styles.flagBubble, compact && styles.flagBubbleCompact, { backgroundColor: compact ? "transparent" : colors.inputBg }]}>
          <FlagIcon code={current?.code} size={compact ? 18 : 22} />
        </View>
        {!compact && (
          <>
            <Text
              style={[styles.triggerLabel, { color: colors.text }]}
              numberOfLines={1}
            >
              {current?.name}
            </Text>
            <Ionicons name="chevron-down" size={20} color={colors.textSecondary} />
          </>
        )}
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
        statusBarTranslucent
      >
        <View
          style={[
            styles.modalRoot,
            compact && styles.modalRootCompact,
            centeredSheet && styles.modalRootCentered,
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
            accessibilityRole="button"
            accessibilityLabel={t("Close")}
          />

          <View
            style={[
              styles.panel,
              compact && styles.panelCompact,
              centeredSheet && styles.panelCentered,
              {
                backgroundColor: colors.surface,
                maxHeight: Math.round(screenHeight * (centeredSheet ? 0.78 : 0.72)),
                paddingBottom: compact ? 8 : centeredSheet ? 12 : Math.max(insets.bottom, 14),
              },
            ]}
          >
            <View style={[styles.panelHeader, { borderBottomColor: colors.backgroundTertiary }]}>
              <View style={styles.panelTitles}>
                <Text style={[styles.panelTitle, { color: colors.text }]}>
                  {t("Select language")}
                </Text>
                {detectedCountry ? (
                  <Text style={[styles.panelSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                    {`${t("Detected in")} ${detectedCountry}`}
                  </Text>
                ) : null}
              </View>
              <Pressable
                onPress={() => setOpen(false)}
                accessibilityRole="button"
                accessibilityLabel={t("Close")}
                hitSlop={12}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator
              persistentScrollbar
              {...({ dataSet: { "afu-scroll": "languages" } } as any)}
              contentContainerStyle={styles.list}
            >
              {options.map((option) => {
                const isSelected = option.code === value;
                const isSuggested = !isSelected && option.code === suggestedCode;
                return (
                  <Pressable
                    key={option.code}
                    onPress={() => chooseLanguage(option.code)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isSelected }}
                    style={({ pressed }) => [
                      styles.row,
                      isSelected && { backgroundColor: colors.inputBg },
                      pressed && styles.pressed,
                    ]}
                  >
                    <FlagIcon code={option.code} size={21} />
                    <Text
                      style={[
                        styles.rowLabel,
                        { color: isSelected ? colors.accent : colors.text },
                      ]}
                      numberOfLines={1}
                    >
                      {option.name}
                    </Text>
                    {isSuggested ? (
                      <View style={[styles.suggestedChip, { backgroundColor: colors.backgroundTertiary }]}>
                        <Text style={[styles.suggestedText, { color: colors.textSecondary }]}>
                          {t("Suggested")}
                        </Text>
                      </View>
                    ) : null}
                    {isSelected ? (
                      <Ionicons name="checkmark-circle" size={20} color={colors.accent} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { width: "100%", maxWidth: 560, alignSelf: "center" },
  wrapperCompact: { width: "auto", maxWidth: 220, alignSelf: "flex-end" },
  trigger: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 9,
    paddingRight: 16,
    borderRadius: 999,
    ...Platform.select({
      ios: { shadowColor: "#000000", shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
      android: { elevation: 4 },
      web: { boxShadow: "0 6px 18px rgba(0,0,0,0.16)" } as any,
    }),
  },
  // Icon-only round button used on the auth screens' headers.
  triggerCompact: {
    width: 44,
    height: 44,
    minHeight: 44,
    borderRadius: 22,
    gap: 0,
    paddingLeft: 0,
    paddingRight: 0,
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "transparent",
  },
  pressed: { opacity: 0.82 },
  flagBubble: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  flagBubbleCompact: { width: 32, height: 32, borderRadius: 16 },
  triggerLabel: {
    flex: 1,
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  modalRootCompact: { justifyContent: "center", padding: 20 },
  modalRootCentered: { justifyContent: "center", paddingHorizontal: 40, paddingVertical: 48 },
  panelCentered: {
    ...DESKTOP_CARD_SHADOW,
    maxWidth: 480,
    borderRadius: 26,
    paddingTop: 6,
  },
  panelCompact: {
    maxWidth: 420,
    borderRadius: 22,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 4,
  },
  panel: {
    width: "100%",
    maxWidth: 560,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: 8,
    overflow: "hidden",
  },
  panelHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  panelTitles: { flex: 1, minWidth: 0 },
  panelTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  panelSubtitle: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  list: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 },
  row: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 10,
    borderRadius: 14,
  },
  rowLabel: { flex: 1, fontSize: 15, fontFamily: "Inter_500Medium" },
  suggestedChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  suggestedText: {
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
});
