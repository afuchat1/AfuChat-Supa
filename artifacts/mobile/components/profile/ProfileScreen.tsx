import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { OptimizedImage as Image } from "@/components/ui/OptimizedImage";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { GlassBackButton } from "@/components/ui/GlassBackButton";
import { FloatingGlassSurface } from "@/components/ui/FloatingNavSurface";
import { StatusBar } from "expo-status-bar";
import { supabase } from "@/lib/supabase";
import { postKey } from "@/lib/postSlug";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/context/LanguageContext";
import { Avatar } from "@/components/ui/Avatar";
import VerifiedBadge from "@/components/ui/VerifiedBadge";
import UserName from "@/components/ui/UserName";
import { ProfileNotFoundView } from "@/app/profile-not-found";
import { ProfilePrivateView } from "@/app/profile-private";
import { ContactProfileSkeleton } from "@/components/ui/Skeleton";
import { getProfileCache, setProfileCache } from "@/lib/profileCache";
import { findDirectChatId } from "@/lib/directChat";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { showAlert } from "@/lib/alert";
import { showToast } from "@/lib/toast";
import * as Haptics from "@/lib/haptics";
import * as Clipboard from "expo-clipboard";
import { getPrestigeTier } from "@/lib/prestige";
import { openExternalLink } from "@/lib/openExternalLink";
import { ProfileCover } from "@/components/profile/ProfileCover";
import { PROFILE_COVER_DISPLAY_HEIGHT } from "@/lib/profileCoverCrop";
import Colors from "@/constants/colors";
import { useProfileCoverTone } from "@/hooks/useProfileCoverTone";
import { FavoriteSongCard } from "@/components/music/FavoriteSongCard";
import { UsernameOwnershipSheet } from "@/components/profile/UsernameOwnershipSheet";
import { getFavoriteMusicTrack } from "@/lib/afuMusic";
import type { AfuMusicTrack } from "@/modules/afumusic";

// ─── Types ────────────────────────────────────────────────────────────────────

type FullProfile = {
  id: string;
  display_name: string;
  handle: string;
  avatar_url: string | null;
  banner_url: string | null;
  bio: string | null;
  is_verified: boolean;
  is_organization_verified: boolean;
  is_business_mode: boolean;
  is_private: boolean;
  country: string | null;
  website_url: string | null;
  xp: number;
  current_grade: string | null;
  acoin: number;
  last_seen: string | null;
  show_online_status: boolean;
  created_at: string | null;
  favorite_track_id?: string | null;
};

type Counts = { followers: number; following: number; posts: number };
type GridPost = { id: string; image_url: string | null; article_cover_url: string | null; video_url: string | null; post_type: string | null; content?: string | null; article_title?: string | null; view_count?: number | null; like_count?: number | null; comment_count?: number | null };
type MutualUser = { id: string; handle: string; avatar_url: string | null };
type ExpandUser = {
  id: string; display_name: string; handle: string; avatar_url: string | null; bio: string | null;
  is_verified: boolean; is_organization_verified: boolean; acoin: number;
  follower_count?: number | null; following_count?: number | null; post_count?: number | null;
};
type TabId = "posts" | "articles" | "videos";

// ─── Constants ────────────────────────────────────────────────────────────────

const { width: SW } = Dimensions.get("window");
const AVATAR_SIZE = 80;
// Back and options controls share one size so the header reads as a matched pair.
const NAV_BTN_SIZE = 40;
const NAV_ROW_TOP_GAP = 6;      // safe area → controls
const NAV_TO_AVATAR_GAP = 10;   // controls → avatar
const AVATAR_RISE = AVATAR_SIZE / 2 + 2; // how far the avatar rises into the cover
const AVATAR_OFFSET = 16; // how far avatar sticks below banner
const AVATAR_OVERHANG = AVATAR_SIZE / 2 + 4; // avatar drop below the cover edge
const STAT_ROW_H = 50; // counters row height — centred on the cover edge
const GRID_PAD = 12;  // outer margin of the photo grid
const GRID_GAP = 8;   // space between grid cards
const CELL = Math.floor((SW - GRID_PAD * 2 - GRID_GAP * 2) / 3);
const CELL_H = Math.round(CELL * 1.28); // cards are taller than wide

const MONTHS = ["January","February","March","April","May","June",
                "July","August","September","October","November","December"];

const XP_GRADES: { name: string; min: number; max: number; color: string }[] = [
  { name: "Rookie",   min: 0,         max: 500,       color: "#8E8E93" },
  { name: "Starter",  min: 500,       max: 2_000,     color: "#34C759" },
  { name: "Active",   min: 2_000,     max: 8_000,     color: "#007AFF" },
  { name: "Achiever", min: 8_000,     max: 25_000,    color: "#5856D6" },
  { name: "Rising",   min: 25_000,    max: 75_000,    color: "#FF9500" },
  { name: "Elite",    min: 75_000,    max: 200_000,   color: "#FF3B30" },
  { name: "Expert",   min: 200_000,   max: 500_000,   color: "#AF52DE" },
  { name: "Master",   min: 500_000,   max: 1_000_000, color: "#D4A853" },
  { name: "Legend",   min: 1_000_000, max: 2_500_000, color: "#FF9500" },
  { name: "Mythic",   min: 2_500_000, max: Infinity,  color: "#FF2D55" },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

// Each post type has its own detail route; the grid and the trending card share it.
function postDest(item: GridPost) {
  if (item.post_type === "video")   return { pathname: "/video/[id]",   params: { id: postKey(item) } };
  if (item.post_type === "article") return { pathname: "/article/[id]", params: { id: postKey(item) } };
  return { pathname: "/post/[id]", params: { id: postKey(item) } };
}

function joinedLabel(ts: string | null) {
  if (!ts) return "";
  const d = new Date(ts);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function xpInfo(xp: number, gradeName: string | null) {
  const stored = XP_GRADES.find(g => g.name === gradeName);
  const earned = XP_GRADES.find(g => xp >= g.min && xp < g.max) ?? XP_GRADES[0];
  // The stored grade can lag behind the XP total, so only trust it while the
  // XP still falls inside that grade's range.
  const g = stored && xp >= stored.min && xp < stored.max ? stored : earned;
  const progress = g.max === Infinity ? 1 : Math.min(1, Math.max(0, (xp - g.min) / (g.max - g.min)));
  return { grade: g, progress, pct: Math.round(progress * 100) };
}

function lastSeenLabel(ts: string | null, showOnline: boolean) {
  if (!showOnline || !ts) return { text: "", online: false };
  const ms = Date.now() - new Date(ts).getTime();
  if (ms < 2 * 60_000)  return { text: "Online now", online: true };
  if (ms < 3_600_000)   return { text: "last seen recently", online: false };
  if (ms < 86_400_000)  return { text: `last seen ${Math.floor(ms / 3_600_000)}h ago`, online: false };
  return { text: `last seen ${Math.floor(ms / 86_400_000)}d ago`, online: false };
}

function hex2rgba(hex: string, alpha: number) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export function ProfileScreen({
  profileId,
  onLoaded,
}: {
  profileId?: string;
  /** Fired once the profile row is available (used to canonicalise legacy URLs). */
  onLoaded?: (profile: { id: string; handle: string }) => void;
} = {}) {
  const params = useLocalSearchParams<{
    id?: string; init_name?: string; init_handle?: string;
    init_avatar?: string; init_verified?: string; init_org_verified?: string;
  }>();
  // The screen is addressed by handle (/@name) on public links; callers that
  // already resolved the row pass its id directly.
  const id = profileId ?? params.id;
  const init_handle = params.init_handle;
  // Keep the callback out of effect dependencies so an inline prop never
  // re-runs the profile fetch.
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;
  const { colors, accent, isDark } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const topInset = Platform.OS === "web" ? Math.max(insets.top, 67) : insets.top;
  const isSelf = user?.id === id;
  const { t } = useLanguage();

  // ── State ─────────────────────────────────────────────────────────────────
  const cached = id ? getProfileCache(id) : null;
  const [profile,       setProfile]       = useState<FullProfile | null>(cached as FullProfile | null);
  const [counts,        setCounts]        = useState<Counts>({ followers: 0, following: 0, posts: 0 });
  const [loading,       setLoading]       = useState(!cached);
  const [notFound,      setNotFound]      = useState(false);
  const [isFollowing,   setIsFollowing]   = useState(false);
  const [theyFollowMe,  setTheyFollowMe]  = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [aliases,       setAliases]       = useState<string[]>([]);
  const [ownershipHandle, setOwnershipHandle] = useState<string | null>(null);
  const [mainPurchased,   setMainPurchased]   = useState(false);
  const [ownershipFor,    setOwnershipFor]    = useState<string | null>(null);
  const [mutuals,         setMutuals]         = useState<MutualUser[]>([]);
  const [mutualTotal,     setMutualTotal]     = useState(0);
  const [mutualDismissed, setMutualDismissed] = useState(false);
  const [mutualExpanded,  setMutualExpanded]  = useState(false);
  const [favoriteTrack,   setFavoriteTrack]   = useState<AfuMusicTrack | null>(null);
  const [allGridPosts,  setAllGridPosts]  = useState<GridPost[]>([]);
  const [gridLoading,   setGridLoading]   = useState(false);
  const [activeTab,         setActiveTab]         = useState<TabId>("posts");
  const [avatarModalVisible, setAvatarModalVisible] = useState(false);
  const [expandedStat,      setExpandedStat]      = useState<"followers" | "following" | null>(null);
  const [expandedUsers,     setExpandedUsers]     = useState<ExpandUser[]>([]);
  const [expandedLoading,   setExpandedLoading]   = useState(false);
  const [expandedFollowIds, setExpandedFollowIds] = useState<Set<string>>(new Set());
  const [expandedToggling,  setExpandedToggling]  = useState<string | null>(null);
  const profileStatusTone = useProfileCoverTone(profile?.banner_url, "status");

  // ── Load profile ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!id) { setNotFound(true); setLoading(false); return; }
    (async () => {
      const [pRes, flrRes, flgRes, psRes, iFlwRes, theyRes] = await Promise.all([
        supabase.from("profiles")
          .select("id,display_name,handle,avatar_url,banner_url,bio,is_verified,is_organization_verified,is_business_mode,is_private,country,website_url,xp,current_grade,acoin,last_seen,show_online_status,created_at,favorite_track_id")
          .eq("id", id).maybeSingle(),
        supabase.from("follows").select("id",{count:"exact",head:true}).eq("following_id", id),
        supabase.from("follows").select("id",{count:"exact",head:true}).eq("follower_id", id),
        supabase.from("posts").select("id",{count:"exact",head:true}).eq("author_id", id).in("visibility",["public","followers"]),
        user ? supabase.from("follows").select("id").eq("follower_id", user.id).eq("following_id", id).maybeSingle() : { data: null },
        user ? supabase.from("follows").select("id").eq("follower_id", id).eq("following_id", user.id).maybeSingle() : { data: null },
      ]);
      if (!pRes.data) { setNotFound(true); setLoading(false); return; }
      const p = pRes.data as FullProfile;
      setProfile(p); setProfileCache(p.id, p as any);
      if (p.handle) onLoadedRef.current?.({ id: p.id, handle: p.handle });
      setCounts({ followers: flrRes.count ?? 0, following: flgRes.count ?? 0, posts: psRes.count ?? 0 });
      setIsFollowing(!!(iFlwRes as any)?.data);
      setTheyFollowMe(!!(theyRes as any)?.data);
      setLoading(false);
    })().catch(() => setLoading(false));
  }, [id, user?.id]);

  // ── Is the profile's main handle a marketplace purchase? ──────────────────
  // Drives the collectible badge and whether tapping the handle opens the
  // ownership sheet or copies it.
  const mainHandle = profile?.handle ?? null;
  // Never carry an open ownership sheet over to another profile.
  useEffect(() => {
    setOwnershipHandle(null);
  }, [id]);
  useEffect(() => {
    setOwnershipFor(null);
    setMainPurchased(false);
    if (!mainHandle) return;
    let active = true;
    (async () => {
      const { data } = await supabase.rpc("get_username_ownership", { p_handle: mainHandle });
      if (!active) return;
      setMainPurchased((data as { price?: number | null } | null)?.price != null);
      setOwnershipFor(mainHandle);
    })().catch(() => {});
    return () => {
      active = false;
    };
  }, [mainHandle]);

  // ── Load the profile's favorite song (only when one is saved) ─────────────
  const favoriteTrackId = profile?.favorite_track_id ?? null;
  const favoriteVisible = !!favoriteTrackId && (!profile?.is_private || isSelf || isFollowing);
  useEffect(() => {
    if (!id || !favoriteVisible) { setFavoriteTrack(null); return; }
    let active = true;
    getFavoriteMusicTrack(id)
      .then((track) => { if (active) setFavoriteTrack(track); })
      .catch(() => { if (active) setFavoriteTrack(null); });
    return () => { active = false; };
  }, [favoriteVisible, id]);

  // ── Load aliases + mutuals ────────────────────────────────────────────────
  useEffect(() => {
    if (!id || loading || typeof profile?.is_private !== "boolean") return;
    setMutualExpanded(false);
    (async () => {
      const dismissed = await AsyncStorage.getItem(`afu_mutuals_dismissed_${id}`).catch(() => null);
      setMutualDismissed(dismissed === "1");

      const { data: aliasData } = await supabase.from("owned_usernames")
        .select("handle").eq("owner_id", id).limit(8);
      setAliases((aliasData ?? []).map((a: any) => a.handle).filter((h: string) => h !== profile?.handle));
      if (user && !isSelf) {
        const { data: myFlwData } = await supabase.from("follows").select("following_id").eq("follower_id", user.id);
        const myIds = (myFlwData ?? []).map((f: any) => f.following_id);
        if (myIds.length > 0) {
          const { data: mData } = await supabase.from("follows")
            .select("follower_id, profiles!follows_follower_id_fkey(id,handle,avatar_url,display_name)")
            .eq("following_id", id).in("follower_id", myIds).limit(10);
          const list: MutualUser[] = (mData ?? []).map((m: any) => ({
            id: m.follower_id,
            handle: m.profiles?.handle ?? "",
            avatar_url: m.profiles?.avatar_url ?? null,
            display_name: m.profiles?.display_name ?? null,
          })).filter((m: MutualUser) => m.handle);
          setMutuals(list);
          setMutualTotal(list.length);
        }
      }
    })().catch(() => {});
  }, [id, loading, user?.id, isSelf, profile?.handle, profile?.is_private]);

  // ── Load grid (fetch all post types once so tab switching is instant) ────
  useEffect(() => {
    if (!id || loading || typeof profile?.is_private !== "boolean") return;
    if (profile.is_private && !isSelf && !isFollowing) {
      setAllGridPosts([]);
      setGridLoading(false);
      return;
    }
    setGridLoading(true);
    supabase.from("posts")
      .select("id,slug,public_number,image_url,article_cover_url,video_url,post_type,content,article_title,view_count,like_count")
      .eq("author_id", id)
      .or("visibility.eq.public,visibility.eq.followers,visibility.is.null")
      .order("created_at", { ascending: false })
      .limit(90)
      .then(async ({ data }) => {
        const posts = (data as GridPost[]) ?? [];
        setAllGridPosts(posts);
        setGridLoading(false);
        // Comment counts come from post_replies; tally them for the loaded posts.
        if (posts.length === 0) return;
        const { data: replyRows } = await supabase
          .from("post_replies").select("post_id").in("post_id", posts.map(p => p.id));
        if (!replyRows) return;
        const counts: Record<string, number> = {};
        for (const r of replyRows as any[]) counts[r.post_id] = (counts[r.post_id] ?? 0) + 1;
        setAllGridPosts(prev => prev.map(p => ({ ...p, comment_count: counts[p.id] ?? 0 })));
      }, () => { setAllGridPosts([]); setGridLoading(false); });
  }, [id, loading, profile?.is_private, isFollowing, isSelf]);

  // ── Derive visible posts for the active tab (instant, no network) ─────────
  const gridPosts = React.useMemo(() => {
    if (activeTab === "videos")   return allGridPosts.filter(p => p.post_type === "video");
    if (activeTab === "articles") return allGridPosts.filter(p => p.post_type === "article");
    return allGridPosts.filter(p => !p.post_type || p.post_type === "post" || p.post_type === "text");
  }, [allGridPosts, activeTab]);

  // ── Trending picks: the tab's three strongest posts that have an image ────
  // Text-only posts are never highlighted — the card is a row of artwork.
  const trendingPicks = React.useMemo(() => {
    const score = (p: GridPost) =>
      (p.view_count ?? 0) + (p.like_count ?? 0) * 3 + (p.comment_count ?? 0) * 5;
    return gridPosts
      .filter(p => !!(p.article_cover_url || p.image_url))
      .sort((a, b) => score(b) - score(a))
      .slice(0, 3);
  }, [gridPosts]);

  // ── Grid: everything the Trending row is not already highlighting ─────────
  const visibleGridPosts = React.useMemo(() => {
    if (trendingPicks.length !== 3) return gridPosts;
    const picked = new Set(trendingPicks.map(p => p.id));
    return gridPosts.filter(p => !picked.has(p.id));
  }, [gridPosts, trendingPicks]);


  // ── Follow ────────────────────────────────────────────────────────────────
  const handleFollow = useCallback(async () => {
    if (!user || !id || followLoading || isSelf) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setFollowLoading(true);
    try {
      if (isFollowing) {
        await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", id);
        setIsFollowing(false); setCounts(c => ({ ...c, followers: Math.max(0, c.followers - 1) }));
      } else {
        await supabase.from("follows").insert({ follower_id: user.id, following_id: id });
        setIsFollowing(true); setCounts(c => ({ ...c, followers: c.followers + 1 }));
      }
    } catch { showToast("Could not update follow status", { type: "error" }); }
    finally { setFollowLoading(false); }
  }, [user, id, isFollowing, followLoading, isSelf]);

  // ── Inline followers/following expansion ──────────────────────────────────
  const handleExpandStat = useCallback(async (type: "followers" | "following") => {
    if (expandedStat === type) { setExpandedStat(null); return; }
    setExpandedStat(type);
    setExpandedUsers([]);
    setExpandedLoading(true);
    try {
      const followCol  = type === "followers" ? "following_id" : "follower_id";
      const joinCol    = type === "followers" ? "follower_id"  : "following_id";
      const profileKey = type === "followers" ? "follower"     : "following";
      const fkName     = type === "followers"
        ? "follows_follower_id_fkey"
        : "follows_following_id_fkey";

      const { data: rows } = await supabase
        .from("follows")
        .select(`${joinCol}, ${profileKey}:profiles!${fkName}(id,display_name,handle,avatar_url,bio,is_verified,is_organization_verified,acoin,follower_count,following_count)`)
        .eq(followCol, id)
        .order("created_at", { ascending: false })
        .limit(6);

      const profiles: ExpandUser[] = (rows ?? [])
        .map((r: any) => r[profileKey])
        .filter(Boolean) as ExpandUser[];

      // Post counts for the listed people, one lightweight count per profile.
      if (profiles.length > 0) {
        const postCounts = await Promise.all(
          profiles.map((p) =>
            supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", p.id),
          ),
        );
        postCounts.forEach((res, i) => { profiles[i].post_count = res.count ?? 0; });
      }

      setExpandedUsers([...profiles]);

      if (user && profiles.length > 0) {
        const ids = profiles.map((p) => p.id);
        const { data: myFlw } = await supabase
          .from("follows")
          .select("following_id")
          .eq("follower_id", user.id)
          .in("following_id", ids);
        if (myFlw) setExpandedFollowIds(new Set(myFlw.map((f: any) => f.following_id)));
      }
    } catch {}
    setExpandedLoading(false);
  }, [id, expandedStat, user]);

  const handleExpandFollow = useCallback(async (targetId: string) => {
    if (!user || expandedToggling) return;
    setExpandedToggling(targetId);
    const isNowFollowing = expandedFollowIds.has(targetId);
    if (isNowFollowing) {
      await supabase.from("follows").delete().eq("follower_id", user.id).eq("following_id", targetId);
      setExpandedFollowIds((prev) => { const s = new Set(prev); s.delete(targetId); return s; });
    } else {
      await supabase.from("follows").insert({ follower_id: user.id, following_id: targetId });
      setExpandedFollowIds((prev) => new Set(prev).add(targetId));
    }
    setExpandedToggling(null);
  }, [user, expandedFollowIds, expandedToggling]);

  // ── Message ───────────────────────────────────────────────────────────────
  const handleMessage = useCallback(async () => {
    if (!user || !id) return;
    Haptics.selectionAsync();
    // Existing conversations open normally; otherwise a local draft opens and
    // the direct chat is only created once the user sends the first message,
    // so visiting a profile and leaving writes nothing.
    const existingChatId = await findDirectChatId(id);
    router.push(
      existingChatId
        ? {
            pathname: "/chat/[id]",
            params: {
              id: existingChatId,
              otherName: profile?.display_name ?? "",
              otherAvatar: profile?.avatar_url ?? "",
              otherId: id,
            },
          }
        : {
            pathname: "/chat/[id]",
            params: {
              id: "draft",
              contactId: id,
              contactName: profile?.display_name ?? "",
              contactAvatar: profile?.avatar_url ?? "",
            },
          },
    );
  }, [user, id, profile?.display_name, profile?.avatar_url]);

  // ── Share profile ─────────────────────────────────────────────────────────
  const handleShareProfile = useCallback(async () => {
    const handle  = profile?.handle ?? id;
    const name    = profile?.display_name ?? handle;
    const url     = `https://afuchat.com/@${handle}`;
    try {
      await Share.share({ message: `Check out ${name} on AfuChat!\n${url}`, url, title: name ?? undefined });
    } catch {}
  }, [profile, id]);

  // ── Tap on the profile's main handle ──────────────────────────────────────
  // Marketplace-bought handles open the ownership sheet; everything else is
  // simply copied to the clipboard.
  const handleHandlePress = useCallback(async () => {
    const handle = profile?.handle;
    if (!handle) return;
    Haptics.selectionAsync().catch(() => {});
    // Resolve on tap when the prefetch has not landed yet, so a fast tap can
    // never copy a handle that was actually bought on the marketplace.
    let purchased = mainPurchased;
    if (ownershipFor !== handle) {
      const { data } = await supabase.rpc("get_username_ownership", { p_handle: handle });
      purchased = (data as { price?: number | null } | null)?.price != null;
      setMainPurchased(purchased);
      setOwnershipFor(handle);
    }
    if (purchased) {
      setOwnershipHandle(handle);
      return;
    }
    try {
      await Clipboard.setStringAsync(`@${handle}`);
    } catch {}
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    showToast("Username copied", { type: "success" });
  }, [profile?.handle, mainPurchased, ownershipFor]);

  // ── Add to device contacts ────────────────────────────────────────────────
  const handleAddToContacts = useCallback(async () => {
    try {
      const Contacts = require("expo-contacts");
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== "granted") {
        showToast("Contacts permission denied", { type: "error" });
        return;
      }
      const displayName = profile?.display_name ?? "";
      const parts       = displayName.trim().split(/\s+/);
      const contact: any = {
        [Contacts.Fields.FirstName]: parts[0] ?? displayName,
        [Contacts.Fields.LastName]:  parts.slice(1).join(" ") || undefined,
        [Contacts.Fields.Note]:      `AfuChat: @${profile?.handle ?? id}`,
        [Contacts.Fields.UrlAddresses]: [
          { label: "AfuChat", url: `https://afuchat.com/@${profile?.handle ?? id}` },
        ],
      };
      await Contacts.addContactAsync(contact);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(`${displayName || "Contact"} saved to contacts`, { type: "success" });
    } catch (e: any) {
      showToast("Could not save contact", { type: "error" });
    }
  }, [profile, id]);

  // ── Guard states ──────────────────────────────────────────────────────────
  if (loading && !profile) return (
    <View style={{ flex: 1, backgroundColor: colors.background }}><ContactProfileSkeleton /></View>
  );
  if (notFound || !profile) return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <ProfileNotFoundView handle={init_handle ?? id ?? "unknown"} />
    </View>
  );
  if (profile.is_private && !isSelf && !isFollowing) return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ProfilePrivateView handle={profile.handle} displayName={profile.display_name}
        avatarUrl={profile.avatar_url ?? undefined} bannerUrl={profile.banner_url ?? undefined}
        profileId={profile.id} />
    </View>
  );

  // ── Derived values ────────────────────────────────────────────────────────
  const prestige = getPrestigeTier(profile.acoin ?? 0);
  const ls = lastSeenLabel(profile.last_seen, profile.show_online_status);

  const followState = isFollowing && theyFollowMe ? "friends"
    : !isFollowing && theyFollowMe ? "follow_back"
    : isFollowing ? "following" : "follow";
  // One outline treatment for the follow button: green once the two follow each
  // other, the app accent for every other state.
  const followTone  = followState === "friends" ? "#34C759" : accent;
  const followLabel = followState === "friends" ? "Friends" : followState === "follow_back" ? "Follow Back"
    : followState === "following" ? "Following" : "Follow";
  const followIcon: any = followState === "friends" ? "heart" : followState === "following" ? "checkmark-circle"
    : "person-add";

  const cardBg = colors.card;
  const TABS: { id: TabId; icon: string; label: string }[] = [
    { id: "posts",    icon: "grid",           label: "Posts"    },
    { id: "articles", icon: "document-text",  label: "Articles" },
    { id: "videos",   icon: "videocam",       label: "Videos"   },
  ];

  // Posts / Followers / Following share one row beside the avatar.
  const profileStats = [
    { label: "Posts", value: counts.posts, expandable: false, locked: false,
      onPress: () => router.push({ pathname: "/my-posts", params: { userId: id } } as any) },
    { label: "Followers", value: counts.followers, expandable: true, locked: false,
      onPress: () => handleExpandStat("followers") },
    { label: "Following", value: counts.following, expandable: true, locked: profile.is_private,
      onPress: () => !profile.is_private && handleExpandStat("following") },
  ];

  const isOrg = profile.is_organization_verified || profile.is_business_mode;
  // The controls float near the top of the cover. On web nothing of the OS sits
  // over the page, so they don't need the full safe-area offset there.
  const navTop = Platform.OS === "web" ? 12 : topInset + NAV_ROW_TOP_GAP;
  // The cover keeps a clear band for them above the avatar.
  const coverHeight = Math.max(
    PROFILE_COVER_DISPLAY_HEIGHT,
    navTop + NAV_BTN_SIZE + NAV_TO_AVATAR_GAP + AVATAR_RISE,
  );
  const profileNavControls = (
    <>
      <GlassBackButton
        size={NAV_BTN_SIZE}
        onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/discover" as any)}
      />
      {!isSelf && (
        <FloatingGlassSurface style={s.navBtn} contentStyle={s.navBtnContent}>
          <TouchableOpacity
            style={s.navBtnPress}
            onPress={() => showAlert(profile.display_name, undefined, [
              { text: "Report", style: "destructive", onPress: () => {} },
              { text: "Block",  style: "destructive", onPress: () => {} },
              { text: "Cancel", style: "cancel" },
            ])}
            activeOpacity={0.7}
            accessibilityRole="button"
            hitSlop={{ top: 8, left: 10, right: 8, bottom: 8 }}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={isDark ? "#FFFFFF" : "#000000"} />
          </TouchableOpacity>
        </FloatingGlassSurface>
      )}
    </>
  );

  const renderProfileAvatar = () => (
    <TouchableOpacity
      onPress={() => setAvatarModalVisible(true)}
      activeOpacity={0.88}
      style={[
        s.avatarShell,
        {
          borderColor: colors.background,
          borderRadius: isOrg ? AVATAR_SIZE * 0.22 + 3 : AVATAR_SIZE / 2 + 3,
        },
      ]}
    >
      <Avatar
        uri={profile.avatar_url}
        name={profile.display_name}
        size={AVATAR_SIZE}
        square={isOrg}
        premium={false}
        userId={profile.id}
      />
      {ls.online && <View style={[s.onlineDot, { borderColor: colors.background }]} />}
    </TouchableOpacity>
  );

  const renderProfileIdentity = () => {
    const primaryColor = colors.text;
    const secondaryColor = colors.textSecondary;

    return (
      <View style={s.profileIdentity}>
        <View style={s.nameLine}>
          <View style={s.nameRow}>
            <UserName
              userId={profile.id}
              name={profile.display_name}
              style={[s.displayName, { color: primaryColor }]}
              numberOfLines={1}
            />
            <VerifiedBadge
              isVerified={profile.is_verified}
              isOrganizationVerified={profile.is_organization_verified}
              size={16}
            />
            <View style={[s.prestigePill, { backgroundColor: prestige.color + "1A", borderColor: prestige.color + "44" }]}>
              <Text style={s.prestigeEmoji}>{prestige.emoji}</Text>
              <Text numberOfLines={1} style={[s.prestigeText, { color: prestige.color }]}>{prestige.label}</Text>
            </View>
          </View>
        </View>
        <View style={s.handleRow}>
          <TouchableOpacity
            onPress={handleHandlePress}
            activeOpacity={0.7}
            style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1, minWidth: 0 }}
          >
            <Text style={[s.handle, { color: secondaryColor }]} numberOfLines={1}>
              @{profile.handle}
            </Text>
            {mainPurchased && <Ionicons name="diamond-outline" size={11} color={accent} />}
          </TouchableOpacity>
          {ls.online && (
            <>
              <View style={[s.statusDot, { backgroundColor: "#34C759" }]} />
              <Text style={[s.statusText, { color: "#34C759" }]}>Online</Text>
            </>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={[s.root, { backgroundColor: colors.background }]}>
      <StatusBar
        style={
          profile.banner_url
            ? profileStatusTone === "light" ? "dark" : "light"
            : isDark ? "light" : "dark"
        }
      />
      <ScrollView showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>

        {profile.banner_url ? (
          <ProfileCover
            uri={profile.banner_url}
            fadeToColor={colors.background}
            fadeSolidInset={STAT_ROW_H / 2 + 4}
            showTopFade={profileStatusTone === "dark"}
            style={[s.coverWrap, { height: coverHeight }]}
          >
            <View style={[s.navRow, { top: navTop }]}>{profileNavControls}</View>
            <View style={s.coverAvatarOnly}>
              {renderProfileAvatar()}
            </View>
          </ProfileCover>
        ) : (
          <View style={[s.noCoverNavRow, { paddingTop: navTop }]}>{profileNavControls}</View>
        )}

        {/* Avatar and the three counters share the top row; name, bio and the
            actions stack underneath. */}
        <View style={[s.identityBand, profile.banner_url && s.identityBandWithCover]}>
          <View style={[s.identityTopRow, profile.banner_url && s.identityTopRowOnCover]}>
            {profile.banner_url ? <View style={s.coverAvatarSpacer} /> : renderProfileAvatar()}
            <View style={[s.statsRow, profile.banner_url && s.statsRowOnSeam]}>
              {profileStats.map((stat) => {
                const isExpanded = (stat.label === "Followers" && expandedStat === "followers")
                  || (stat.label === "Following" && expandedStat === "following");
                return (
                  <TouchableOpacity key={stat.label} style={s.statCell} onPress={stat.onPress} activeOpacity={stat.locked ? 1 : 0.65}>
                    {stat.locked
                      ? <View style={s.lockedStat}>
                          <Ionicons name="lock-closed" size={11} color={colors.textMuted} />
                          <Text style={[s.statNum, { color: colors.textMuted }]}>N/A</Text>
                        </View>
                      : <Text style={[s.statNum, { color: isExpanded ? accent : colors.text }]}>{fmtCount(stat.value)}</Text>}
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                      <Text style={[s.statLabel, { color: isExpanded ? accent : colors.text }]}>{stat.label}</Text>
                      {stat.expandable && !stat.locked && (
                        <Ionicons name={isExpanded ? "chevron-up" : "chevron-down"} size={10} color={isExpanded ? accent : colors.textMuted} />
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* ══════════════════════════════════════════════════════════════ */}
          {/* INLINE FOLLOWERS / FOLLOWING PANEL                            */}
          {/* ══════════════════════════════════════════════════════════════ */}
          {expandedStat && (
            <View style={[s.expandPanel, { backgroundColor: cardBg, borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)" }]}>
              {/* Header */}
              <View style={s.expandHeader}>
                <Text style={[s.expandTitle, { color: colors.text }]}>
                  {expandedStat === "followers" ? "Followers" : "Following"}
                </Text>
                <Text style={[s.expandCount, { color: colors.textMuted }]}>
                  {(expandedStat === "followers" ? counts.followers : counts.following).toLocaleString()}
                </Text>
                <View style={{ flex: 1 }} />
                <TouchableOpacity
                  onPress={() => router.push({ pathname: "/followers", params: { userId: id, type: expandedStat, ownerHandle: profile.handle } } as any)}
                  style={[s.expandViewAll, { borderColor: accent + "55" }]}
                  activeOpacity={0.7}
                >
                  <Text style={[s.expandViewAllText, { color: accent }]}>View all</Text>
                  <Ionicons name="chevron-forward" size={12} color={accent} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setExpandedStat(null)}
                  style={s.expandClose}
                  hitSlop={8}
                >
                  <Ionicons name="close" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              {/* User cards */}
              {expandedLoading ? (
                <View style={s.expandLoadingRow}>
                  {[1,2,3].map(i => (
                    <View key={i} style={s.expandSkeletonCard}>
                      <View style={[s.expandSkeletonAvatar, { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)" }]} />
                      <View style={[s.expandSkeletonLine, { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)", width: 52 }]} />
                      <View style={[s.expandSkeletonLine, { backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)", width: 40, marginTop: 3 }]} />
                    </View>
                  ))}
                </View>
              ) : expandedUsers.length === 0 ? (
                <View style={s.expandEmpty}>
                  <Ionicons name={expandedStat === "followers" ? "people" : "person-add"} size={28} color={colors.textMuted} />
                  <Text style={[s.expandEmptyText, { color: colors.textMuted }]}>
                    {expandedStat === "followers" ? "No followers yet" : "Not following anyone yet"}
                  </Text>
                </View>
              ) : (
                <View style={s.expandCardsRow}>
                  {expandedUsers.map((eu) => {
                    const isMe = eu.id === user?.id;
                    const amFollowing = expandedFollowIds.has(eu.id);
                    const toggling = expandedToggling === eu.id;
                    return (
                      <TouchableOpacity
                        key={eu.id}
                        style={[s.expandCard, { backgroundColor: colors.cardSurface, borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)" }]}
                        activeOpacity={0.75}
                        onPress={() => {
                          setExpandedStat(null);
                          if (isMe) router.push("/(tabs)/me" as any);
                          else router.push(`/@${eu.handle}` as any);
                        }}
                      >
                        <Avatar uri={eu.avatar_url} name={eu.display_name} size={44} square={!!eu.is_organization_verified} />
                        <View style={s.expandCardInfo}>
                          <View style={s.expandCardNameRow}>
                            <UserName userId={eu.id} name={eu.display_name} style={[s.expandCardName, { color: colors.text }]} numberOfLines={1} />
                            {eu.is_verified && <Ionicons name="checkmark-circle" size={11} color={accent} />}
                          </View>
                          <Text style={[s.expandCardHandle, { color: colors.textSecondary }]} numberOfLines={1}>@{eu.handle}</Text>
                          <View style={s.expandCardStats}>
                            <Text style={[s.expandCardStat, { color: colors.textMuted }]} numberOfLines={1}>
                              {fmtCount(eu.post_count ?? 0)} {t("profile.posts")}
                            </Text>
                            <Text style={[s.expandCardStat, { color: colors.textMuted }]} numberOfLines={1}>
                              {fmtCount(eu.follower_count ?? 0)} {t("profile.followers")}
                            </Text>
                          </View>
                        </View>
                        {!isMe && user && (
                          <TouchableOpacity
                            style={[
                              s.expandFollowBtn,
                              amFollowing
                                ? { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.border }
                                : { backgroundColor: accent, borderWidth: 0 },
                            ]}
                            onPress={(e) => { e.stopPropagation?.(); handleExpandFollow(eu.id); }}
                            disabled={toggling}
                            activeOpacity={0.75}
                          >
                            {toggling
                              ? <ActivityIndicator size="small" color={amFollowing ? colors.textMuted : "#fff"} />
                              : <Text style={[s.expandFollowBtnText, { color: amFollowing ? colors.text : "#fff" }]}>
                                  {amFollowing ? "Following" : "Follow"}
                                </Text>
                            }
                          </TouchableOpacity>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {renderProfileIdentity()}

          {!!profile.bio && (
            <Text style={[s.bio, { color: colors.text }]} numberOfLines={6}>
              {profile.bio}
            </Text>
          )}

          {/* Joined / country / website — one quiet inline row. */}
          {(profile.created_at || profile.country || profile.website_url) && (
            <View style={s.metaInlineRow}>
              {profile.created_at && (
                <View style={s.metaInlineItem}>
                  <Ionicons name="calendar" size={12} color={colors.textMuted} />
                  <Text style={[s.metaInlineText, { color: colors.textMuted }]}>Joined {joinedLabel(profile.created_at)}</Text>
                </View>
              )}
              {profile.country && (
                <View style={s.metaInlineItem}>
                  <Ionicons name="location" size={12} color={colors.textMuted} />
                  <Text style={[s.metaInlineText, { color: colors.textMuted }]}>{profile.country}</Text>
                </View>
              )}
              {!!profile.website_url && (
                <TouchableOpacity
                  style={s.metaInlineItem}
                  onPress={() => {
                    const url = /^https?:\/\//i.test(profile.website_url!)
                      ? profile.website_url!
                      : `https://${profile.website_url!}`;
                    openExternalLink(url).catch(() => {});
                  }}
                  activeOpacity={0.75}>
                  <Ionicons name="link" size={12} color={accent} />
                  <Text style={[s.metaInlineText, { color: accent }]} numberOfLines={1}>
                    {profile.website_url.replace(/^https?:\/\//, "")}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Also known as — the profile's other handles as chips. */}
          {aliases.length > 0 && (
            <View style={s.aliasesRow}>
              <Ionicons name="at-circle" size={13} color={colors.textMuted} />
              <Text style={[s.aliasesLabel, { color: colors.textMuted }]}>Also known as:</Text>
              <View style={s.aliasChips}>
                {[...aliases, profile.handle].map((a) => (
                  <TouchableOpacity
                    key={a}
                    style={[s.aliasChip, { borderColor: colors.border }]}
                    activeOpacity={0.7}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setOwnershipHandle(a);
                    }}>
                    <Text style={[s.aliasChipText, { color: colors.text }]}>@{a}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Primary actions: follow / friends and message, side by side. */}
          {(isSelf || user) && (
            <View style={s.actionButtonsRow}>
              {isSelf ? (
                <TouchableOpacity
                  style={[s.actionBtn, s.actionBtnQuiet, {
                    backgroundColor: isDark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.055)",
                  }]}
                  onPress={() => router.push("/profile/edit")} activeOpacity={0.85}>
                  <Ionicons name="create-outline" size={17} color={colors.text} />
                  <Text style={[s.actionBtnText, { color: colors.text }]}>Edit</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[s.actionBtn, { backgroundColor: followTone }]}
                  onPress={handleFollow} activeOpacity={0.85} disabled={followLoading}>
                  {followLoading ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name={followIcon} size={17} color="#FFFFFF" />
                      <Text style={[s.actionBtnText, { color: "#FFFFFF" }]}>{followLabel}</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[s.actionBtn, { backgroundColor: accent }]}
                onPress={isSelf ? handleShareProfile : handleMessage}
                activeOpacity={0.85}>
                <Ionicons name={isSelf ? "share-outline" : "chatbubble-outline"} size={17} color="#FFFFFF" />
                <Text style={[s.actionBtnText, { color: "#FFFFFF" }]}>{isSelf ? "Share" : "Message"}</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Gift, storefront and add-to-contacts stay one tap away. */}
          {(isSelf || user) && (
            <View style={s.secondaryActionsRow}>
              {!isSelf && (
                <>
                  <TouchableOpacity
                    style={[s.pillIconBtn, { backgroundColor: "#FF2D5518" }]}
                    onPress={() => router.push({ pathname: "/app/afugifts", params: { recipientHandle: profile.handle, recipientName: profile.display_name } } as any)}
                    activeOpacity={0.8}>
                    <Ionicons name="gift" size={17} color="#FF2D55" />
                  </TouchableOpacity>
                  {isOrg && (
                    <TouchableOpacity
                      style={[s.pillIconBtn, { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.05)" }]}
                      onPress={() => router.push({ pathname: "/app/afumarket", params: { section: "storefront", userId: id } } as any)}
                      activeOpacity={0.8}>
                      <Ionicons name="storefront" size={17} color={colors.text} />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[s.pillIconBtn, { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.05)" }]}
                    onPress={handleAddToContacts} activeOpacity={0.8}>
                    <Ionicons name="person-add" size={17} color={colors.text} />
                  </TouchableOpacity>
                </>
              )}
              {isSelf && (
                <TouchableOpacity
                  style={[s.pillIconBtn, { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.05)" }]}
                  onPress={() => router.push("/settings")} activeOpacity={0.8}>
                  <Ionicons name="settings" size={17} color={colors.text} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Progress toward the next grade. */}
          {(() => {
            const xp = xpInfo(profile.xp ?? 0, profile.current_grade);
            return (
              <View style={[s.xpCard, {
                backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.045)",
                borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
              }]}>
                <Ionicons name="flash" size={14} color="#F5A623" />
                <Text style={[s.xpLabel, { color: colors.text }]} numberOfLines={1}>
                  {xp.grade.name} · {fmtCount(profile.xp ?? 0)} XP
                </Text>
                <View style={[s.xpTrack, { backgroundColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.08)" }]}>
                  <View style={[s.xpFill, { width: `${xp.pct}%`, backgroundColor: "#F5A623" }]} />
                </View>
                <Text style={[s.xpPct, { color: colors.textMuted }]}>{xp.pct}%</Text>
              </View>
            );
          })()}
        </View>

        {/* ══════════════════════════════════════════════════════════════ */}
        {/* AVATAR FULLSCREEN MODAL                                       */}
        {/* ══════════════════════════════════════════════════════════════ */}
        <Modal
          visible={avatarModalVisible}
          transparent
          animationType="none"
          onRequestClose={() => setAvatarModalVisible(false)}>
          <TouchableOpacity
            style={s.avatarModalBg}
            activeOpacity={1}
            onPress={() => setAvatarModalVisible(false)}>
            {profile.avatar_url ? (
              <Image
                source={{ uri: profile.avatar_url }}
                style={s.avatarModalImg}
                contentFit="contain"
              />
            ) : (
              <View style={[s.avatarModalPlaceholder, { backgroundColor: isDark ? "#333" : "#eee" }]}>
                <Text style={{ fontSize: 64 }}>
                  {profile.display_name.charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
            <TouchableOpacity
              style={[s.avatarModalClose, { backgroundColor: "rgba(0,0,0,0.6)" }]}
              onPress={() => setAvatarModalVisible(false)}>
              <Ionicons name="close" size={22} color="#fff" />
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>

        <UsernameOwnershipSheet
          handle={ownershipHandle}
          visible={!!ownershipHandle}
          owner={{ display_name: profile.display_name, avatar_url: profile.avatar_url }}
          onClose={() => setOwnershipHandle(null)}
        />


        {/* ── Favorite song — only when the profile saved one ──────────── */}
        {favoriteTrack ? (
          <FavoriteSongCard
            track={favoriteTrack}
            isOwn={isSelf}
            onEdit={isSelf ? () => router.push("/(tabs)/me" as any) : undefined}
            onOpenTrack={() => router.push("/app/afumusic" as any)}
          />
        ) : null}

        {/* ══════════════════════════════════════════════════════════════ */}
        {/* MUTUAL FOLLOWERS — advanced social-proof card                 */}
        {/* ══════════════════════════════════════════════════════════════ */}
        {!isSelf && mutuals.length > 0 && !mutualDismissed && (
          <View style={[s.mutualsCard, {
            backgroundColor: cardBg,
            borderColor: isDark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.08)",
          }]}>
            {/* ── Header row ── */}
            <View style={s.mutualsHeader}>
              {/* Stacked avatars */}
              <View style={s.mutualsAvatars}>
                {mutuals.slice(0, 5).map((m, i) => (
                  <View key={m.id} style={[s.mutualAvatar, { marginLeft: i > 0 ? -10 : 0, zIndex: 10 - i }]}>
                    <Avatar uri={m.avatar_url} name={m.handle} size={28} />
                  </View>
                ))}
                {mutualTotal > 5 && (
                  <View style={[s.mutualMoreBadge, { backgroundColor: accent, marginLeft: -10, zIndex: 0 }]}>
                    <Text style={s.mutualMoreText}>+{mutualTotal - 5}</Text>
                  </View>
                )}
              </View>

              {/* Label */}
              <View style={{ flex: 1, minWidth: 0, paddingLeft: 10 }}>
                <Text style={[s.mutualsTitle, { color: colors.text }]} numberOfLines={2}>
                  {(() => {
                    const names = mutuals.slice(0, 2).map(m => `@${m.handle}`);
                    if (mutualTotal === 1) return names[0];
                    if (mutualTotal === 2) return `${names[0]} & ${names[1]}`;
                    return `${names.join(", ")} & ${mutualTotal - 2} more`;
                  })()}
                </Text>
                <Text style={[s.mutualsSubtitle, { color: colors.textMuted }]}>
                  {mutualTotal === 1 ? "follows this person too" : `follow this person`}
                </Text>
              </View>

              {/* Controls */}
              <View style={s.mutualsControls}>
                <TouchableOpacity
                  style={[s.mutualsExpandBtn, { backgroundColor: accent + "18" }]}
                  onPress={() => setMutualExpanded(v => !v)}
                  activeOpacity={0.7}>
                  <Ionicons name={mutualExpanded ? "chevron-up" : "chevron-down"} size={13} color={accent} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.mutualsDismissBtn, { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)" }]}
                  onPress={async () => {
                    setMutualDismissed(true);
                    await AsyncStorage.setItem(`afu_mutuals_dismissed_${id}`, "1");
                  }}
                  activeOpacity={0.7}>
                  <Ionicons name="close" size={13} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            </View>

            {/* ── Expanded list ── */}
            {mutualExpanded && (
              <View style={[s.mutualsExpanded, { borderTopColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)" }]}>
                {mutuals.map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    style={s.mutualRow}
                    onPress={() => router.push(`/@${m.handle}` as any)}
                    activeOpacity={0.7}>
                    <Avatar uri={m.avatar_url} name={m.handle} size={34} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <UserName userId={m.id} name={(m as any).display_name || `@${m.handle}`} style={[s.mutualRowName, { color: colors.text }]} numberOfLines={1} />
                      <Text style={[s.mutualRowHandle, { color: colors.textSecondary }]}>@{m.handle}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={13} color={colors.textMuted} />
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  style={[s.mutualSeeAll, { borderTopColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)" }]}
                  onPress={() => router.push({ pathname: "/followers", params: { userId: id, type: "followers", ownerHandle: profile.handle } } as any)}
                  activeOpacity={0.7}>
                  <Text style={[s.mutualSeeAllText, { color: accent }]}>See all followers →</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}



        {/* ════════════════════════════════════════════════════════════════ */}
        {/* TAB BAR                                                          */}
        {/* ════════════════════════════════════════════════════════════════ */}
        <View style={s.tabBar}>
          {TABS.map(tab => {
            const active = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[
                  s.tabPill,
                  {
                    backgroundColor: active ? accent : cardBg,
                    borderColor: active ? accent : colors.border,
                  },
                ]}
                onPress={() => setActiveTab(tab.id)}
                activeOpacity={0.8}
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: active }}
              >
                <Ionicons name={tab.icon as any} size={13} color={active ? "#fff" : colors.textMuted} />
                <Text style={[s.tabPillText, { color: active ? "#fff" : colors.text }]} numberOfLines={1}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ════════════════════════════════════════════════════════════════ */}
        {/* TRENDING — highlighted card with the tab's three strongest posts */}
        {/* ════════════════════════════════════════════════════════════════ */}
        {!gridLoading && trendingPicks.length === 3 && (
          <View style={[
            s.trendCard,
            {
              backgroundColor: isDark ? "rgba(57,52,163,0.28)" : "rgba(57,52,163,0.10)",
              borderColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(57,52,163,0.22)",
            },
          ]}>
            <View style={s.trendHead}>
              <Ionicons name="flame" size={15} color={accent} />
              <Text style={[s.trendTitle, { color: colors.text }]}>Trending</Text>
            </View>
            <View style={s.trendGrid}>
              {trendingPicks.map((item, index) => {
                const thumb = item.article_cover_url || item.image_url;
                return (
                  <TouchableOpacity key={item.id} style={s.trendTile} activeOpacity={0.8}
                    onPress={() => router.push(postDest(item) as any)}>
                    <Image source={{ uri: thumb! }} style={s.trendTileImg} contentFit="cover" />
                    <View style={[s.trendRankBadge, { backgroundColor: accent }]}>
                      <Text style={s.trendRankText}>{index + 1}</Text>
                    </View>
                    <View style={s.trendTileStats}>
                      <Ionicons name="eye" size={9} color="#fff" />
                      <Text style={s.trendTileStatText}>{fmtCount(item.view_count ?? 0)}</Text>
                      <Ionicons name="heart" size={9} color="#fff" />
                      <Text style={s.trendTileStatText}>{fmtCount(item.like_count ?? 0)}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* ════════════════════════════════════════════════════════════════ */}
        {/* PHOTO GRID                                                       */}
        {/* ════════════════════════════════════════════════════════════════ */}
        {gridLoading ? (
          <View style={s.gridCenter}><ActivityIndicator color={accent} size="large" /></View>
        ) : visibleGridPosts.length === 0 ? (
          trendingPicks.length === 3 ? null : (
          <View style={s.gridCenter}>
            <Ionicons
              name={activeTab === "videos" ? "videocam-outline" : activeTab === "articles" ? "document-text-outline" : "images-outline"}
              size={52} color={colors.textMuted} style={{ marginBottom: 2 }} />
            <Text style={[s.emptyTitle, { color: colors.text }]}>
              {activeTab === "videos" ? "No videos yet" : activeTab === "articles" ? "No articles yet" : "No posts yet"}
            </Text>
            <Text style={[s.emptyBody, { color: colors.textMuted }]}>
              {isSelf ? "Share something to get started" : "Nothing posted here yet"}
            </Text>
          </View>
          )
        ) : (
          <View style={s.grid}>
            {visibleGridPosts.map(item => {
              const isVid     = item.post_type === "video";
              const isArticle = item.post_type === "article";
              // pick the best thumbnail for each post type
              const thumb = isArticle
                ? (item.article_cover_url || item.image_url)
                : isVid
                  ? item.image_url          // video poster frame if available
                  : item.image_url;
              const dest = postDest(item);
              return (
                <TouchableOpacity key={item.id}
                  style={[s.gridCell, { width: CELL, height: CELL_H }]}
                  activeOpacity={0.88}
                  onPress={() => router.push(dest as any)}>

                  {/* Thumbnail / fallback */}
                  {thumb
                    ? <Image source={{ uri: thumb }} style={{ width: CELL, height: CELL_H }} contentFit="cover" />
                    : isArticle
                      ? <View style={[s.gridTextCard, { backgroundColor: isDark ? "#1c1c1e" : "#f2f2f7" }]}>
                          <Ionicons name="document-text" size={14} color={accent} style={{ marginBottom: 4 }} />
                          <Text style={[s.gridTextPreview, { color: colors.text, fontFamily: "Inter_600SemiBold" }]} numberOfLines={3}>
                            {item.article_title || item.content || "Article"}
                          </Text>
                        </View>
                      : item.content
                        ? <View style={[s.gridTextCard, { backgroundColor: isDark ? "#1c1c1e" : "#f2f2f7" }]}>
                            <Text style={[s.gridTextPreview, { color: colors.text }]} numberOfLines={4}>
                              {item.content}
                            </Text>
                          </View>
                        : <View style={[s.gridPlaceholder, { backgroundColor: colors.backgroundSecondary }]}>
                            <Ionicons name="image" size={20} color={colors.textMuted} />
                          </View>}

                  {/* Badges */}
                  {isVid && (
                    <View style={s.videoTag}>
                      <Ionicons name="play-circle" size={20} color="#fff" />
                    </View>
                  )}
                  {isArticle && (
                    <View style={[s.videoTag, { backgroundColor: "rgba(0,0,0,0.55)" }]}>
                      <Ionicons name="book" size={14} color="#fff" />
                    </View>
                  )}

                  {/* Engagement — only the metrics this post actually has */}
                  {(item.view_count ?? 0) > 0 || (item.like_count ?? 0) > 0 || (item.comment_count ?? 0) > 0 ? (
                    <View style={s.gridMetrics}>
                      {(item.view_count ?? 0) > 0 && (
                        <View style={s.gridMetric}>
                          <Ionicons name="eye" size={10} color="#fff" />
                          <Text style={s.gridMetricText}>{fmtCount(item.view_count ?? 0)}</Text>
                        </View>
                      )}
                      {(item.like_count ?? 0) > 0 && (
                        <View style={s.gridMetric}>
                          <Ionicons name="heart" size={10} color="#fff" />
                          <Text style={s.gridMetricText}>{fmtCount(item.like_count ?? 0)}</Text>
                        </View>
                      )}
                      {(item.comment_count ?? 0) > 0 && (
                        <View style={s.gridMetric}>
                          <Ionicons name="chatbubble" size={10} color="#fff" />
                          <Text style={s.gridMetricText}>{fmtCount(item.comment_count ?? 0)}</Text>
                        </View>
                      )}
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const cardShadow = {};
const cardShadowDark = {};

const s = StyleSheet.create({
  root: { flex: 1 },

  // Cover photo (short + rectangular)
  coverWrap: { width: "100%", overflow: "visible", zIndex: 2, elevation: 2 },
  // Floating controls on the cover: back on the left, options on the right.
  navRow: {
    position: "absolute", left: 12, right: 12,
    flexDirection: "row", alignItems: "center",
    justifyContent: "space-between",
  },
  noCoverNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  navBtn: {
    width: NAV_BTN_SIZE, height: NAV_BTN_SIZE, borderRadius: NAV_BTN_SIZE / 2,
    flexShrink: 0,
  },
  navBtnContent: { flex: 1 },
  navBtnPress: { flex: 1, alignItems: "center", justifyContent: "center" },

  // Identity and actions follow the same hierarchy with or without a cover.
  identityBand: {
    flexDirection: "column",
    alignItems: "stretch",
    paddingHorizontal: 14,
    paddingBottom: 12,
    gap: 8,
  },
  // The cover paints at z-index 2, so the band has to sit above it for the
  // counters that straddle the cover edge to be visible at all.
  identityBandWithCover: { paddingTop: 0, zIndex: 3, elevation: 3 },
  identityTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: AVATAR_SIZE + 6,
  },
  // With a cover the row only reserves the avatar's overhang, so the name sits
  // right under the avatar.
  identityTopRowOnCover: {
    minHeight: 0,
    height: AVATAR_OVERHANG,
    alignItems: "flex-start",
    // The counters reach up over the cover, so they paint above it.
    zIndex: 3,
    elevation: 3,
  },
  coverAvatarOnly: {
    position: "absolute",
    left: 14,
    bottom: -AVATAR_OVERHANG,
    zIndex: 3,
    elevation: 3,
  },
  coverAvatarSpacer: { width: AVATAR_SIZE + 6 },
  // Counters share the avatar row.
  statsRow: { flex: 1, flexDirection: "row", alignItems: "center", minWidth: 0 },
  // Over a cover they straddle the edge where the cover meets the page.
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
  nameLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },
  avatarShell: {
    width: AVATAR_SIZE + 6,
    height: AVATAR_SIZE + 6,
    borderRadius: AVATAR_SIZE / 2 + 3,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  onlineDot: {
    position: "absolute", bottom: 5, right: 5,
    width: 12, height: 12, borderRadius: 6,
    backgroundColor: "#34C759", borderWidth: 2,
  },
  nameRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minWidth: 0,
  },
  displayName: { fontSize: 19, fontFamily: "Inter_700Bold", letterSpacing: -0.2, flexShrink: 1, minWidth: 0, textAlign: "left" },
  prestigePill: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: 20, borderWidth: 1,
  },
  prestigeEmoji: { fontSize: 11 },
  prestigeText: { fontSize: 10.5, fontFamily: "Inter_600SemiBold", flexShrink: 1 },

  // Side-by-side primary actions.
  actionButtonsRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 },
  actionBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 8, paddingVertical: 14, borderRadius: 999,
  },
  actionBtnQuiet: { borderWidth: 0 },
  actionBtnText: { fontSize: 15.5, fontFamily: "Inter_700Bold" },
  secondaryActionsRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 10, marginTop: 2,
  },

  // Grade progress bar
  xpCard: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 12, paddingVertical: 10,
    borderRadius: 12, borderWidth: 1, marginTop: 4,
  },
  xpLabel: { fontSize: 12.5, fontFamily: "Inter_600SemiBold", flexShrink: 0 },
  xpTrack: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden", minWidth: 36 },
  xpFill: { height: 6, borderRadius: 3 },
  xpPct: { fontSize: 11.5, fontFamily: "Inter_600SemiBold", flexShrink: 0 },

  handleRow: {
    flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap",
  },
  handle: { fontSize: 12.5, fontFamily: "Inter_600SemiBold", flexShrink: 1, minWidth: 0, textAlign: "left" },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11.5, fontFamily: "Inter_400Regular" },

  // Avatar fullscreen modal
  avatarModalBg: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.92)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarModalImg: {
    width: SW - 32,
    height: SW - 32,
    borderRadius: 16,
  },
  avatarModalPlaceholder: {
    width: SW - 32, height: SW - 32,
    borderRadius: 16,
    alignItems: "center", justifyContent: "center",
  },
  avatarModalClose: {
    position: "absolute", top: 56, right: 16,
    width: 36, height: 36, borderRadius: 18,
    alignItems: "center", justifyContent: "center",
  },

  // Stats — plain counters beside the avatar
  statCell: { flex: 1, alignItems: "center", gap: 3 },
  statNum: { fontSize: 23, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  statLabel: { fontSize: 12.5, fontFamily: "Inter_700Bold", letterSpacing: 0.1 },
  lockedStat: { flexDirection: "row", alignItems: "center", gap: 3 },

  // Inline expand panel
  expandPanel: {
    marginTop: 4,
    marginBottom: 4,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  expandHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 6,
  },
  expandTitle: { fontSize: 14, fontFamily: "Inter_700Bold", minWidth: 0, textAlign: "left" },
  expandCount: { fontSize: 13, fontFamily: "Inter_400Regular" },
  expandViewAll: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  expandViewAllText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  expandClose: {
    width: 28, height: 28, borderRadius: 14,
    alignItems: "center", justifyContent: "center",
  },
  expandLoadingRow: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  expandSkeletonCard: {
    width: 88,
    alignItems: "center",
    gap: 6,
    paddingVertical: 10,
  },
  expandSkeletonAvatar: { width: 44, height: 44, borderRadius: 22 },
  expandSkeletonLine: { height: 9, borderRadius: 5 },
  expandEmpty: {
    alignItems: "center",
    paddingVertical: 20,
    gap: 8,
  },
  expandEmptyText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  expandCardsRow: {
    flexDirection: "row",
    paddingHorizontal: 10,
    paddingBottom: 12,
    gap: 8,
    flexWrap: "wrap",
  },
  expandCard: {
    width: 90,
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  expandCardInfo: { alignItems: "center", width: "100%", gap: 1 },
  expandCardStats: { alignItems: "center", width: "100%", gap: 1, marginTop: 1 },
  expandCardStat: { fontSize: 9.5, fontFamily: "Inter_500Medium", textAlign: "center" },
  expandCardNameRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  expandCardName: { fontSize: 12, fontFamily: "Inter_600SemiBold", maxWidth: 68, textAlign: "center" },
  expandCardHandle: { fontSize: 10, fontFamily: "Inter_600SemiBold", textAlign: "center" },
  expandFollowBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
    minWidth: 64,
    alignItems: "center",
    justifyContent: "center",
  },
  expandFollowBtnText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },

  // Bio + meta
  bio: {
    fontSize: 14.5, fontFamily: "Inter_400Regular",
    lineHeight: 21, paddingTop: 2,
    minWidth: 0, textAlign: "left",
  },
  // Joined / country / website — inline, no chips
  metaInlineRow: {
    flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 14,
    marginTop: 2,
  },
  metaInlineItem: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },
  metaInlineText: { fontSize: 12.5, fontFamily: "Inter_400Regular" },

  // Also known as — outlined handle chips
  aliasesRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 2 },
  aliasesLabel: { fontSize: 12.5, fontFamily: "Inter_400Regular" },
  aliasChips: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  aliasChip: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 20, borderWidth: 1 },
  aliasChipText: { fontSize: 12, fontFamily: "Inter_500Medium" },

  // ── Mutual followers — advanced card ───────────────────────────────────────
  mutualsCard: {
    marginHorizontal: 16, marginBottom: 10,
    borderRadius: 16, borderWidth: 1,
    overflow: "hidden",
  },
  mutualsHeader: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 14, paddingVertical: 12,
    gap: 2,
  },
  mutualsAvatars: { flexDirection: "row", alignItems: "center" },
  mutualAvatar: { borderRadius: 14, overflow: "hidden" },
  mutualMoreBadge: {
    width: 28, height: 28, borderRadius: 14,
    alignItems: "center", justifyContent: "center",
    zIndex: 0,
  },
  mutualMoreText: { fontSize: 9, fontFamily: "Inter_700Bold", color: "#fff" },
  mutualsTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold", lineHeight: 17, minWidth: 0, textAlign: "left" },
  mutualsSubtitle: { fontSize: 11, fontFamily: "Inter_400Regular", marginTop: 1, textAlign: "left" },
  mutualsControls: { flexDirection: "row", alignItems: "center", gap: 6, marginLeft: 6 },
  mutualsExpandBtn: {
    width: 28, height: 28, borderRadius: 14,
    alignItems: "center", justifyContent: "center",
  },
  mutualsDismissBtn: {
    width: 28, height: 28, borderRadius: 14,
    alignItems: "center", justifyContent: "center",
  },
  mutualsExpanded: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  mutualRow: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 14, paddingVertical: 10, gap: 10,
  },
  mutualRowName: { fontSize: 13, fontFamily: "Inter_600SemiBold", minWidth: 0, textAlign: "left" },
  mutualRowHandle: { fontSize: 11, fontFamily: "Inter_600SemiBold", textAlign: "left" },
  mutualSeeAll: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14, paddingVertical: 11,
    alignItems: "center",
  },
  mutualSeeAllText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },

  // Secondary action icons
  pillIconBtn: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: "center", justifyContent: "center",
    flexShrink: 0,
  },

  // Tab bar — small rounded pills, the active one filled with the accent
  tabBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
  },
  tabPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  tabPillText: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },

  // Trending picks — highlighted card above the grid
  trendCard: {
    marginHorizontal: GRID_PAD, marginBottom: 2,
    borderRadius: 16, borderWidth: 1, padding: 12, gap: 10,
  },
  trendHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  trendTitle: { fontSize: 13.5, fontFamily: "Inter_700Bold" },
  // The picks sit in one horizontal row of equal, portrait image cards.
  trendGrid: { flexDirection: "row", gap: 8 },
  trendTile: {
    flexBasis: 0, flexGrow: 1, flexShrink: 1,
    aspectRatio: 1 / 1.2, borderRadius: 12, overflow: "hidden",
    backgroundColor: "rgba(0,0,0,0.06)",
  },
  trendTileImg: { width: "100%", height: "100%" },
  trendRankBadge: {
    position: "absolute", top: 5, left: 5,
    width: 16, height: 16, borderRadius: 8,
    alignItems: "center", justifyContent: "center",
  },
  trendRankText: { color: "#fff", fontSize: 10, fontFamily: "Inter_700Bold" },
  trendTileStats: {
    position: "absolute", bottom: 5, left: 5,
    flexDirection: "row", alignItems: "center", gap: 3,
    paddingHorizontal: 6, paddingVertical: 2,
    borderRadius: 999, backgroundColor: "rgba(0,0,0,0.45)",
  },
  trendTileStatText: { color: "#fff", fontSize: 9.5, fontFamily: "Inter_600SemiBold", marginRight: 3 },

  // Grid
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: GRID_PAD,
    paddingTop: 10,
    paddingBottom: 20,
    columnGap: GRID_GAP,
    rowGap: GRID_GAP,
  },
  gridCell: { overflow: "hidden", borderRadius: 12 },
  gridPlaceholder: { flex: 1, alignItems: "center", justifyContent: "center" },
  // One compact pill holds every metric so the row never wraps on narrow cards
  gridMetrics: {
    position: "absolute", left: 6, bottom: 6, maxWidth: "94%",
    flexDirection: "row", alignItems: "center", flexWrap: "nowrap",
    gap: 6, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  gridMetric: { flexDirection: "row", alignItems: "center", gap: 2.5 },
  gridMetricText: { color: "#fff", fontSize: 9.5, fontFamily: "Inter_600SemiBold" },
  gridTextCard: {
    flex: 1, padding: 8, justifyContent: "center", alignItems: "flex-start",
  },
  gridTextPreview: { fontSize: 11, fontFamily: "Inter_400Regular", lineHeight: 15 },
  videoTag: {
    position: "absolute", inset: 0, alignItems: "center", justifyContent: "center",
  } as any,
  multiTag: {
    position: "absolute", top: 6, right: 6,
    backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 4,
    padding: 3,
  },

  // Empty state
  gridCenter: {
    alignItems: "center", paddingTop: 44, paddingBottom: 32, gap: 8, paddingHorizontal: 24,
  },
  emptyTitle: { fontSize: 17, fontFamily: "Inter_700Bold", marginTop: 6, textAlign: "center" },
  emptyBody: { fontSize: 13.5, fontFamily: "Inter_400Regular", textAlign: "center" },
});
