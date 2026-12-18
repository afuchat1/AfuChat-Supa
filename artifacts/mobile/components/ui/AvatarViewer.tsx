import React, { useEffect } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  Platform,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { OptimizedImage as Image } from "@/components/ui/OptimizedImage";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/hooks/useTheme";
import { ThemeProvider } from "@/context/ThemeContext";
import { LinearGradient } from "@/components/ui/SafeGradient";
import { AvatarFigure } from "@/components/avatar/AvatarFigure";
import { RARITY_COLORS, WornFigure, characterPalette } from "@/lib/avatarStudio";

type Props = {
  visible: boolean;
  uri?: string | null;
  name?: string;
  /** The figurine the profile is wearing — shown instead of the photo. */
  figure?: WornFigure | null;
  onClose: () => void;
};

function getInitials(name?: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

function hashColor(name?: string): string {
  const colors = [
    "#FF6B6B","#258FE5","#45B7D1","#96CEB4","#FFEAA7","#DDA0DD",
    "#98D8C8","#F7DC6F","#BB8FCE","#85C1E9","#82E0AA","#F0B27A",
  ];
  if (!name) return colors[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

/**
 * Full-screen avatar viewer. Tap anywhere outside the image (or hit the close
 * button) to dismiss. Image is sized to the smaller window dimension so it
 * stays square on every aspect ratio (mobile, tablet, desktop preview).
 */
function AvatarViewerContent({ visible, uri, name, figure, onClose }: Props) {
  const { colors, isDark } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const size = Math.min(width, height) - 48;
  const initials = getInitials(name);
  const fallbackBg = hashColor(name);
  const worn = figure?.character ?? null;
  const wornPalette = worn ? characterPalette(worn) : null;
  const wornRarity = worn ? RARITY_COLORS[worn.rarity] ?? wornPalette!.accent : null;


  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <StatusBar style={isDark ? "light" : "dark"} />
      <Pressable style={[styles.backdrop, { backgroundColor: colors.background }]} onPress={onClose}>
        <Pressable
          style={[styles.closeBtn, { top: insets.top + 12 }]}
          onPress={onClose}
          hitSlop={12}
        >
          <Ionicons name="close" size={28} color={colors.text} />
        </Pressable>

        {name ? (
          <View style={[styles.nameWrap, { top: insets.top + 16 }]}>
            <Text style={[styles.nameTxt, { color: colors.text }]} numberOfLines={1}>
              {name}
            </Text>
            {worn ? (
              <View style={styles.statusRow}>
                <View style={[styles.statusDot, { backgroundColor: wornRarity! }]} />
                <Text style={[styles.statusTxt, { color: wornRarity! }]} numberOfLines={1}>
                  {worn.status_label}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <Pressable onPress={(e) => e.stopPropagation()}>
          {worn && wornPalette ? (
            <View style={{ width: size, height: size, borderRadius: 16, overflow: "hidden" }}>
              <LinearGradient
                colors={[wornPalette.accent + "3D", wornPalette.metal + "14"]}
                start={{ x: 0.15, y: 0 }}
                end={{ x: 0.85, y: 1 }}
                style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }}
              />
              <View style={styles.figureWrap}>
                <AvatarFigure
                  character={figure?.character}
                  head={figure?.head}
                  outfit={figure?.outfit}
                  accessory={figure?.accessory}
                  size={Math.round(size * 0.82)}
                />
              </View>
            </View>
          ) : uri ? (
            <Image
              source={{ uri }}
              style={{
                width: size,
                height: size,
                borderRadius: 16,
                backgroundColor: colors.surface,
              }}
              contentFit="contain"
              cachePolicy="memory-disk"
              transition={0}
            />
          ) : (
            <View
              style={[
                styles.fallback,
                {
                  width: size,
                  height: size,
                  borderRadius: 16,
                  backgroundColor: fallbackBg,
                },
              ]}
            >
              <Text style={[styles.initials, { fontSize: size * 0.32 }]}>
                {initials}
              </Text>
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function AvatarViewer(props: Props) {
  return (
    <ThemeProvider forcedMode="dark">
      <AvatarViewerContent {...props} />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  closeBtn: {
    position: "absolute",
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  nameWrap: {
    position: "absolute",
    left: 16,
    right: 80,
    zIndex: 1,
  },
  nameTxt: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusTxt: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  figureWrap: {
    position: "absolute",
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  initials: {
    color: "#fff",
    fontFamily: "Inter_700Bold",
  },
});
