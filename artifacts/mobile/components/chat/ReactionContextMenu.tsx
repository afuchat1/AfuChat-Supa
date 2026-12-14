import React from "react";
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useTheme } from "@/hooks/useTheme";

/**
 * Desktop/web menu shown when a reaction is right-clicked (or long-pressed).
 * It opens next to the pointer, flips to the left near the right edge and
 * stays on screen — the same anchoring the chat row and message menus use.
 * Its content is reaction-only: who reacted, never the message's actions.
 */

const MENU_WIDTH = 232;
const MENU_MAX_HEIGHT = 264;

export type ReactionMenuAnchor = { x: number; y: number };

export default function ReactionContextMenu({
  anchor,
  onClose,
  children,
}: {
  anchor: ReactionMenuAnchor | null;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();

  if (!anchor) return null;

  const opensLeft = anchor.x + 12 + MENU_WIDTH > width - 8;
  const left = opensLeft ? Math.max(8, anchor.x - MENU_WIDTH - 12) : anchor.x + 12;
  const top = Math.min(
    Math.max(8, anchor.y - 22),
    Math.max(8, height - MENU_MAX_HEIGHT - 8),
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[
            styles.card,
            { left, top, width: MENU_WIDTH, maxHeight: MENU_MAX_HEIGHT, backgroundColor: colors.cardSurface },
          ]}
          onPress={(event) => event.stopPropagation()}
        >
          <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
            {children}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  card: {
    position: "absolute",
    borderRadius: 14,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
});
