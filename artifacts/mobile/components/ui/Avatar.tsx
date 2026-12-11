import React from "react";
import { Pressable, StyleSheet, Text, View, ViewStyle } from "react-native";
import { router } from "expo-router";
import { CachedImage } from "./CachedImage";
import { useAppAccent } from "@/context/AppAccentContext";
import { PremiumRing } from "./PremiumRing";
import { useStoryAvailability } from "@/lib/storyAvailabilityStore";

type Props = {
  uri?: string | null;
  name?: string;
  size?: number;
  style?: ViewStyle;
  online?: boolean;
  premium?: boolean;
  square?: boolean;
  userId?: string | null;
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

const VIEWED_STORY_RING = "#8E8E93";

export function Avatar({ uri, name, size = 44, style, online, premium, square, userId }: Props) {
  const { accent } = useAppAccent();
  const initials = getInitials(name);
  const bgColor = hashColor(name);
  const radius = square ? size * 0.2 : size / 2;

  // Premium rings remain separate from Prestige rank labels. User-provided IDs
  // continue to suppress the fallback ring as before.
  const showRing = !userId && !!premium;

  // Story ring: drawn inside the avatar bounds so no caller's layout shifts.
  // Organizations use square avatars and never post stories.
  const story = useStoryAvailability(userId);
  const showStoryRing = !!story && !square;
  const hasUnviewedStory = !!story && story.seenCount < story.storyCount;
  const storyRingWidth = Math.max(2, Math.min(3.5, size * 0.055));
  // babel-plugin-borderless-styles strips every border style from the build, so
  // the ring is a filled circle behind an inset avatar instead of a border.
  const storyRingColor = hasUnviewedStory ? accent : VIEWED_STORY_RING;
  const photoInset = showStoryRing ? storyRingWidth : 0;
  const photoSize = size - photoInset * 2;
  const photoRadius = showStoryRing ? photoSize / 2 : radius;

  const innerNode = (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {showStoryRing && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: size,
            height: size,
            borderRadius: radius,
            backgroundColor: storyRingColor,
          }}
        />
      )}
      {uri ? (
        <CachedImage
          uri={uri}
          cacheType="avatar"
          style={{ width: photoSize, height: photoSize, borderRadius: photoRadius }}
          contentFit="cover"
        />
      ) : (
        <View
          style={[
            styles.fallback,
            { width: photoSize, height: photoSize, borderRadius: photoRadius, backgroundColor: bgColor },
          ]}
        >
          <Text style={[styles.initials, { fontSize: photoSize * 0.38 }]}>{initials}</Text>
        </View>
      )}
      {online && (
        <View
          style={[
            styles.onlineDot,
            {
              backgroundColor: accent,
              width: size * 0.28,
              height: size * 0.28,
              borderRadius: size * 0.14,
              bottom: 0,
              right: 0,
            },
          ]}
        />
      )}
    </View>
  );

  const ring = 2.5;
  const gap = 2;
  const outerSize = size + (ring + gap) * 2;

  let content: React.ReactNode;
  if (showRing) {
    content = (
      <View style={[{ width: outerSize, height: outerSize }, style]}>
        <PremiumRing size={size} square={square} ringType="premium">
          {innerNode}
        </PremiumRing>
      </View>
    );
  } else {
    content = (
      <View style={[{ width: size, height: size }, style]}>
        {innerNode}
      </View>
    );
  }

  // While a story is still unviewed, the avatar is its own tap target: it opens
  // the story first, and the surrounding row keeps handling the profile once
  // everything has been seen.
  if (hasUnviewedStory && userId) {
    return (
      <Pressable
        onPress={(event) => {
          // Keep the surrounding row/card from also acting on this tap (web
          // bubbles the click up to the parent's handler).
          (event as any)?.stopPropagation?.();
          router.push({ pathname: "/stories/view", params: { userId } } as any);
        }}
        hitSlop={4}
      >
        {content}
      </Pressable>
    );
  }

  return <>{content}</>;
}

const styles = StyleSheet.create({
  fallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  initials: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
  },
  onlineDot: {
    position: "absolute",
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
});
