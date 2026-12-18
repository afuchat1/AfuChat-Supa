import React from "react";
import { Image, Text, View } from "react-native";
import { LinearGradient } from "@/components/ui/SafeGradient";
import {
  CHARACTER_ART,
  WEARABLE_ART,
  WEARABLE_FIT,
  type Art,
  type ArtBox,
  type WearableFit,
} from "@/lib/avatarArt";
import { AvatarCharacter, AvatarWearable, characterPalette } from "@/lib/avatarStudio";

/**
 * Collectible figurine avatar.
 *
 * The figure is real 3D character art (glossy animated-film style, transparent
 * PNG). Clothing and accessories are separate layers on the same square canvas,
 * so dressing a character is a stack of images: outfit full-canvas, head and
 * accessory pieces placed on the body from each layer's measured alpha box.
 */

type Props = {
  character?: AvatarCharacter | null;
  head?: AvatarWearable | null;
  outfit?: AvatarWearable | null;
  accessory?: AvatarWearable | null;
  size?: number;
  dimmed?: boolean;
};

/** Place a head/accessory layer on the figure, in canvas pixels. */
function fitLayer(art: Art, fit: WearableFit, body: ArtBox, size: number) {
  const bodyHeight = body.bh; // fraction of the canvas
  const targetWidth = fit.width * bodyHeight;
  const scale = targetWidth / art.box.bw; // layer image width, fraction of canvas
  const top = body.t + fit.top * bodyHeight - art.box.t * scale;
  const left = 0.5 - art.box.l * scale - targetWidth / 2;
  return {
    position: "absolute" as const,
    left: left * size,
    top: top * size,
    width: scale * size,
    height: scale * size,
  };
}

function fullCanvas(size: number) {
  return {
    position: "absolute" as const,
    left: 0,
    top: 0,
    width: size,
    height: size,
  };
}

export function AvatarFigure({
  character,
  head,
  outfit,
  accessory,
  size = 200,
  dimmed = false,
}: Props) {
  const skin = characterPalette(character);
  const art = character ? CHARACTER_ART[character.slug] : undefined;
  const outfitArt = outfit ? WEARABLE_ART[outfit.slug] : undefined;
  const headArt = head ? WEARABLE_ART[head.slug] : undefined;
  const accessoryArt = accessory ? WEARABLE_ART[accessory.slug] : undefined;

  const outfitFit = outfit ? WEARABLE_FIT[outfit.slug] : undefined;
  const headFit = head ? WEARABLE_FIT[head.slug] : undefined;
  const accessoryFit = accessory ? WEARABLE_FIT[accessory.slug] : undefined;

  return (
    <View style={{ width: size, height: size, opacity: dimmed ? 0.45 : 1 }}>
      {/* Ambient glow so the figure sits in the same lit studio as the rest of the app */}
      <LinearGradient
        colors={[skin.accent + "33", skin.accent + "00"]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={{
          position: "absolute",
          left: size * 0.1,
          top: size * 0.06,
          width: size * 0.8,
          height: size * 0.8,
          borderRadius: size * 0.4,
        }}
      />

      {art ? (
        <Image source={art.src} style={fullCanvas(size)} resizeMode="contain" />
      ) : (
        <View
          style={[
            fullCanvas(size),
            { alignItems: "center", justifyContent: "center" },
          ]}
        >
          <View
            style={{
              width: size * 0.46,
              height: size * 0.46,
              borderRadius: size * 0.23,
              backgroundColor: skin.accent + "44",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: size * 0.2, fontWeight: "700", color: "#FFFFFF" }}>
              {(character?.name ?? "?").slice(0, 1)}
            </Text>
          </View>
        </View>
      )}

      {art && outfitArt ? (
        <Image
          source={outfitArt.src}
          style={outfitFit ? fitLayer(outfitArt, outfitFit, art.box, size) : fullCanvas(size)}
          resizeMode="contain"
        />
      ) : null}

      {art && headArt && headFit ? (
        <Image source={headArt.src} style={fitLayer(headArt, headFit, art.box, size)} resizeMode="contain" />
      ) : null}

      {art && accessoryArt && accessoryFit ? (
        <Image
          source={accessoryArt.src}
          style={fitLayer(accessoryArt, accessoryFit, art.box, size)}
          resizeMode="contain"
        />
      ) : null}
    </View>
  );
}

export default AvatarFigure;
