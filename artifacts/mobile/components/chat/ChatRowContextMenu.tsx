import React from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/context/LanguageContext";

/**
 * Small dropdown shown when a chat row is right-clicked on desktop/web.
 * It opens next to the pointer with an arrow pointing back at the row, so the
 * actions are clearly attached to that one chat.
 */

const MENU_WIDTH = 188;
const MENU_HEIGHT = 148;
const ARROW_SIZE = 18;

export type ChatRowMenuAnchor = { x: number; y: number };

export default function ChatRowContextMenu({
  visible,
  anchor,
  archived,
  onClose,
  onSelect,
  onArchive,
  onDelete,
}: {
  visible: boolean;
  anchor: ChatRowMenuAnchor | null;
  archived: boolean;
  onClose: () => void;
  onSelect: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const { width, height } = useWindowDimensions();

  if (!visible || !anchor) return null;

  const opensLeft = anchor.x + 12 + MENU_WIDTH > width - 8;
  const left = opensLeft
    ? Math.max(8, anchor.x - MENU_WIDTH - 12)
    : anchor.x + 12;
  const top = Math.min(
    Math.max(8, anchor.y - 22),
    Math.max(8, height - MENU_HEIGHT - 8),
  );
  const arrowTop = Math.min(
    Math.max(4, anchor.y - top - ARROW_SIZE / 2),
    MENU_HEIGHT - ARROW_SIZE - 4,
  );

  const surface = colors.cardSurface;
  const item = (
    icon: keyof typeof Ionicons.glyphMap,
    label: string,
    onPress: () => void,
    tint?: string,
  ) => (
    <TouchableOpacity
      style={styles.item}
      activeOpacity={0.7}
      accessibilityRole="button"
      onPress={onPress}
    >
      <Ionicons name={icon} size={18} color={tint ?? colors.text} />
      <Text style={[styles.itemText, { color: tint ?? colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.card, { left, top, backgroundColor: surface }]}
          onPress={(event) => event.stopPropagation()}
        >
          <Ionicons
            name={opensLeft ? "caret-forward" : "caret-back"}
            size={ARROW_SIZE}
            color={colors.accent}
            style={[
              styles.arrow,
              { top: arrowTop },
              opensLeft ? { right: -ARROW_SIZE + 3 } : { left: -ARROW_SIZE + 3 },
            ]}
          />
          {item("checkmark-circle-outline", t("Select"), onSelect)}
          {item("archive-outline", archived ? t("Unarchive") : t("Archive"), onArchive)}
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          {item("trash-outline", t("Delete"), onDelete, "#FF3B30")}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  card: {
    position: "absolute",
    width: MENU_WIDTH,
    borderRadius: 14,
    paddingVertical: 6,
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  arrow: {
    position: "absolute",
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    height: 42,
  },
  itemText: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
    marginHorizontal: 10,
  },
});
