import React from "react";
import { View } from "react-native";
import { LinearGradient } from "@/components/ui/SafeGradient";
import {
  AvatarCharacter,
  AvatarWearable,
  characterPalette,
  wearablePalette,
} from "@/lib/avatarStudio";

/**
 * Collectible figurine avatar — a glossy vinyl 3D-style character rendered from
 * plain views and gradients (no 3D runtime needed). Every colour comes from the
 * character's palette and the clothing the user is wearing, so the same figure
 * looks different for each character and outfit.
 */

type Props = {
  character?: AvatarCharacter | null;
  head?: AvatarWearable | null;
  outfit?: AvatarWearable | null;
  accessory?: AvatarWearable | null;
  size?: number;
  dimmed?: boolean;
};

/** Lighten (positive) or darken (negative) a hex colour by a 0–1 amount. */
function shade(hex: string, amount: number): string {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return hex;
  const num = parseInt(full, 16);
  const target = amount < 0 ? 0 : 255;
  const p = Math.min(Math.abs(amount), 1);
  const mix = (channel: number) => Math.round((target - channel) * p + channel);
  const r = mix((num >> 16) & 255);
  const g = mix((num >> 8) & 255);
  const b = mix(num & 255);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

export function AvatarFigure({
  character,
  head,
  outfit,
  accessory,
  size = 200,
  dimmed = false,
}: Props) {
  const u = size / 100;
  const skin = characterPalette(character);
  const wear = outfit ? wearablePalette(outfit) : null;
  const headWear = head ? wearablePalette(head) : null;
  const acc = accessory ? wearablePalette(accessory) : null;

  const torsoBase = wear?.primary ?? skin.suit;
  const armBase = wear ? shade(wear.primary, -0.12) : skin.suit;

  const eyeColor = "#14141A";

  const box = (top: number, left: number, width: number, height: number): any => ({
    position: "absolute",
    top: top * u,
    left: left * u,
    width: width * u,
    height: height * u,
  });

  return (
    <View style={{ width: size, height: size, opacity: dimmed ? 0.5 : 1 }}>
      {/* Ambient glow behind the figure */}
      <View
        style={[
          box(6, 10, 80, 80),
          { borderRadius: 40 * u, backgroundColor: skin.accent, opacity: 0.12 },
        ]}
      />

      {/* Pedestal */}
      <View
        style={[
          box(86, 17, 66, 11),
          { borderRadius: 6 * u, backgroundColor: "rgba(0,0,0,0.18)" },
        ]}
      />
      <LinearGradient
        colors={[skin.metal, shade(skin.metal, -0.5)]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={[
          box(82, 21, 58, 8),
          { borderRadius: 4 * u, borderWidth: 0.5, borderColor: "rgba(255,255,255,0.55)" },
        ]}
      />
      <View
        style={[
          box(81.4, 21, 58, 3),
          { borderRadius: 2 * u, backgroundColor: shade(skin.metal, 0.35), opacity: 0.9 },
        ]}
      />

      {/* Legs and shoes */}
      <View style={[box(60, 38, 9, 23), { borderRadius: 4.5 * u, backgroundColor: shade(torsoBase, -0.35) }]} />
      <View style={[box(60, 53, 9, 23), { borderRadius: 4.5 * u, backgroundColor: shade(torsoBase, -0.45) }]} />
      <View style={[box(80, 34.5, 15, 5), { borderRadius: 2.5 * u, backgroundColor: "#121218" }]} />
      <View style={[box(80, 50.5, 15, 5), { borderRadius: 2.5 * u, backgroundColor: "#0C0C11" }]} />

      {/* Arms */}
      <LinearGradient
        colors={[shade(armBase, 0.18), armBase]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          box(38, 28.5, 8, 26),
          { borderRadius: 4 * u, transform: [{ rotate: "-7deg" }] },
        ]}
      />
      <LinearGradient
        colors={[shade(armBase, 0.18), shade(armBase, -0.08)]}
        start={{ x: 1, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={[
          box(38, 63.5, 8, 26),
          { borderRadius: 4 * u, transform: [{ rotate: "7deg" }] },
        ]}
      />
      {/* Hands */}
      <View style={[box(62, 28.5, 7, 7), { borderRadius: 3.5 * u, backgroundColor: skin.skin }]} />
      <View style={[box(62, 64.5, 7, 7), { borderRadius: 3.5 * u, backgroundColor: shade(skin.skin, -0.08) }]} />

      {/* Torso */}
      <LinearGradient
        colors={[shade(torsoBase, 0.26), torsoBase, shade(torsoBase, -0.22)]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={[
          box(35, 33, 34, 30),
          { borderRadius: 11 * u, borderWidth: 0.6, borderColor: "rgba(255,255,255,0.18)" },
        ]}
      />

      {/* ── Outfit detailing ─────────────────────────────────────────────── */}
      {wear && outfit?.style === "street" && (
        <>
          <View
            style={[
              box(29.5, 34, 32, 13),
              { borderRadius: 8 * u, backgroundColor: shade(wear.primary, 0.12) },
            ]}
          />
          <View style={[box(38, 46, 1.4, 7), { borderRadius: 1 * u, backgroundColor: wear.secondary }]} />
          <View style={[box(38, 52.6, 1.4, 7), { borderRadius: 1 * u, backgroundColor: wear.secondary }]} />
          <View style={[box(50, 34, 32, 1.4), { borderRadius: 1 * u, backgroundColor: wear.secondary, opacity: 0.5 }]} />
        </>
      )}
      {wear && outfit?.style === "suit" && (
        <>
          <View
            style={[
              box(34, 42.6, 6, 16),
              {
                borderRadius: 2 * u,
                backgroundColor: wear.secondary,
                transform: [{ rotate: "16deg" }],
              },
            ]}
          />
          <View
            style={[
              box(34, 51.4, 6, 16),
              {
                borderRadius: 2 * u,
                backgroundColor: shade(wear.secondary, -0.1),
                transform: [{ rotate: "-16deg" }],
              },
            ]}
          />
          <View style={[box(36, 49, 2.6, 13), { borderRadius: 1 * u, backgroundColor: wear.metal }]} />
          <View style={[box(49, 33, 34, 1.2), { borderRadius: 1 * u, backgroundColor: wear.metal, opacity: 0.85 }]} />
        </>
      )}
      {wear && outfit?.style === "robe" && (
        <>
          <View
            style={[
              box(32, 30, 40, 18),
              { borderRadius: 10 * u, backgroundColor: shade(wear.primary, 0.08) },
            ]}
          />
          <View style={[box(47, 33, 34, 1.6), { borderRadius: 1 * u, backgroundColor: wear.metal }]} />
          <View style={[box(36, 49.6, 1.6, 20), { borderRadius: 1 * u, backgroundColor: wear.metal, opacity: 0.8 }]} />
          <View style={[box(60, 33, 34, 1.6), { borderRadius: 1 * u, backgroundColor: wear.metal, opacity: 0.7 }]} />
        </>
      )}

      {/* Neck */}
      <View style={[box(29, 46, 8, 9), { borderRadius: 3 * u, backgroundColor: shade(skin.skin, -0.15) }]} />

      {/* Head */}
      <LinearGradient
        colors={[shade(skin.skin, 0.22), skin.skin, shade(skin.skin, -0.2)]}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={[
          box(9, 37, 26, 26),
          { borderRadius: 13 * u, borderWidth: 0.6, borderColor: "rgba(255,255,255,0.22)" },
        ]}
      />
      <View style={[box(20, 35, 3.4, 3.4), { borderRadius: 1.7 * u, backgroundColor: shade(skin.skin, -0.15) }]} />
      <View style={[box(20, 61.6, 3.4, 3.4), { borderRadius: 1.7 * u, backgroundColor: shade(skin.skin, -0.15) }]} />

      {/* Hair */}
      <View
        style={[
          box(7.5, 36.2, 27.6, 13),
          {
            borderTopLeftRadius: 14 * u,
            borderTopRightRadius: 14 * u,
            borderBottomLeftRadius: 4 * u,
            borderBottomRightRadius: 4 * u,
            backgroundColor: skin.hair,
          },
        ]}
      />
      <View
        style={[
          box(10, 40, 9, 4),
          { borderRadius: 3 * u, backgroundColor: "rgba(255,255,255,0.16)", transform: [{ rotate: "-18deg" }] },
        ]}
      />

      {/* Eyes and smile */}
      {accessory?.style !== "shades" && head?.style !== "visor" && (
        <>
          <View style={[box(21.4, 44.4, 3, 3), { borderRadius: 1.5 * u, backgroundColor: eyeColor }]} />
          <View style={[box(21.4, 52.6, 3, 3), { borderRadius: 1.5 * u, backgroundColor: eyeColor }]} />
        </>
      )}
      <View
        style={[
          box(27.6, 47, 6, 1.6),
          { borderRadius: 1 * u, backgroundColor: "rgba(20,20,26,0.5)" },
        ]}
      />

      {/* Head gloss */}
      <View
        style={[
          box(12.5, 40.5, 9, 6),
          {
            borderRadius: 4 * u,
            backgroundColor: "rgba(255,255,255,0.22)",
            transform: [{ rotate: "-22deg" }],
          },
        ]}
      />

      {/* ── Headwear ─────────────────────────────────────────────────────── */}
      {headWear && head?.style === "cap" && (
        <>
          <LinearGradient
            colors={[shade(headWear.primary, 0.2), headWear.primary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={[
              box(4.5, 35, 30, 12),
              { borderTopLeftRadius: 12 * u, borderTopRightRadius: 12 * u, borderRadius: 6 * u },
            ]}
          />
          <View
            style={[
              box(14.5, 32, 36, 4.2),
              { borderRadius: 2 * u, backgroundColor: shade(headWear.primary, -0.2) },
            ]}
          />
          <View style={[box(9, 48.5, 4.4, 4.4), { borderRadius: 2.2 * u, backgroundColor: headWear.secondary }]} />
        </>
      )}
      {headWear && head?.style === "visor" && (
        <>
          <View
            style={[
              box(19, 36.5, 27, 7),
              {
                borderRadius: 3.5 * u,
                backgroundColor: headWear.primary,
                borderWidth: 1,
                borderColor: headWear.secondary,
                opacity: 0.92,
              },
            ]}
          />
          <View
            style={[
              box(20.6, 39, 9, 2),
              { borderRadius: 1 * u, backgroundColor: headWear.secondary, opacity: 0.75 },
            ]}
          />
          <View
            style={[
              box(0.5, 32, 36, 9),
              {
                borderRadius: 18 * u,
                borderWidth: 2,
                borderColor: headWear.secondary,
                backgroundColor: "transparent",
                opacity: 0.9,
              },
            ]}
          />
        </>
      )}
      {headWear && head?.style === "crown" && (
        <>
          <LinearGradient
            colors={[shade(headWear.metal, 0.35), headWear.primary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={[box(7.5, 37.5, 25, 5.5), { borderRadius: 2 * u }]}
          />
          {[39.5, 47.5, 55.5].map((left, index) => (
            <View
              key={left}
              style={[
                box(index === 1 ? 1.5 : 3.5, left, 5, 5),
                {
                  backgroundColor: headWear.metal,
                  transform: [{ rotate: "45deg" }],
                  borderRadius: 1 * u,
                },
              ]}
            />
          ))}
          <View style={[box(10, 48.8, 3, 3), { borderRadius: 1.5 * u, backgroundColor: headWear.secondary }]} />
        </>
      )}

      {/* ── Accessories ──────────────────────────────────────────────────── */}
      {acc && accessory?.style === "chain" && (
        <>
          {[
            [40.5, 43.4],
            [42.6, 46.4],
            [44, 49.4],
            [42.6, 52.4],
            [40.5, 55.4],
          ].map(([top, left]) => (
            <View
              key={`${top}-${left}`}
              style={[
                box(top, left, 2.6, 2.6),
                { borderRadius: 1.3 * u, backgroundColor: acc.metal },
              ]}
            />
          ))}
          <View
            style={[
              box(44.6, 48.4, 3.4, 3.4),
              { borderRadius: 1.7 * u, backgroundColor: acc.primary, borderWidth: 0.6, borderColor: acc.metal },
            ]}
          />
        </>
      )}
      {acc && accessory?.style === "shades" && (
        <>
          <View
            style={[
              box(20.4, 40, 8.6, 6.4),
              { borderRadius: 3 * u, backgroundColor: acc.primary, borderWidth: 0.8, borderColor: acc.metal },
            ]}
          />
          <View
            style={[
              box(20.4, 51.4, 8.6, 6.4),
              { borderRadius: 3 * u, backgroundColor: acc.primary, borderWidth: 0.8, borderColor: acc.metal },
            ]}
          />
          <View style={[box(22.6, 48.6, 1.6, 1.6), { borderRadius: 0.8 * u, backgroundColor: acc.metal }]} />
          <View
            style={[
              box(21.6, 41.4, 4, 1.4),
              { borderRadius: 0.7 * u, backgroundColor: acc.secondary, opacity: 0.85 },
            ]}
          />
          <View
            style={[
              box(21.6, 52.8, 4, 1.4),
              { borderRadius: 0.7 * u, backgroundColor: acc.secondary, opacity: 0.85 },
            ]}
          />
        </>
      )}
    </View>
  );
}

export default AvatarFigure;
