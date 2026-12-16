import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";
import {
  ActivityIndicator,
  Animated,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { MeTabSkeleton } from "@/components/ui/Skeleton";
import { Redirect, router, useFocusEffect } from "expo-router";
import { FavoriteSongCard } from "@/components/music/FavoriteSongCard";
import { FavoriteSongPickerModal } from "@/components/music/FavoriteSongPickerModal";
import { getFavoriteMusicTrack } from "@/lib/afuMusic";
import type { AfuMusicTrack } from "@/modules/afumusic";
import { navigateToProfile } from "@/lib/navigateToProfile";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/lib/haptics";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { formatCompactNumber, formatDate } from "@/lib/i18n";
import { useTheme } from "@/hooks/useTheme";
import { Avatar } from "@/components/ui/Avatar";
import UserName from "@/components/ui/UserName";
import { AvatarViewer } from "@/components/ui/AvatarViewer";
import { ProfileCover } from "@/components/profile/ProfileCover";
import { FloatingGlassSurface } from "@/components/ui/FloatingNavSurface";
import VerifiedBadge from "@/components/ui/VerifiedBadge";
import { useProfileCoverTone } from "@/hooks/useProfileCoverTone";
import QRPosterSheet from "@/components/ui/QRPosterSheet";
import Colors from "@/constants/colors";
import { showAlert } from "@/lib/alert";
import { getCachedProfileSync, isOnline, onConnectivityChange } from "@/lib/offlineStore";
import { getLocalProfile } from "@/lib/storage/localProfile";
import { showToast } from "@/lib/toast";
import { PROFILE_COVER_DISPLAY_HEIGHT } from "@/lib/profileCoverCrop";

// ─── Layout constants — shared with the public profile ────────────────────────

const GUTTER = 14;                  // page gutter used by the profile screen
const AVATAR_SIZE = 80;
const AVATAR_OVERHANG = AVATAR_SIZE / 2 + 4; // how far the avatar drops below the cover
const STAT_ROW_H = 50;              // counters row — centred on the cover edge
const NAV_BTN_SIZE = 40;

// ─── Helpers ──────────────────────────────────────────────────────────────────

// ─── MenuItem ─────────────────────────────────────────────────────────────────

type MenuItemProps = {
  icon: string;
  iconColor: string;
  label: string;
  value?: string;
  badge?: string;
  badgeColor?: string;
  onPress: () => void;
  showSeparator?: boolean;
  colors: any;
  destructive?: boolean;
  rightIcon?: string;
};

function MenuItem({ icon, iconColor, label, value, badge, badgeColor, onPress, showSeparator, colors, destructive, rightIcon }: MenuItemProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const { t } = useLanguage();
  return (
    <>
      <Animated.View style={{ transform: [{ scale }] }}>
        <TouchableOpacity
          style={mi.row}
          onPress={() => { Haptics.selectionAsync(); onPress(); }}
          onPressIn={() => Animated.spring(scale, { toValue: 0.97, useNativeDriver: true, speed: 60, bounciness: 0 }).start()}
          onPressOut={() => Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 40, bounciness: 4 }).start()}
          activeOpacity={1}
        >
          <View style={[mi.iconWrap, { backgroundColor: iconColor + "14" }]}>
            <Ionicons name={icon as any} size={18} color={iconColor} />
          </View>
          <Text style={[mi.label, { color: destructive ? "#FF3B30" : colors.text }]} numberOfLines={1}>{t(label)}</Text>
          <View style={mi.right}>
            {!!value && <Text style={[mi.value, { color: colors.textMuted }]} numberOfLines={1}>{value}</Text>}
            {!!badge && (
              <View style={[mi.badge, { backgroundColor: (badgeColor || colors.accent) + "20" }]}>
                <Text style={[mi.badgeText, { color: badgeColor || colors.accent }]}>{t(badge)}</Text>
              </View>
            )}
            <Ionicons name={(rightIcon ?? "chevron-forward") as any} size={15} color={colors.textMuted + "80"} />
          </View>
        </TouchableOpacity>
      </Animated.View>
      {showSeparator && <View style={[mi.sep, { backgroundColor: colors.border }]} />}
    </>
  );
}

const mi = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 13, gap: 12 },
  iconWrap: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  label: { flex: 1, fontSize: 14.5, fontFamily: "Inter_500Medium" },
  right: { flexDirection: "row", alignItems: "center", gap: 6 },
  value: { fontSize: 13, fontFamily: "Inter_400Regular" },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 20 },
  badgeText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  sep: { height: 0.5, marginLeft: 60 },
});

// ─── SectionLabel ────────────────────────────────────────────────────────────

function SectionLabel({ icon, label, colors, flat, ruleColor }: { icon: string; label: string; colors: any; flat?: boolean; ruleColor?: string }) {
  const { t } = useLanguage();
  return (
    <>
      {flat ? <View style={{ height: 1, backgroundColor: ruleColor ?? colors.border, marginTop: 22, marginHorizontal: GUTTER }} /> : null}
      <View style={[sl.row, { marginTop: flat ? 14 : 24 }]}>
        <Ionicons name={icon as any} size={14} color={colors.textMuted} />
        <Text style={[sl.text, { color: colors.text }]}>{t(label)}</Text>
      </View>
    </>
  );
}
const sl = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8, marginHorizontal: GUTTER },
  text: { fontSize: 13.5, fontFamily: "Inter_700Bold" },
});

// ─── MenuCard ─────────────────────────────────────────────────────────────────

function MenuCard({ children, colors, flat }: { children: React.ReactNode; colors: any; flat?: boolean }) {
  // On the desktop shell the page is already one raised card, so groups sit
  // directly on it and are separated by a hairline instead of another card.
  return (
    <View
      style={[
        mc.card,
        flat ? null : { backgroundColor: colors.cardSurface },
      ]}
    >
      {children}
    </View>
  );
}
const mc = StyleSheet.create({
  card: { borderRadius: 16, overflow: "hidden", marginHorizontal: GUTTER },
});

// ─── Profile Completion Bar ───────────────────────────────────────────────────

type ProfileFields = {
  avatar_url?: string | null; bio?: string | null; country?: string | null;
  website_url?: string | null; display_name?: string | null; handle?: string | null;
};

function ProfileCompletionBar({ profile, isPremium, colors, accent, flat }: { profile: ProfileFields | null; isPremium: boolean; colors: any; accent: string; flat?: boolean }) {
  const fillAnim = useRef(new Animated.Value(0)).current;
  const { t } = useLanguage();
  const checks = [
    { label: "profile.photo",   done: !!profile?.avatar_url },
    { label: "profile.bio",     done: !!profile?.bio },
    { label: "profile.country", done: !!profile?.country },
    { label: "profile.website", done: !!profile?.website_url },
    { label: "profile.premium", done: isPremium },
  ];
  const score = checks.filter((c) => c.done).length;
  const pct = score / checks.length;
  useEffect(() => {
    Animated.timing(fillAnim, { toValue: pct, duration: 900, delay: 400, useNativeDriver: false }).start();
  }, [pct]);
  if (score === checks.length) return null;
  return (
    <View style={{ marginTop: 14 }}>
      <MenuCard colors={colors} flat={flat}>
        <TouchableOpacity style={pc.wrap} onPress={() => router.push("/profile/edit")} activeOpacity={0.8}>
          <View style={pc.topRow}>
            <View style={{ flex: 1 }}>
              <Text style={[pc.title, { color: colors.text }]}>{t("profile.complete")}</Text>
              <Text style={[pc.sub, { color: colors.textMuted }]}>{t("common.completion_steps", { done: score, total: checks.length })}</Text>
            </View>
            <View style={[pc.pctBubble, { backgroundColor: accent + "18" }]}>
              <Text style={[pc.pctText, { color: accent }]}>{Math.round(pct * 100)}%</Text>
            </View>
          </View>
          <View style={[pc.track, { backgroundColor: colors.border }]}>
            <Animated.View
              style={[pc.fill, { backgroundColor: accent, width: fillAnim.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]}
            />
          </View>
          <View style={pc.checks}>
            {checks.map((c) => (
              <View key={c.label} style={pc.checkItem}>
                <Ionicons name={c.done ? "checkmark-circle" : "ellipse"} size={14} color={c.done ? "#34C759" : colors.border} />
                 <Text style={[pc.checkLabel, { color: c.done ? colors.textSecondary : colors.textMuted }]}>{t(c.label)}</Text>
              </View>
            ))}
          </View>
        </TouchableOpacity>
      </MenuCard>
    </View>
  );
}
const pc = StyleSheet.create({
  wrap: { padding: 14, gap: 10 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { fontSize: 14, fontFamily: "Inter_600SemiBold", marginBottom: 1 },
  sub: { fontSize: 12, fontFamily: "Inter_400Regular" },
  pctBubble: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
  pctText: { fontSize: 14, fontFamily: "Inter_700Bold" },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 2 },
  checks: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  checkItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  checkLabel: { fontSize: 11, fontFamily: "Inter_400Regular" },
});

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function MeScreen() {
  const { colors, accent, isDark } = useTheme();
  const { t, preferredLang } = useLanguage();
  // On the desktop shell the page floats on the shared canvas card, so it must
  // not paint its own opaque background over it.
  const { width } = useWindowDimensions();
  const isDesktopShell = Platform.OS === "web" && width >= 980;
  // The theme's border token is transparent, so the flat sections draw their
  // separators with a neutral hairline instead.
  const ruleColor = isDark ? "rgba(255,255,255,0.10)" : "rgba(28,22,12,0.08)";

  // Web: the profile card gets a visible, themed scrollbar so long pages read
  // as scrollable instead of hiding their position.
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const id = "afu-me-scrollbar";
    document.getElementById(id)?.remove();
    const tag = document.createElement("style");
    tag.id = id;
    tag.textContent = `
      [data-afu-scroll="me"] { overflow-y: scroll !important; }
      [data-afu-scroll="me"],
      [data-afu-scroll="me"] * { scrollbar-width: thin !important; scrollbar-color: ${colors.textMuted} transparent !important; }
      [data-afu-scroll="me"]::-webkit-scrollbar,
      [data-afu-scroll="me"] *::-webkit-scrollbar { width: 8px; height: 8px; }
      [data-afu-scroll="me"]::-webkit-scrollbar-track,
      [data-afu-scroll="me"] *::-webkit-scrollbar-track { background: transparent; }
      [data-afu-scroll="me"]::-webkit-scrollbar-thumb,
      [data-afu-scroll="me"] *::-webkit-scrollbar-thumb { background: ${colors.textMuted}80; border-radius: 999px; }
    `;
    document.head.appendChild(tag);
    return () => tag.remove();
  }, [colors.textMuted]);
  const { profile: authProfile, isPremium, isVerifiedCreator, subscription, loading, user } = useAuth();
  const planLabel = useMemo(() => {
    const tier = subscription?.plan_tier?.toLowerCase();
    if (tier === "premium") return t("profile.plan_premium");
    if (tier === "platinum") return t("profile.plan_platinum");
    if (tier === "free") return t("profile.plan_free");
    return subscription?.plan_tier || t("profile.active");
  }, [subscription?.plan_tier, t]);
  // Match ChatsScreen's cache-first behavior. AuthContext refreshes this row
  // in the background, but a cached profile is enough to render the Me tab
  // immediately during offline startup or a slow session restore.
  const cachedProfile = useMemo(() => {
    const cached = getCachedProfileSync();
    return cached && user?.id && cached.id === user.id ? cached : null;
  }, [user?.id]);
  const [localProfile, setLocalProfile] = useState<any>(null);
  const profile = authProfile ?? cachedProfile ?? localProfile;
  const profileStatusTone = useProfileCoverTone(profile?.banner_url, "status");
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [qrPosterOpen, setQrPosterOpen] = useState(false);
  const [favoriteTrack, setFavoriteTrack] = useState<AfuMusicTrack | null>(null);
  const [favoritePickerOpen, setFavoritePickerOpen] = useState(false);

  // The favorite song is optional: profiles without one keep their normal layout.
  useFocusEffect(useCallback(() => {
    let active = true;
    if (!user?.id) {
      setFavoriteTrack(null);
      return;
    }
    getFavoriteMusicTrack(user.id)
      .then((track) => { if (active) setFavoriteTrack(track); })
      .catch(() => {});
    return () => { active = false; };
  }, [user?.id]));

  const afuId = useMemo(() => {
    if (!profile?.id) return "00000000";
    return String(parseInt(profile.id.replace(/-/g, "").slice(0, 8), 16) % 100000000).padStart(8, "0");
  }, [profile?.id]);
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [postCount, setPostCount] = useState(0);
  const insets = useSafeAreaInsets();
  const topInset = Platform.OS === "web" ? Math.max(insets.top, 67) : insets.top;
  // Same geometry as the public profile: the controls float on the cover and
  // the avatar hangs over its lower edge.
  const navTop = Platform.OS === "web" ? Math.max(insets.top, 67) : topInset + 6;
  const profileCoverHeight = Math.max(
    PROFILE_COVER_DISPLAY_HEIGHT,
    navTop + NAV_BTN_SIZE + 10 + AVATAR_SIZE / 2 + 2,
  );

  // MMKV is the instant path, but SQLite is the durable fallback used by
  // Discover-style offline hydration. Do not show a reconnect warning while
  // this second local store is still being read.
  useEffect(() => {
    let cancelled = false;
    if (!user?.id || cachedProfile) {
      setLocalProfile(null);
      return;
    }
    getLocalProfile(user.id)
      .then((stored) => {
        if (!cancelled && stored) setLocalProfile(stored);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id, cachedProfile]);

  type PurchaseInfo = { handle: string; price: number; purchasedAt: string; sellerHandle: string | null };
  const [purchasePopup, setPurchasePopup] = useState<PurchaseInfo | null>(null);
  const [purchaseLoading, setPurchaseLoading] = useState(false);

  async function showHandlePurchase(handle: string) {
    void Haptics.selectionAsync();
    if (!isOnline()) {
      showToast(t("common.username_details_offline"));
      return;
    }
    setPurchaseLoading(true);
    try {
      const { data } = await supabase
        .from("username_listings")
        .select("price, created_at, seller_id, profiles!username_listings_seller_id_fkey(handle)")
        .eq("username", handle)
        .not("sold_to_id", "is", null)
        .maybeSingle();
      if (!data) return;
      setPurchasePopup({
        handle,
        price: (data as any).price ?? 0,
        purchasedAt: (data as any).created_at ?? "",
        sellerHandle: (data as any).profiles?.handle ?? null,
      });
    } catch {
      showToast(t("common.username_details_unavailable"));
    } finally {
      setPurchaseLoading(false);
    }
  }

  function fmtDate(iso: string) {
    if (!iso) return t("common.not_available");
    return formatDate(iso, preferredLang, { year: "numeric", month: "short", day: "numeric" });
  }

  // ── Load stats ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    const STATS_KEY = `me_stats_${user.id}`;
    AsyncStorage.getItem(STATS_KEY).then((raw) => {
      if (raw) { try { const { fc, fgc, pc } = JSON.parse(raw); setFollowerCount(fc ?? 0); setFollowingCount(fgc ?? 0); setPostCount(pc ?? 0); } catch {} }
    }).catch(() => {});
    let cancelled = false;
    const loadRemoteStats = () => {
      if (cancelled || !isOnline()) return;
      Promise.all([
        supabase.from("follows").select("*", { count: "exact", head: true }).eq("following_id", user.id),
        supabase.from("follows").select("*", { count: "exact", head: true }).eq("follower_id", user.id),
        supabase.from("posts").select("*", { count: "exact", head: true }).eq("author_id", user.id),
      ]).then(([{ count: fc }, { count: fgc }, { count: pc }]) => {
        if (cancelled) return;
        setFollowerCount(fc ?? 0); setFollowingCount(fgc ?? 0); setPostCount(pc ?? 0);
        AsyncStorage.setItem(STATS_KEY, JSON.stringify({ fc, fgc, pc })).catch(() => {});
      }).catch(() => {});
    };
    const unsubscribe = onConnectivityChange((online) => {
      if (online) loadRemoteStats();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [user?.id]);

  // ── Live stats via realtime ──────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    const STATS_KEY = `me_stats_${user.id}`;
    function persist(patch: Record<string, number>) {
      AsyncStorage.getItem(STATS_KEY).then((raw) => {
        try { const cur = raw ? JSON.parse(raw) : {}; AsyncStorage.setItem(STATS_KEY, JSON.stringify({ ...cur, ...patch })).catch(() => {}); } catch {}
      });
    }
    let channel: any = null;
    let cancelled = false;

    const startRealtime = () => {
      if (cancelled || channel || !isOnline()) return;
      channel = supabase
        .channel(`me-stats:${user.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "follows", filter: `following_id=eq.${user.id}` }, () =>
          void (async () => {
            try {
              const { count } = await supabase.from("follows").select("*", { count: "exact", head: true }).eq("following_id", user.id);
              setFollowerCount(count ?? 0);
              persist({ fc: count ?? 0 });
            } catch {}
          })()
        )
        .on("postgres_changes", { event: "*", schema: "public", table: "follows", filter: `follower_id=eq.${user.id}` }, () =>
          void (async () => {
            try {
              const { count } = await supabase.from("follows").select("*", { count: "exact", head: true }).eq("follower_id", user.id);
              setFollowingCount(count ?? 0);
              persist({ fgc: count ?? 0 });
            } catch {}
          })()
        )
        .on("postgres_changes", { event: "*", schema: "public", table: "posts", filter: `author_id=eq.${user.id}` }, () =>
          void (async () => {
            try {
              const { count } = await supabase.from("posts").select("*", { count: "exact", head: true }).eq("author_id", user.id);
              setPostCount(count ?? 0);
              persist({ pc: count ?? 0 });
            } catch {}
          })()
        )
        .subscribe();
    };

    const stopRealtime = () => {
      if (!channel) return;
      const current = channel;
      channel = null;
      supabase.removeChannel(current).catch(() => {});
    };

    // Wait for NetInfo's first result before opening a channel. This avoids
    // Supabase's reconnect loop when the app is launched without connectivity.
    const unsubscribe = onConnectivityChange((online) => {
      if (online) startRealtime();
      else stopRealtime();
    });

    return () => {
      cancelled = true;
      unsubscribe();
      stopRealtime();
    };
  }, [user?.id]);

  // A cached/synthetic user can keep the app shell usable while offline even
  // when this device has never persisted the full profile row. Do not bounce
  // the user out of the Me tab in that state.
  if (!profile && user) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
        <MeTabSkeleton />
      </View>
    );
  }
  if (!profile) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.backgroundSecondary, paddingTop: insets.top }}>
        <MeTabSkeleton />
      </View>
    );
  }

  const acoin = profile?.acoin || 0;
  const isOrg = !!(profile?.is_organization_verified || profile?.is_business_mode);
  const renderProfileAvatar = (placement: "cover" | "inline") => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel="View profile photo"
      activeOpacity={0.9}
      onPress={() => setAvatarOpen(true)}
      onLongPress={() => { void Haptics.impactAsync(); setQrPosterOpen(true); }}
      delayLongPress={400}
      style={[
        placement === "cover" ? s.coverAvatarOnly : s.avatarShell,
        {
          borderColor: colors.background,
          borderRadius: isOrg ? AVATAR_SIZE * 0.22 + 3 : AVATAR_SIZE / 2 + 3,
        },
      ]}
    >
      <Avatar
        uri={profile?.avatar_url}
        name={profile?.display_name}
        size={AVATAR_SIZE}
        userId={user?.id}
        square={isOrg}
      />
      {isPremium && (
        <View style={s.premiumDot}>
          <Ionicons name="diamond" size={9} color="#fff" />
        </View>
      )}
    </TouchableOpacity>
  );

  // Settings and the cover editor float on the cover, exactly like the public
  // profile's controls.
  const renderHeroControls = () => (
    <>
      <FloatingGlassSurface style={s.navBtn} contentStyle={s.navBtnContent} cornerRadius={NAV_BTN_SIZE / 2}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("profile.settings")}
          onPress={() => router.push("/settings" as any)}
          activeOpacity={0.7}
          style={s.navBtnPress}
        >
          <Ionicons name="settings-outline" size={19} color={isDark ? "#FFFFFF" : "#000000"} />
        </TouchableOpacity>
      </FloatingGlassSurface>
      <FloatingGlassSurface style={s.navBtn} contentStyle={s.navBtnContent} cornerRadius={NAV_BTN_SIZE / 2}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Edit profile cover"
          onPress={() => router.push("/profile/edit")}
          activeOpacity={0.7}
          style={s.navBtnPress}
        >
          <Ionicons name="camera" size={18} color={isDark ? "#FFFFFF" : "#000000"} />
        </TouchableOpacity>
      </FloatingGlassSurface>
    </>
  );

  const renderProfileIdentity = () => {
    const identityColor = colors.text;
    const secondaryColor = colors.textMuted;
    const businessColor = Colors.gold;

    return (
      <View style={s.profileIdentity}>
        <View style={s.nameRow}>
          <UserName
            userId={profile?.id}
            name={profile?.display_name || t("common.user")}
            style={[s.displayName, { color: identityColor }]}
            numberOfLines={1}
          />
          <VerifiedBadge
            isVerified={isVerifiedCreator || !!profile?.is_verified}
            isOrganizationVerified={profile?.is_organization_verified}
            size={16}
          />
        </View>

        <View style={s.handleRow}>
          <TouchableOpacity
            onPress={() => profile?.handle && showHandlePurchase(profile.handle)}
            activeOpacity={0.7}
            style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1, minWidth: 0 }}
          >
            {purchaseLoading && <ActivityIndicator size="small" color={secondaryColor} style={{ marginRight: 4 }} />}
            <Text style={[s.handle, { color: secondaryColor }]} numberOfLines={1}>
              @{profile?.handle || t("common.handle")}
            </Text>
            <Ionicons name="information-circle" size={12} color={secondaryColor} style={{ opacity: 0.8 }} />
          </TouchableOpacity>

          {profile?.is_organization_verified && (
            <View style={[s.businessChip, { backgroundColor: businessColor + "20" }]}>
              <Ionicons name="briefcase" size={10} color={businessColor} />
              <Text style={[s.businessChipText, { color: businessColor }]}>{t("common.business")}</Text>
            </View>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: isDesktopShell ? "transparent" : colors.background }}>
      <StatusBar
        style={
          profile?.banner_url
            ? profileStatusTone === "light" ? "dark" : "light"
            : isDark ? "light" : "dark"
        }
      />
      <ScrollView
        style={{ flex: 1 }}
        {...(Platform.OS === "web" ? ({ dataSet: { "afu-scroll": "me" } } as any) : {})}
        contentContainerStyle={[s.content, {
          paddingTop: 0,
          paddingBottom: insets.bottom + 96,
          alignSelf: "center",
          width: "100%",
        }]}
        showsVerticalScrollIndicator={false}
      >

        {/* ── Hero — the same composition as the public profile ───────────── */}
        {profile?.banner_url ? (
          <ProfileCover
            uri={profile.banner_url}
            fadeToColor={colors.background}
            fadeSolidInset={STAT_ROW_H / 2 + 4}
            showTopFade={profileStatusTone === "dark"}
            style={[s.coverWrap, { height: profileCoverHeight }]}
          >
            <View style={[s.navRow, { top: navTop }]}>{renderHeroControls()}</View>
            {renderProfileAvatar("cover")}
          </ProfileCover>
        ) : (
          <View style={[s.noCoverNavRow, { paddingTop: navTop }]}>{renderHeroControls()}</View>
        )}

        <View style={[s.identityBand, profile?.banner_url && s.identityBandWithCover]}>
          <View style={[s.identityTopRow, profile?.banner_url && s.identityTopRowOnCover]}>
            {profile?.banner_url ? <View style={s.coverAvatarSpacer} /> : renderProfileAvatar("inline")}
            <View style={[s.statsRow, profile?.banner_url && s.statsRowOnSeam]}>
              {[
                {
                  label: "profile.posts", count: postCount,
                  onPress: () => router.push("/my-posts"),
                },
                {
                  label: "profile.followers", count: followerCount,
                  onPress: () => profile?.id && router.push({ pathname: "/followers", params: { userId: profile.id, type: "followers", ownerHandle: profile.handle } } as any),
                },
                {
                  label: "profile.following", count: followingCount,
                  onPress: () => profile?.id && router.push({ pathname: "/followers", params: { userId: profile.id, type: "following", ownerHandle: profile.handle } } as any),
                },
              ].map((stat) => (
                <TouchableOpacity key={stat.label} style={s.statCell} onPress={stat.onPress} activeOpacity={0.65}>
                  <Text style={[s.statNum, { color: colors.text }]}>{formatCompactNumber(stat.count, preferredLang)}</Text>
                  <Text style={[s.statLabel, { color: colors.text }]}>{t(stat.label)}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {renderProfileIdentity()}

          {!!profile?.bio && (
            <Text style={[s.bio, { color: colors.text }]} numberOfLines={4}>{profile.bio}</Text>
          )}

          <View style={s.actionGrid}>
            {([
              { icon: "create", label: "profile.edit_profile", primary: true, onPress: () => router.push("/profile/edit") },
              { icon: "person", label: "profile.my_profile", onPress: () => profile?.handle && navigateToProfile(profile.handle, true).catch(() => {}) },
              { icon: "qr-code", label: "profile.qr_code", onPress: () => router.push("/app/afuqr" as any) },
              { icon: "card", label: "profile.digital_id", onPress: () => router.push("/digital-id" as any) },
            ] as { icon: string; label: string; primary?: boolean; onPress: () => void }[]).map((a) => (
              <TouchableOpacity
                key={a.label}
                style={[s.actionBtn, {
                  backgroundColor: a.primary ? accent : isDark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.055)",
                }]}
                onPress={a.onPress}
                activeOpacity={0.85}
              >
                <Ionicons name={a.icon as any} size={16} color={a.primary ? "#FFFFFF" : colors.text} />
                <Text style={[s.actionBtnText, { color: a.primary ? "#FFFFFF" : colors.text }]} numberOfLines={1}>{t(a.label)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* ── ACoin balance ─────────────────────────────────────────────── */}
        <TouchableOpacity
          style={[s.acoinCard, {
            backgroundColor: Colors.gold + (isDark ? "14" : "12"),
            borderColor: Colors.gold + "26",
          }]}
          onPress={() => router.push("/prestige")}
          activeOpacity={0.85}
        >
          <View style={[s.acoinIconWrap, { backgroundColor: Colors.gold + "1F" }]}>
            <Text style={s.acoinEmoji}>🪙</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[s.acoinBalance, { color: Colors.gold }]}>{formatCompactNumber(acoin, preferredLang)} {t("profile.acoin_balance")}</Text>
            <Text style={[s.acoinSub, { color: colors.textMuted }]}>{t("profile.activity_unlocks")}</Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color={Colors.gold + "80"} />
        </TouchableOpacity>

        {/* ── Favorite song (only when one is saved) ──────────────────────── */}
        {favoriteTrack ? (
          <View style={{ marginTop: 14, marginHorizontal: GUTTER }}>
            <FavoriteSongCard
              track={favoriteTrack}
              isOwn
              onEdit={() => setFavoritePickerOpen(true)}
            />
          </View>
        ) : null}

        {/* ── Profile Completion ──────────────────────────────────────────── */}
        <ProfileCompletionBar profile={profile} isPremium={isPremium} colors={colors} accent={accent} flat={isDesktopShell} />

        {/* ── Premium ─────────────────────────────────────────────────────── */}
        {!isPremium ? (
          <TouchableOpacity
            style={[s.premiumBanner, { backgroundColor: isDark ? "#0f1923" : "#1A1208", borderColor: Colors.gold + "33" }]}
            onPress={() => router.push("/premium")}
            activeOpacity={0.88}
          >
            <View style={[s.premiumIconWrap, { backgroundColor: "#FFD60A18" }]}>
              <Ionicons name="diamond" size={20} color="#FFD60A" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.premiumTitle}>{t("profile.upgrade_to_premium")}</Text>
              <Text style={s.premiumSub}>{t("profile.verified_perks")}</Text>
            </View>
            <View style={[s.premiumChip, { backgroundColor: "#FFD60A22" }]}>
              <Text style={s.premiumChipText}>{t("profile.upgrade")}</Text>
            </View>
          </TouchableOpacity>
        ) : (
          <View style={{ marginTop: 14 }}>
            <MenuCard colors={colors} flat={isDesktopShell}>
              <MenuItem
                icon="diamond"
                iconColor={Colors.gold}
                label="profile.premium_active"
                value={planLabel}
                onPress={() => router.push("/premium")}
                colors={colors}
              />
            </MenuCard>
          </View>
        )}

        {/* ── My Content ─────────────────────────────────────────────────── */}
        <View>
           <SectionLabel icon="grid-outline" label="profile.my_content" colors={colors} flat={isDesktopShell} ruleColor={ruleColor} />
          <MenuCard colors={colors} flat={isDesktopShell}>
            <MenuItem
              icon="grid"
              iconColor={accent}
               label="profile.my_posts"
                value={t("common.posts_count", { count: formatCompactNumber(postCount, preferredLang) })}
              onPress={() => router.push("/my-posts")}
              showSeparator
              colors={colors}
            />
            <MenuItem
              icon="bookmark"
              iconColor={accent}
               label="profile.saved_posts"
              onPress={() => router.push("/app/afusaved" as any)}
              showSeparator
              colors={colors}
            />
            <MenuItem
              icon="time"
              iconColor={accent}
               label="profile.watch_history"
              onPress={() => router.push("/watch-history" as any)}
              showSeparator
              colors={colors}
            />
          </MenuCard>
        </View>

        {/* ── Social & Growth ─────────────────────────────────────────────── */}
        <View>
           <SectionLabel icon="sparkles-outline" label="profile.social_growth" colors={colors} flat={isDesktopShell} ruleColor={ruleColor} />
          <MenuCard colors={colors} flat={isDesktopShell}>
            <MenuItem
              icon="trophy"
              iconColor={accent}
               label="profile.prestige_rewards"
               badge="common.new"
              onPress={() => router.push("/prestige")}
              showSeparator
              colors={colors}
            />
            <MenuItem
              icon="ribbon"
              iconColor={accent}
               label="profile.achievements"
              onPress={() => router.push("/achievements" as any)}
              colors={colors}
            />
          </MenuCard>
        </View>

      </ScrollView>

      <AvatarViewer
        visible={avatarOpen}
        uri={profile?.avatar_url}
        name={profile?.display_name || undefined}
        onClose={() => setAvatarOpen(false)}
      />

      <FavoriteSongPickerModal
        visible={favoritePickerOpen}
        currentTrackId={favoriteTrack?.id ?? null}
        onClose={() => setFavoritePickerOpen(false)}
        onSaved={(track) => setFavoriteTrack(track)}
      />

      <QRPosterSheet
        visible={qrPosterOpen}
        onClose={() => setQrPosterOpen(false)}
        userId={profile?.id}
        displayName={profile?.display_name || t("common.afuchat_user")}
        handle={profile?.handle || t("common.user")}
        avatarUrl={profile?.avatar_url || null}
        afuId={afuId}
        isVerified={isVerifiedCreator || !!profile?.is_verified}
        isOrgVerified={!!profile?.is_organization_verified}
      />

      {/* ── Username Purchase Details Modal ─────────────────────────────── */}
      <Modal visible={!!purchasePopup} transparent animationType="none" onRequestClose={() => setPurchasePopup(null)}>
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}
          activeOpacity={1}
          onPress={() => setPurchasePopup(null)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{ width: "82%", backgroundColor: colors.surface, borderRadius: 22, padding: 24, borderWidth: 0.5, borderColor: colors.border, gap: 16 }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: 17, fontFamily: "Inter_700Bold", color: colors.text }}>{t("common.username_details")}</Text>
              <TouchableOpacity onPress={() => setPurchasePopup(null)} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <View style={{ alignItems: "center", paddingVertical: 8 }}>
              <View style={{ backgroundColor: accent + "18", paddingHorizontal: 20, paddingVertical: 10, borderRadius: 24 }}>
                <Text style={{ fontSize: 26, fontFamily: "Inter_700Bold", color: accent }}>@{purchasePopup?.handle}</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 8 }}>
                <Ionicons name="storefront" size={13} color="#34C759" />
                <Text style={{ fontSize: 12, fontFamily: "Inter_500Medium", color: "#34C759" }}>{t("common.purchased_from_marketplace")}</Text>
              </View>
            </View>
            <View style={{ gap: 12, backgroundColor: colors.backgroundSecondary, borderRadius: 14, padding: 14 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                  <Ionicons name="cash" size={16} color={colors.icon} />
                  <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.textSecondary }}>{t("common.price_paid")}</Text>
                </View>
                <Text style={{ fontSize: 15, fontFamily: "Inter_700Bold", color: "#FFD60A" }}>🪙 {purchasePopup?.price.toLocaleString()} ACoin</Text>
              </View>
              <View style={{ height: 0.5, backgroundColor: colors.border }} />
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                  <Ionicons name="calendar" size={16} color={colors.icon} />
                  <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.textSecondary }}>{t("common.purchased_on")}</Text>
                </View>
                <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.text }}>{purchasePopup ? fmtDate(purchasePopup.purchasedAt) : t("common.not_available")}</Text>
              </View>
              {purchasePopup?.sellerHandle && (
                <>
                  <View style={{ height: 0.5, backgroundColor: colors.border }} />
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                      <Ionicons name="person" size={16} color={colors.icon} />
                      <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.textSecondary }}>{t("common.sold_by")}</Text>
                    </View>
                    <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.text }}>@{purchasePopup.sellerHandle}</Text>
                  </View>
                </>
              )}
            </View>
            <TouchableOpacity
              onPress={() => setPurchasePopup(null)}
              style={{ backgroundColor: accent, borderRadius: 16, paddingVertical: 12, alignItems: "center" }}
            >
              <Text style={{ color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 15 }}>{t("common.done")}</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  content: { gap: 0, paddingHorizontal: 0 },

  // Hero — cover, floating controls, avatar over the edge, counters on the seam
  coverWrap: { width: "100%", overflow: "visible", zIndex: 2, elevation: 2 },
  navRow: {
    position: "absolute",
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    zIndex: 3,
  },
  noCoverNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  navBtn: { width: NAV_BTN_SIZE, height: NAV_BTN_SIZE, borderRadius: NAV_BTN_SIZE / 2, flexShrink: 0 },
  navBtnContent: { flex: 1 },
  navBtnPress: { flex: 1, alignItems: "center", justifyContent: "center" },

  identityBand: { paddingHorizontal: GUTTER, paddingBottom: 14, gap: 8 },
  // The cover paints above the page, so the band sits on top of it for the
  // counters that straddle the cover edge to stay visible.
  identityBandWithCover: { paddingTop: 0, zIndex: 3, elevation: 3 },
  identityTopRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: AVATAR_SIZE + 6 },
  identityTopRowOnCover: { minHeight: 0, height: AVATAR_OVERHANG, alignItems: "flex-start", zIndex: 3, elevation: 3 },
  coverAvatarOnly: {
    position: "absolute",
    left: GUTTER,
    bottom: -AVATAR_OVERHANG,
    zIndex: 3,
    elevation: 3,
    width: AVATAR_SIZE + 6,
    height: AVATAR_SIZE + 6,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarShell: {
    width: AVATAR_SIZE + 6,
    height: AVATAR_SIZE + 6,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  coverAvatarSpacer: { width: AVATAR_SIZE + 6 },
  statsRow: { flex: 1, flexDirection: "row", alignItems: "center", minWidth: 0 },
  statsRowOnSeam: {
    position: "absolute",
    left: AVATAR_SIZE + 6 + 12,
    right: 0,
    top: -STAT_ROW_H / 2,
    height: STAT_ROW_H,
    flexDirection: "row",
    alignItems: "center",
  },
  profileIdentity: { minWidth: 0, gap: 4 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 },
  displayName: { fontSize: 19, fontFamily: "Inter_700Bold", letterSpacing: -0.2, flexShrink: 1, minWidth: 0 },
  handleRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  handle: { fontSize: 12.5, fontFamily: "Inter_600SemiBold", flexShrink: 1, minWidth: 0 },
  bio: { fontSize: 14.5, fontFamily: "Inter_400Regular", lineHeight: 21, paddingTop: 2 },
  actionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4, maxWidth: 560 },
  actionBtn: {
    flexBasis: "48%",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  actionBtnText: { fontSize: 13.5, fontFamily: "Inter_700Bold", flexShrink: 1 },
  premiumDot: { position: "absolute", bottom: -2, right: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: "#FFD60A", alignItems: "center", justifyContent: "center" },
  businessChip: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  businessChipText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },

  // ACoin balance — one quiet gold card under the hero
  acoinCard: {
    marginTop: 4,
    marginHorizontal: GUTTER,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  acoinIconWrap: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  acoinEmoji: { fontSize: 15 },
  acoinBalance: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  acoinSub: { fontSize: 10.5, fontFamily: "Inter_400Regular", marginTop: 2 },

  // Counters — big numbers with bold labels, exactly like the profile
  statCell: { flex: 1, alignItems: "center", gap: 3 },
  statNum: { fontSize: 23, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  statLabel: { fontSize: 12.5, fontFamily: "Inter_700Bold", letterSpacing: 0.1 },

  // Premium banner
  premiumBanner: {
    marginTop: 14,
    marginHorizontal: GUTTER,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    borderRadius: 16,
    borderWidth: 0.5,
    overflow: "hidden",
  },
  premiumIconWrap: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  premiumTitle: { color: "#FFD60A", fontSize: 15, fontFamily: "Inter_700Bold" },
  premiumSub: { color: "rgba(255,255,255,0.45)", fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  premiumChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  premiumChipText: { color: "#FFD60A", fontSize: 12, fontFamily: "Inter_600SemiBold" },
});
