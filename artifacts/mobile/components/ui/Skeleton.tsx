import React, { useEffect, useRef, useState } from "react";
import { Animated, Dimensions, Platform, StyleSheet, View, ViewStyle } from "react-native";
import { useTheme } from "../../hooks/useTheme";
import { PROFILE_COVER_DISPLAY_HEIGHT } from "../../lib/profileCoverCrop";

type SkeletonProps = {
  width: number | string;
  height: number;
  borderRadius?: number;
  style?: ViewStyle;
  forceDark?: boolean;
};

// ── Opacity pulse via the built-in native-driver Animated API ────────────────
// Keep this component independent of Reanimated. Skeletons mount on nearly
// every loading path, so they must not be able to take down the app when the
// Reanimated/Worklets native runtime is unavailable or mismatched.
function SkeletonFallback({ width, height, borderRadius = 8, style, forceDark }: SkeletonProps) {
  const { isDark } = useTheme();
  const useDark = forceDark ?? isDark;
  const baseColor      = useDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.09)";
  const highlightColor = useDark ? "rgba(255,255,255,0.24)" : "rgba(0,0,0,0.15)";
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: Platform.OS !== "web" }),
        Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: Platform.OS !== "web" }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [pulse]);

  const op = pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] });

  return (
    <View style={[{ width: width as any, height, borderRadius, backgroundColor: baseColor, overflow: "hidden" }, style]}>
      <Animated.View
        style={{ position: "absolute", inset: 0, backgroundColor: highlightColor, opacity: op }}
      />
    </View>
  );
}

export function Skeleton(props: SkeletonProps) {
  return <SkeletonFallback {...props} />;
}

export function ChatRowSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[sk.row, { borderBottomColor: colors.border }]}>
      <Skeleton width={56} height={56} borderRadius={28} />
      <View style={sk.rowContent}>
        <View style={sk.rowTop}>
          <Skeleton width={160} height={18} />
          <Skeleton width={44} height={13} />
        </View>
        <Skeleton width={220} height={16} style={{ marginTop: 8 }} />
      </View>
    </View>
  );
}

export function ContactRowSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[sk.row, { borderBottomColor: colors.border }]}>
      <Skeleton width={44} height={44} borderRadius={22} />
      <View style={sk.rowContent}>
        <Skeleton width={120} height={14} />
        <Skeleton width={80} height={12} style={{ marginTop: 6 }} />
      </View>
    </View>
  );
}

export function PostSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[sk.postCard, { backgroundColor: colors.cardSurface }]}>
      <View style={sk.postHeader}>
        <Skeleton width={40} height={40} borderRadius={20} />
        <View style={{ marginLeft: 10, flex: 1, gap: 6 }}>
          <Skeleton width={130} height={13} borderRadius={6} />
          <Skeleton width={80} height={11} borderRadius={5} />
        </View>
      </View>
      <View style={{ paddingLeft: 50, gap: 6, marginTop: 10 }}>
        <Skeleton width="96%" height={13} borderRadius={5} />
        <Skeleton width="82%" height={13} borderRadius={5} />
        <Skeleton width="68%" height={13} borderRadius={5} />
      </View>
      <View style={{ paddingLeft: 50, marginTop: 8 }}>
        <Skeleton width="94%" height={140} borderRadius={10} />
      </View>
      <View style={[sk.postActions, { paddingLeft: 44 }]}>
        <Skeleton width={46} height={18} borderRadius={9} />
        <Skeleton width={46} height={18} borderRadius={9} />
        <Skeleton width={46} height={18} borderRadius={9} />
      </View>
    </View>
  );
}

export function ProfileSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: colors.background }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 16, paddingBottom: 14 }}>
        <Skeleton width={78} height={78} borderRadius={39} />
        <View style={{ flex: 1, flexDirection: "row", justifyContent: "space-around", marginLeft: 18 }}>
          {[["32", "48"], ["44", "64"], ["36", "56"]].map(([nw, lw], i) => (
            <View key={i} style={{ alignItems: "center", gap: 5 }}>
              <Skeleton width={Number(nw)} height={18} borderRadius={5} />
              <Skeleton width={Number(lw)} height={11} borderRadius={4} />
            </View>
          ))}
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginBottom: 7 }}>
        <Skeleton width={150} height={16} borderRadius={5} />
        <Skeleton width={40} height={16} borderRadius={8} />
      </View>
      <Skeleton width="88%" height={13} borderRadius={4} style={{ marginHorizontal: 16, marginBottom: 5 }} />
      <Skeleton width="65%" height={13} borderRadius={4} style={{ marginHorizontal: 16, marginBottom: 14 }} />
      <View style={{ flexDirection: "row", height: 44, borderTopWidth: 0.5, borderBottomWidth: 0.5, borderColor: colors.border }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
            <Skeleton width={22} height={22} borderRadius={4} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 2, marginTop: 2 }}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} width="32.5%" height={110} borderRadius={0} />
        ))}
      </View>
    </View>
  );
}

// ─── Public profile skeleton — mirrors ProfileScreen.tsx layout ──────────────
const SK_SW       = Dimensions.get("window").width;
const SK_AVATAR   = 80;
const SK_SHELL    = SK_AVATAR + 6;             // avatar shell incl. its border
const SK_NAV_BTN  = 40;                        // back / options controls
const SK_OVERHANG = SK_AVATAR / 2 + 4;         // avatar drop below the cover edge
const SK_STAT_H   = 50;                        // counters row straddling the seam
const SK_COVER_H  = PROFILE_COVER_DISPLAY_HEIGHT;
const SK_GRID_PAD = 12;
const SK_GRID_GAP = 8;
const SK_CELL     = Math.floor((SK_SW - SK_GRID_PAD * 2 - SK_GRID_GAP * 2) / 3);
const SK_CELL_H   = Math.round(SK_CELL * 1.28); // cards are taller than wide
const SK_TILE_W   = Math.floor((SK_SW - SK_GRID_PAD * 2 - 24 - 16) / 3);

export function ContactProfileSkeleton() {
  const { colors, isDark } = useTheme();
  const trendBorder = isDark ? "rgba(255,255,255,0.12)" : "rgba(57,52,163,0.22)";

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>

      {/* ── Cover with the floating controls and the avatar on its edge ── */}
      <View style={{ height: SK_COVER_H }}>
        <Skeleton width="100%" height={SK_COVER_H} borderRadius={0} />

        <View style={{
          position: "absolute", top: 12, left: 12, right: 12,
          flexDirection: "row", alignItems: "center", justifyContent: "space-between",
        }}>
          <Skeleton width={SK_NAV_BTN} height={SK_NAV_BTN} borderRadius={SK_NAV_BTN / 2} />
          <Skeleton width={SK_NAV_BTN} height={SK_NAV_BTN} borderRadius={SK_NAV_BTN / 2} />
        </View>

        <View style={{ position: "absolute", left: 14, bottom: -SK_OVERHANG }}>
          <Skeleton width={SK_SHELL} height={SK_SHELL} borderRadius={SK_SHELL / 2} />
        </View>

        {/* Counters share the avatar row and straddle the cover edge */}
        <View style={{
          position: "absolute", left: SK_SHELL + 14 + 12, right: 0,
          top: SK_COVER_H - SK_STAT_H / 2, height: SK_STAT_H,
          flexDirection: "row", alignItems: "center",
        }}>
          {[30, 34, 26].map((numW, i) => (
            <View key={i} style={{ flex: 1, alignItems: "center", gap: 3 }}>
              <Skeleton width={numW} height={20} borderRadius={5} />
              <Skeleton width={i === 0 ? 32 : 46} height={12} borderRadius={4} />
            </View>
          ))}
        </View>
      </View>

      {/* ── Identity band: name row, handle, bio, meta, actions ── */}
      <View style={{ paddingHorizontal: 14, paddingBottom: 12, gap: 8 }}>
        <View style={{ height: SK_OVERHANG }} />

        {/* Name, verified badge, mutual-avatar stack, gift + storefront chips */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Skeleton width={126} height={19} borderRadius={6} />
          <Skeleton width={16} height={16} borderRadius={8} />
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={{ marginLeft: i > 0 ? -7 : 0 }}>
                <Skeleton width={24} height={24} borderRadius={12} />
              </View>
            ))}
          </View>
          <Skeleton width={26} height={26} borderRadius={13} />
          <Skeleton width={26} height={26} borderRadius={13} />
        </View>

        {/* Handle */}
        <Skeleton width={78} height={12} borderRadius={4} />

        {/* Bio */}
        <View style={{ gap: 6, paddingTop: 2 }}>
          <Skeleton width="94%" height={13} borderRadius={4} />
          <Skeleton width="71%" height={13} borderRadius={4} />
        </View>

        {/* Joined / country / website */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 2 }}>
          <Skeleton width={72} height={12} borderRadius={4} />
          <Skeleton width={46} height={12} borderRadius={4} />
          <Skeleton width={60} height={12} borderRadius={4} />
        </View>

        {/* Also known as — label + highlighted handle chips */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
          <Skeleton width={58} height={12} borderRadius={4} />
          <Skeleton width={62} height={20} borderRadius={999} />
          <Skeleton width={54} height={20} borderRadius={999} />
        </View>

        {/* Primary actions — two equal pills */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 }}>
          <View style={{ flex: 1 }}>
            <Skeleton width="100%" height={46} borderRadius={999} />
          </View>
          <View style={{ flex: 1 }}>
            <Skeleton width="100%" height={46} borderRadius={999} />
          </View>
        </View>
      </View>

      {/* ── Tab pills: Posts / Articles / Videos ── */}
      <View style={{
        flexDirection: "row", alignItems: "center", justifyContent: "center",
        gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10,
      }}>
        {[72, 88, 78].map((w, i) => (
          <Skeleton key={i} width={w} height={29} borderRadius={999} />
        ))}
      </View>

      {/* ── Trending card: heading + three portrait picks ── */}
      <View style={{
        marginHorizontal: SK_GRID_PAD, marginBottom: 2,
        borderRadius: 16, borderWidth: 1, borderColor: trendBorder,
        padding: 12, gap: 10,
      }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Skeleton width={15} height={15} borderRadius={4} />
          <Skeleton width={66} height={13} borderRadius={4} />
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} width={SK_TILE_W} height={Math.round(SK_TILE_W * 1.2)} borderRadius={12} />
          ))}
        </View>
      </View>

      {/* ── Photo grid — three portrait cards per row ── */}
      <View style={{
        flexDirection: "row", flexWrap: "wrap",
        paddingHorizontal: SK_GRID_PAD, paddingTop: 10,
        columnGap: SK_GRID_GAP, rowGap: SK_GRID_GAP,
      }}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} width={SK_CELL} height={SK_CELL_H} borderRadius={12} />
        ))}
      </View>
    </View>
  );
}

export function GiftCardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[sk.giftCard, { backgroundColor: colors.cardSurface }]}>
      <Skeleton width={40} height={40} borderRadius={8} />
      <Skeleton width={60} height={12} style={{ marginTop: 6 }} />
      <Skeleton width={50} height={10} style={{ marginTop: 4 }} />
    </View>
  );
}

export function WalletSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Skeleton width="100%" height={140} borderRadius={20} />
      <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
        <Skeleton width="30%" height={36} borderRadius={20} />
        <Skeleton width="30%" height={36} borderRadius={20} />
        <Skeleton width="30%" height={36} borderRadius={20} />
      </View>
      {[1, 2, 3, 4, 5].map((i) => (
        <View key={i} style={[sk.row, { borderBottomColor: colors.border }]}>
          <Skeleton width={40} height={40} borderRadius={20} />
          <View style={sk.rowContent}>
            <Skeleton width={120} height={14} />
            <Skeleton width={80} height={12} style={{ marginTop: 6 }} />
          </View>
          <Skeleton width={60} height={16} />
        </View>
      ))}
    </View>
  );
}

export function PostDetailSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ padding: 16, gap: 12, backgroundColor: colors.background }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Skeleton width={44} height={44} borderRadius={22} />
        <View style={{ flex: 1, gap: 6 }}>
          <Skeleton width={130} height={15} borderRadius={6} />
          <Skeleton width={90} height={11} borderRadius={5} />
        </View>
      </View>
      <Skeleton width="100%" height={15} borderRadius={5} style={{ marginTop: 4 }} />
      <Skeleton width="90%" height={15} borderRadius={5} />
      <Skeleton width="76%" height={15} borderRadius={5} />
      <Skeleton width="100%" height={200} borderRadius={12} style={{ marginTop: 6 }} />
      <Skeleton width={140} height={12} borderRadius={5} style={{ marginTop: 4 }} />
      <View style={{ flexDirection: "row", gap: 28, marginTop: 8 }}>
        <Skeleton width={52} height={20} borderRadius={10} />
        <Skeleton width={52} height={20} borderRadius={10} />
        <Skeleton width={52} height={20} borderRadius={10} />
      </View>
      <View style={{ height: 1, backgroundColor: colors.border, marginTop: 8 }} />
      {[1, 2, 3].map((i) => (
        <View key={i} style={{ flexDirection: "row", gap: 10, paddingTop: 8 }}>
          <Skeleton width={34} height={34} borderRadius={17} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton width={110} height={13} borderRadius={5} />
            <Skeleton width="88%" height={13} borderRadius={5} />
            <Skeleton width="65%" height={13} borderRadius={5} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function ListRowSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[sk.row, { borderBottomColor: colors.border }]}>
      <Skeleton width={52} height={52} borderRadius={12} />
      <View style={sk.rowContent}>
        <Skeleton width={140} height={14} />
        <Skeleton width={100} height={12} style={{ marginTop: 6 }} />
        <Skeleton width={80} height={10} style={{ marginTop: 4 }} />
      </View>
      <Skeleton width={50} height={28} borderRadius={14} />
    </View>
  );
}

export function GameCardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[sk.gameCard, { backgroundColor: colors.cardSurface }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Skeleton width={60} height={20} borderRadius={8} />
        <Skeleton width={100} height={14} />
        <Skeleton width={50} height={14} />
      </View>
      <Skeleton width={180} height={12} style={{ marginTop: 8 }} />
    </View>
  );
}

export function PremiumSkeleton() {
  return (
    <View style={{ padding: 20, gap: 20, alignItems: "center" }}>
      <Skeleton width={72} height={72} borderRadius={36} />
      <Skeleton width={200} height={24} />
      <Skeleton width={260} height={14} />
      <View style={{ width: "100%", gap: 8, marginTop: 16 }}>
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} width="100%" height={60} borderRadius={12} />
        ))}
      </View>
      <View style={{ width: "100%", gap: 10, marginTop: 16 }}>
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} width="100%" height={80} borderRadius={14} />
        ))}
      </View>
    </View>
  );
}

export function AdminSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ padding: 16, gap: 12 }}>
      <Skeleton width={160} height={20} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <Skeleton key={i} width="47%" height={80} borderRadius={12} />
        ))}
      </View>
    </View>
  );
}

export function MarketplaceCardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[sk.marketCard, { backgroundColor: colors.cardSurface }]}>
      <Skeleton width="100%" height={100} borderRadius={10} />
      <View style={{ padding: 8, gap: 6 }}>
        <Skeleton width={80} height={14} />
        <Skeleton width={60} height={12} />
        <Skeleton width={70} height={16} borderRadius={10} />
      </View>
    </View>
  );
}

const BUBBLE_WIDTHS: [number, "left" | "right"][] = [
  [160, "left"], [120, "right"], [200, "left"], [140, "right"], [180, "left"],
];

export function ChatBubbleSkeleton({ align, width = 160 }: { align: "left" | "right"; width?: number }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: align === "right" ? "flex-end" : "flex-start", paddingHorizontal: 12, marginVertical: 3 }}>
      {align === "left" && <Skeleton width={32} height={32} borderRadius={16} style={{ marginRight: 8, alignSelf: "flex-end" }} />}
      <View style={{ gap: 4, maxWidth: "75%" }}>
        <Skeleton width={width} height={38} borderRadius={18} />
        <View style={{ flexDirection: "row", justifyContent: align === "right" ? "flex-end" : "flex-start" }}>
          <Skeleton width={40} height={10} borderRadius={4} />
        </View>
      </View>
    </View>
  );
}

export function ChatLoadingSkeleton() {
  return (
    <View style={{ flex: 1, padding: 8, justifyContent: "flex-end", gap: 2 }}>
      {BUBBLE_WIDTHS.map(([w, side], i) => (
        <ChatBubbleSkeleton key={i} align={side} width={w} />
      ))}
    </View>
  );
}

export function FreelanceCardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: 14, marginHorizontal: 12, marginVertical: 5, overflow: "hidden" }}>
      <Skeleton width="100%" height={110} borderRadius={0} />
      <View style={{ padding: 12, gap: 7 }}>
        <Skeleton width={180} height={14} />
        <Skeleton width={120} height={12} />
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
          <Skeleton width={60} height={20} borderRadius={10} />
          <Skeleton width={70} height={20} borderRadius={10} />
        </View>
      </View>
    </View>
  );
}

export function EventCardSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: 16, marginHorizontal: 12, marginVertical: 5, overflow: "hidden" }}>
      <Skeleton width="100%" height={120} borderRadius={0} />
      <View style={{ padding: 12, gap: 8 }}>
        <Skeleton width={200} height={15} />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Skeleton width={80} height={12} />
          <Skeleton width={60} height={12} />
        </View>
        <Skeleton width={100} height={24} borderRadius={12} style={{ marginTop: 4 }} />
      </View>
    </View>
  );
}

// ─── Me tab skeleton — mirrors the (tabs)/me.tsx hero + section layout ──────
const ME_COVER_H = PROFILE_COVER_DISPLAY_HEIGHT + 56;

function MenuRowSkeleton({ labelWidth }: { labelWidth: number }) {
  return (
    <View style={sk.menuRow}>
      <Skeleton width={32} height={32} borderRadius={10} />
      <Skeleton width={labelWidth} height={13} borderRadius={4} />
      <View style={{ flex: 1 }} />
      <Skeleton width={15} height={15} borderRadius={4} />
    </View>
  );
}

export function MeTabSkeleton() {
  const { colors, isDark } = useTheme();
  const chipBg = isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)";
  const rule = isDark ? "rgba(255,255,255,0.10)" : "rgba(28,22,12,0.08)";

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>

      {/* ── Hero card: cover, avatar on the edge, identity, stats, balance, actions ── */}
      <View style={[sk.heroCard, { backgroundColor: colors.cardSurface }]}>
        <View style={{ height: ME_COVER_H }}>
          <Skeleton width="100%" height={ME_COVER_H} borderRadius={0} />
          <View style={{ position: "absolute", top: 12, right: 14, flexDirection: "row", gap: 8 }}>
            <Skeleton width={34} height={34} borderRadius={17} />
            <Skeleton width={34} height={34} borderRadius={17} />
          </View>
          <View style={{ position: "absolute", left: 18, bottom: -6 }}>
            <Skeleton width={86} height={86} borderRadius={43} />
          </View>
        </View>

        <View style={{ minHeight: 78, paddingLeft: 112, paddingRight: 16, paddingVertical: 10, justifyContent: "center", gap: 5 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <Skeleton width={124} height={19} borderRadius={6} />
            <Skeleton width={17} height={17} borderRadius={9} />
          </View>
          <Skeleton width={72} height={13} borderRadius={4} />
        </View>

        {/* Bio */}
        <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 14, gap: 6 }}>
          <Skeleton width="86%" height={13} borderRadius={4} />
          <Skeleton width="62%" height={13} borderRadius={4} />
        </View>

        {/* Followers / Following / Posts */}
        <View style={[sk.meStatsRow, { borderTopWidth: 0.5, borderTopColor: rule }]}>
          {[["30", "46"], ["34", "48"], ["26", "38"]].map(([valW, labelW], i) => (
            <React.Fragment key={i}>
              {i > 0 && <View style={{ width: 0.5, height: 22, alignSelf: "center", backgroundColor: rule }} />}
              <View style={{ flex: 1, alignItems: "center", gap: 2 }}>
                <Skeleton width={Number(valW)} height={18} borderRadius={5} />
                <Skeleton width={Number(labelW)} height={11} borderRadius={4} />
              </View>
            </React.Fragment>
          ))}
        </View>

        {/* ACoin balance */}
        <View style={[sk.acoinRow, { borderTopWidth: 0.5, borderTopColor: rule }]}>
          <Skeleton width={30} height={30} borderRadius={15} />
          <View style={{ flex: 1, gap: 5 }}>
            <Skeleton width={116} height={14} borderRadius={4} />
            <Skeleton width={92} height={10} borderRadius={4} />
          </View>
          <Skeleton width={15} height={15} borderRadius={4} />
        </View>

        {/* Quick actions: edit, profile, QR, digital ID */}
        <View style={[sk.quickRow, { borderTopWidth: 0.5, borderTopColor: rule }]}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={{ flex: 1, alignItems: "center", gap: 7 }}>
              <Skeleton width={46} height={46} borderRadius={23} />
              <Skeleton width={40} height={10} borderRadius={4} />
            </View>
          ))}
        </View>
      </View>

      {/* ── Premium banner ── */}
      <View style={[sk.premiumBanner, { backgroundColor: isDark ? "#0f1923" : "#1A1208" }]}>
        <Skeleton width={44} height={44} borderRadius={12} />
        <View style={{ flex: 1, gap: 6 }}>
          <Skeleton width={132} height={15} borderRadius={4} />
          <Skeleton width={96} height={12} borderRadius={4} />
        </View>
        <Skeleton width={52} height={24} borderRadius={8} />
      </View>

      {/* ── Menu sections ── */}
      {[[132, 116, 108], [120, 104]].map((rows, section) => (
        <View key={section}>
          <View style={{ height: 10, width: 88, borderRadius: 4, marginTop: 26, marginBottom: 8, marginLeft: 20, backgroundColor: chipBg }} />
          <View style={[sk.menuCard, { backgroundColor: colors.cardSurface }]}>
            {rows.map((w, i) => (
              <View key={i}>
                <MenuRowSkeleton labelWidth={w} />
                {i < rows.length - 1 && (
                  <View style={{ height: 0.5, marginLeft: 60, backgroundColor: rule }} />
                )}
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

export function VideoFeedSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, flexDirection: "column" }}>

      {/* ── Video area (fills remaining space) ── */}
      <View style={{ flex: 1, backgroundColor: colors.background }} />

      {/* ── Caption strip (56 px, matches CAPTION_H in VideoFeed) ── */}
      <View style={{
        height: 56,
        backgroundColor: colors.background,
        paddingHorizontal: 14,
        paddingVertical: 10,
        justifyContent: "center",
        gap: 6,
        borderTopWidth: 0.5,
        borderTopColor: "rgba(255,255,255,0.06)",
      }}>
        <Skeleton width="72%" height={13} forceDark />
        <Skeleton width="50%" height={11} forceDark />
      </View>

      {/* ── Bottom action bar (72 px, matches BOTTOM_BAR_H in VideoFeed) ── */}
      <View style={{
        height: 72,
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 12,
        paddingVertical: 10,
        backgroundColor: colors.background,
        gap: 10,
        borderTopWidth: 0.5,
        borderTopColor: "rgba(255,255,255,0.08)",
      }}>

        {/* Left: avatar ring + stacked (handle | slim follow pill) */}
        <View style={{ borderWidth: 1.5, borderColor: "rgba(255,255,255,0.2)", borderRadius: 20, padding: 1 }}>
          <Skeleton width={34} height={34} borderRadius={17} forceDark />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <Skeleton width={90} height={13} forceDark />
          <Skeleton width={56} height={18} borderRadius={99} forceDark />
        </View>

        {/* Right: 4 equal icons — heart+label, comment+label, bookmark, share */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 20 }}>
          {/* heart (with count) */}
          <View style={{ alignItems: "center", gap: 3 }}>
            <Skeleton width={24} height={24} borderRadius={12} forceDark />
            <Skeleton width={22} height={10} forceDark />
          </View>
          {/* comment (with count) */}
          <View style={{ alignItems: "center", gap: 3 }}>
            <Skeleton width={24} height={24} borderRadius={12} forceDark />
            <Skeleton width={18} height={10} forceDark />
          </View>
          {/* bookmark (no count) */}
          <Skeleton width={24} height={24} borderRadius={12} forceDark />
          {/* share (no count) */}
          <Skeleton width={24} height={24} borderRadius={12} forceDark />
        </View>

      </View>
    </View>
  );
}

export function ShortsFeedSkeleton({ dark = true }: { dark?: boolean }) {
  const { colors } = useTheme();
  const bg = colors.background;
  return (
    <View style={{ flex: 1, backgroundColor: bg, flexDirection: "column" }}>

      {/* ── Video area ── */}
      <View style={{ flex: 1, backgroundColor: bg }} />

      {/* ── Caption strip (56 px) ── */}
      <View style={{
        height: 56,
        backgroundColor: bg,
        paddingHorizontal: 14,
        paddingVertical: 10,
        justifyContent: "center",
        gap: 6,
        borderTopWidth: 0.5,
        borderTopColor: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)",
      }}>
        <Skeleton width="72%" height={13} forceDark={dark} />
        <Skeleton width="50%" height={11} forceDark={dark} />
      </View>

      {/* ── Bottom action bar (72 px) ── */}
      <View style={{
        height: 72,
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 12,
        paddingVertical: 10,
        backgroundColor: dark ? colors.background : colors.card,
        gap: 10,
        borderTopWidth: 0.5,
        borderTopColor: dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
      }}>

        {/* Left: avatar + handle + slim follow pill */}
        <View style={{ borderWidth: 1.5, borderColor: dark ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.15)", borderRadius: 20, padding: 1 }}>
          <Skeleton width={34} height={34} borderRadius={17} forceDark={dark} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <Skeleton width={90} height={13} forceDark={dark} />
          <Skeleton width={56} height={18} borderRadius={99} forceDark={dark} />
        </View>

        {/* Right: heart+label · comment+label · bookmark · share */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 20 }}>
          <View style={{ alignItems: "center", gap: 3 }}>
            <Skeleton width={24} height={24} borderRadius={12} forceDark={dark} />
            <Skeleton width={22} height={10} forceDark={dark} />
          </View>
          <View style={{ alignItems: "center", gap: 3 }}>
            <Skeleton width={24} height={24} borderRadius={12} forceDark={dark} />
            <Skeleton width={18} height={10} forceDark={dark} />
          </View>
          <Skeleton width={24} height={24} borderRadius={12} forceDark={dark} />
          <Skeleton width={24} height={24} borderRadius={12} forceDark={dark} />
        </View>

      </View>
    </View>
  );
}

export function AiRedirectSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 18, backgroundColor: colors.background }}>
      <Skeleton width={72} height={72} borderRadius={20} />
      <Skeleton width={160} height={16} />
      <Skeleton width={100} height={12} />
    </View>
  );
}

export function ReplyListSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 0, backgroundColor: colors.background }}>
      {[1, 2, 3].map((i) => (
        <View key={i} style={{ flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 }}>
          <Skeleton width={34} height={34} borderRadius={17} />
          <View style={{ flex: 1, gap: 7 }}>
            <Skeleton width={110} height={13} borderRadius={5} />
            <Skeleton width="90%" height={13} borderRadius={5} />
            <Skeleton width="70%" height={13} borderRadius={5} />
            <View style={{ flexDirection: "row", gap: 16, marginTop: 4 }}>
              <Skeleton width={40} height={11} borderRadius={4} />
              <Skeleton width={40} height={11} borderRadius={4} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

const sk = StyleSheet.create({
  heroCard: {
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    overflow: "hidden",
  },
  acoinRow: {
    flexDirection: "row", alignItems: "center",
    gap: 10, paddingHorizontal: 20, paddingVertical: 12,
  },
  meStatsRow: {
    flexDirection: "row", paddingVertical: 14, paddingHorizontal: 8,
  },
  quickRow: {
    flexDirection: "row", paddingVertical: 14, paddingHorizontal: 10,
  },
  premiumBanner: {
    marginTop: 14, marginHorizontal: 16,
    padding: 16, flexDirection: "row", alignItems: "center",
    gap: 13, borderRadius: 20, overflow: "hidden",
  },
  menuCard: { borderRadius: 20, overflow: "hidden", marginHorizontal: 16 },
  menuRow: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 16, paddingVertical: 13, gap: 12,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 14,
  },
  rowContent: {
    flex: 1,
  },
  rowTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  postCard: {
    padding: 16,
    borderRadius: 12,
    marginHorizontal: 12,
    marginVertical: 4,
  },
  postHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  postActions: {
    flexDirection: "row",
    gap: 16,
    marginTop: 14,
  },
  profile: {
    alignItems: "center",
    paddingVertical: 20,
  },
  statsRow: {
    flexDirection: "row",
    gap: 20,
    marginTop: 16,
  },
  giftCard: {
    width: "30%",
    margin: 4,
    borderRadius: 14,
    padding: 12,
    alignItems: "center",
    gap: 4,
  },
  gameCard: {
    borderRadius: 14,
    padding: 14,
    marginHorizontal: 12,
    marginVertical: 4,
  },
  marketCard: {
    width: "47%",
    margin: "1.5%",
    borderRadius: 14,
    overflow: "hidden",
  },
});
