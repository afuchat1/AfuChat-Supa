import React from "react";
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import { FloatingGlassSurface } from "@/components/ui/FloatingNavSurface";
import { MusicBarRow, useGlobalMusicPlayer } from "@/components/GlobalMusicPlayer";

type AfuInputSurfaceProps = ViewProps & {
  variant?: "navigation" | "input";
  cornerRadius?: number;
  contentStyle?: StyleProp<ViewStyle>;
  /**
   * Stack the global music player row inside this same card, under the input
   * row, so the input and the player read as one bar instead of two.
   */
  attachMusic?: boolean;
};

const OUTER_STYLE_KEYS = new Set([
  "alignSelf",
  "bottom",
  "display",
  "end",
  "flex",
  "flexBasis",
  "flexGrow",
  "flexShrink",
  "height",
  "left",
  "margin",
  "marginBottom",
  "marginEnd",
  "marginHorizontal",
  "marginLeft",
  "marginRight",
  "marginStart",
  "marginTop",
  "marginVertical",
  "maxHeight",
  "maxWidth",
  "minHeight",
  "minWidth",
  "opacity",
  "position",
  "right",
  "start",
  "top",
  "transform",
  "width",
  "zIndex",
]);

function splitSurfaceStyle(style: StyleProp<ViewStyle>) {
  const flattened = (StyleSheet.flatten(style) ?? {}) as ViewStyle & Record<string, unknown>;
  const outer: ViewStyle = {};
  const content: ViewStyle = {};

  for (const [key, value] of Object.entries(flattened)) {
    if (key === "backgroundColor" || key.startsWith("border") || key.startsWith("shadow") || key === "elevation" || key === "boxShadow" || key === "overflow") {
      continue;
    }
    if (OUTER_STYLE_KEYS.has(key)) {
      (outer as Record<string, unknown>)[key] = value;
      continue;
    }
    (content as Record<string, unknown>)[key] = value;
  }

  return { outer, content };
}

export function AfuInputSurface({
  style,
  children,
  onLayout,
  variant = "input",
  cornerRadius,
  contentStyle,
  attachMusic = false,
  ...viewProps
}: AfuInputSurfaceProps) {
  const { outer, content } = splitSurfaceStyle(style);
  const { activeMusic } = useGlobalMusicPlayer();
  // Stacked only while a track is playing, so the bar keeps its normal shape
  // when there is no player to show.
  const stacked = attachMusic && !!activeMusic;
  // A stacked row grows the card, so a fixed height becomes a minimum.
  const sizedOuter: ViewStyle =
    stacked && outer.height !== undefined
      ? { ...outer, height: undefined, minHeight: Math.max(44, Number(outer.height) || 44) }
      : outer;
  const minHeight =
    typeof sizedOuter.minHeight === "number"
      ? Math.max(44, sizedOuter.minHeight)
      : sizedOuter.minHeight ?? 44;
  // Capsule radii only make sense for a single row.
  const resolvedRadius = stacked
    ? cornerRadius !== undefined && cornerRadius <= 32
      ? cornerRadius
      : 26
    : cornerRadius;

  return (
    <FloatingGlassSurface
      {...viewProps}
      fill={sizedOuter.height !== undefined}
      variant={variant}
      cornerRadius={resolvedRadius}
      style={[styles.surface, sizedOuter, { minHeight }]}
      contentStyle={stacked ? styles.stack : [styles.content, content, contentStyle]}
      onLayout={onLayout}
    >
      {stacked ? (
        <>
          <View style={[styles.content, content, contentStyle]}>{children}</View>
          <MusicBarRow />
        </>
      ) : (
        children
      )}
    </FloatingGlassSurface>
  );
}

const styles = StyleSheet.create({
  surface: {
    alignSelf: "stretch",
    minHeight: 44,
  },
  content: {
    width: "100%",
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 2,
    gap: 8,
  },
  /** Column layout for a card that stacks the input row and the player row. */
  stack: {
    width: "100%",
    flexDirection: "column",
    alignItems: "stretch",
    gap: 0,
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
});
