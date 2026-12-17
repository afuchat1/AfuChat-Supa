import type { ImageSourcePropType } from "react-native";

/**
 * Avatar art registry.
 *
 * Characters and clothing are rendered 3D art (glossy animated-film figures,
 * the same look as the welcome illustrations), stored as transparent PNGs so a
 * character can be dressed by stacking layers on one square canvas.
 *
 * `box` is the measured alpha bounding box of each PNG as a fraction of its
 * canvas (left, top, width, height). The renderer uses it to place head and
 * accessory layers exactly on the figure instead of trusting the padding the
 * image happens to have.
 */

export type ArtBox = { l: number; t: number; bw: number; bh: number };

export type Art = { src: ImageSourcePropType; box: ArtBox };

export const CHARACTER_ART: Record<string, Art> = {
  kofi: {
    src: require("@/assets/avatar/kofi.png"),
    box: { l: 0.3594, t: 0.0381, bw: 0.2803, bh: 0.9238 },
  },
  nova: {
    src: require("@/assets/avatar/nova.png"),
    box: { l: 0.3535, t: 0.0479, bw: 0.293, bh: 0.9111 },
  },
  kairo: {
    src: require("@/assets/avatar/kairo.png"),
    box: { l: 0.3018, t: 0.0127, bw: 0.3955, bh: 0.9727 },
  },
  sable: {
    src: require("@/assets/avatar/sable.png"),
    box: { l: 0.3711, t: 0.0254, bw: 0.2578, bh: 0.9463 },
  },
  aurum: {
    src: require("@/assets/avatar/aurum.png"),
    box: { l: 0.3477, t: 0.0479, bw: 0.3047, bh: 0.9053 },
  },
  obsidian: {
    src: require("@/assets/avatar/obsidian.png"),
    box: { l: 0.3438, t: 0.0527, bw: 0.3105, bh: 0.9033 },
  },
};

export const WEARABLE_ART: Record<string, Art> = {
  "street-set": {
    src: require("@/assets/avatar/street-set.png"),
    box: { l: 0.2549, t: 0.2627, bw: 0.4902, bh: 0.4697 },
  },
  "tailored-suit": {
    src: require("@/assets/avatar/tailored-suit.png"),
    box: { l: 0.1436, t: 0.1172, bw: 0.7119, bh: 0.7686 },
  },
  "royal-robe": {
    src: require("@/assets/avatar/royal-robe.png"),
    box: { l: 0.1465, t: 0.0459, bw: 0.7041, bh: 0.9092 },
  },
  snapback: {
    src: require("@/assets/avatar/snapback.png"),
    box: { l: 0.207, t: 0.2383, bw: 0.5869, bh: 0.4697 },
  },
  "halo-visor": {
    src: require("@/assets/avatar/halo-visor.png"),
    box: { l: 0.3154, t: 0.1699, bw: 0.3691, bh: 0.2607 },
  },
  "crown-of-afu": {
    src: require("@/assets/avatar/crown-of-afu.png"),
    box: { l: 0.1104, t: 0.2207, bw: 0.7764, bh: 0.5645 },
  },
  "gold-chain": {
    src: require("@/assets/avatar/gold-chain.png"),
    box: { l: 0.2666, t: 0.2646, bw: 0.4658, bh: 0.4043 },
  },
  "neon-shades": {
    src: require("@/assets/avatar/neon-shades.png"),
    box: { l: 0.2832, t: 0.1689, bw: 0.4346, bh: 0.1455 },
  },
  "diamond-chain": {
    src: require("@/assets/avatar/diamond-chain.png"),
    box: { l: 0.1758, t: 0.1465, bw: 0.6494, bh: 0.7051 },
  },
};

/**
 * Where a layer belongs on the figure, in fractions of the character's own
 * height: `width` is the layer's on-body width, `top` is how far below the top of
 * the head its top edge sits (negative = above the head).
 *
 * `street-set` is drawn full-canvas: it was rendered on the same framing as the
 * characters, so it already lines up. The two outfits rendered larger than the
 * body (and the head pieces, which the model drew at product-shot scale) get an
 * entry here so they land on the figure instead of swallowing it.
 */
export type WearableFit = { top: number; width: number };

export const WEARABLE_FIT: Record<string, WearableFit> = {
  snapback: { top: -0.022, width: 0.185 },
  "halo-visor": { top: 0.018, width: 0.2 },
  "crown-of-afu": { top: -0.095, width: 0.165 },
  "gold-chain": { top: 0.142, width: 0.175 },
  "neon-shades": { top: 0.095, width: 0.15 },
  "diamond-chain": { top: 0.142, width: 0.175 },
  "tailored-suit": { top: 0.243, width: 0.46 },
  "royal-robe": { top: 0.243, width: 0.5 },
};
