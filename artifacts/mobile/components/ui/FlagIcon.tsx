import React from "react";
import { Image, StyleSheet, View } from "react-native";

/**
 * Renders a language flag from bundled PNG assets.
 * Emoji flags render as placeholder boxes on Windows/Linux browsers, so the
 * pickers use these images instead of regional-indicator emoji.
 */
const FLAG_SOURCES: Record<string, number> = {
  en: require("@/assets/flags/en.png"),
  sw: require("@/assets/flags/sw.png"),
  fr: require("@/assets/flags/fr.png"),
  es: require("@/assets/flags/es.png"),
  ar: require("@/assets/flags/ar.png"),
  zh: require("@/assets/flags/zh.png"),
  am: require("@/assets/flags/am.png"),
  rw: require("@/assets/flags/rw.png"),
  lg: require("@/assets/flags/lg.png"),
  hi: require("@/assets/flags/hi.png"),
  bn: require("@/assets/flags/bn.png"),
  pt: require("@/assets/flags/pt.png"),
  ru: require("@/assets/flags/ru.png"),
  ja: require("@/assets/flags/ja.png"),
  de: require("@/assets/flags/de.png"),
  id: require("@/assets/flags/id.png"),
  ur: require("@/assets/flags/ur.png"),
};

export default function FlagIcon({ code, size = 22 }: { code?: string; size?: number }) {
  const source = code ? FLAG_SOURCES[code] : undefined;
  if (!source) return null;
  return (
    <View style={[styles.frame, { width: size, height: Math.round(size * 0.72), borderRadius: Math.max(3, Math.round(size * 0.16)) }]}>
      <Image source={source} style={styles.image} resizeMode="cover" />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(0,0,0,0.12)",
  },
  image: { width: "100%", height: "100%" },
});
