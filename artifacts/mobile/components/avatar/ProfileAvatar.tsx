import React from "react";
import { View } from "react-native";
import { LinearGradient } from "@/components/ui/SafeGradient";
import { Avatar } from "@/components/ui/Avatar";
import { AvatarFigure } from "@/components/avatar/AvatarFigure";
import { RARITY_COLORS, WornFigure, characterPalette } from "@/lib/avatarStudio";

/**
 * The profile picture. When the user is wearing a figurine, the figurine is the
 * picture — rendered on a tinted backdrop so it reads as a collectible portrait
 * instead of a photo. Users without one keep their normal photo/initials.
 */

/**
 * The figurine art is a full-body square. A profile picture shows the top of it:
 * PORTRAIT_WINDOW is the slice of the canvas kept (head + torso) and
 * PORTRAIT_OFFSET is how far the slice starts below the canvas top.
 */
const PORTRAIT_WINDOW = 0.46;
const PORTRAIT_OFFSET = 0.02;

type Props = {
  figure: WornFigure;
  uri?: string | null;
  name?: string;
  size?: number;
  userId?: string | null;
  square?: boolean;
  premium?: boolean;
};

export function ProfileAvatar({
  figure,
  uri,
  name,
  size = 80,
  userId,
  square,
  premium,
}: Props) {
  const { character, head, outfit, accessory } = figure;

  if (!character) {
    return (
      <Avatar
        uri={uri}
        name={name}
        size={size}
        userId={userId}
        square={square}
        premium={premium}
      />
    );
  }

  const palette = characterPalette(character);
  const rarity = RARITY_COLORS[character.rarity] ?? palette.accent;
  const radius = square ? size * 0.2 : size / 2;

  return (
    <View style={{ width: size, height: size, borderRadius: radius, overflow: "hidden" }}>
      <LinearGradient
        colors={[palette.accent + "3D", palette.metal + "14"]}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }}
      />
      {/* Portrait crop: the figurine art is full-body, so frame the head and torso. */}
      <View
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          alignItems: "center",
          overflow: "hidden",
        }}
      >
        <View
          style={{
            position: "absolute",
            top: -size * PORTRAIT_OFFSET,
            width: size / PORTRAIT_WINDOW,
            height: size / PORTRAIT_WINDOW,
          }}
        >
          <AvatarFigure
            character={character}
            head={head}
            outfit={outfit}
            accessory={accessory}
            size={Math.round(size / PORTRAIT_WINDOW)}
          />
        </View>
      </View>
      {/* The rarity line under the figure — the same colour the rank pill uses. */}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: Math.max(2, Math.round(size * 0.04)),
          backgroundColor: rarity,
          opacity: 0.55,
        }}
      />
    </View>
  );
}

export default ProfileAvatar;
