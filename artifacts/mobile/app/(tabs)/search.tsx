import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { TextInput } from "@/components/ui/AfuTextInput";
import type { TextInputInstance } from "react-native";
import { AfuInputSurface } from "@/components/ui/AfuInputSurface";
import { OptimizedImage as ExpoImage } from "@/components/ui/OptimizedImage";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { Ionicons } from "@expo/vector-icons";
import { GlassBackButton } from "@/components/ui/GlassBackButton";
import { LinearGradient } from "@/components/ui/SafeGradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { navigateToKnownProfile } from "@/lib/navigateToProfile";
import * as Haptics from "@/lib/haptics";
import { safeRouter } from "@/lib/navUtils";


import { useTheme } from "@/hooks/useTheme";
import { useAuth } from "@/context/AuthContext";
import { useOpenLink } from "@/lib/useOpenLink";
import { supabase } from "@/lib/supabase";
import { postKey } from "@/lib/postSlug";
import { getEdgeFnBase, edgeHeadersWithAuth, askAi, AiQuotaError } from "@/lib/aiHelper";
import { getAiBudget } from "@/lib/featureUsage";
import { getActivePlanTier } from "@/lib/creatorEntitlements";
import { AiOverviewCard } from "@/components/search/AiOverviewCard";
import { AiOverviewLockedCard } from "@/components/search/AiOverviewLockedCard";
import { AiQuotaNotice } from "@/components/ai/AiQuotaNotice";
import { useAiQuota } from "@/lib/useAiQuota";
import { useLanguage } from "@/context/LanguageContext";
import { buildNavigationContext, detectNavIntent } from "@/lib/platformKnowledge";
import { isValidInternalRoute } from "@/lib/routeCatalog";
import {
  getRankedSearchSuggestions,
  getSearchProfileSuggestions,
  getPlatformSearchSuggestions,
  type PlatformSearchSuggestion,
  getSimilarSearchTerms,
  recordSearchResultEngagement,
  recordSearchSubmission,
  recordSearchSuggestionSelection,
  type RankedSearchTerm,
  type SearchProfileSuggestion,
} from "@/lib/searchEngine";
import { normalizeSearchTerm } from "@/lib/searchNormalization";
import {
  getSearchHistory,
  addToHistory,
  removeFromHistory,
  clearHistory,
  getSavedSearches,
  removeSavedSearch,
  type SavedSearch,
} from "@/lib/searchStore";
import { trackEvent } from "@/lib/activityTracker";
import { formatCompactAmount } from "@/lib/formatCompactAmount";
import { Avatar } from "@/components/ui/Avatar";
import { Skeleton } from "@/components/ui/Skeleton";
import UserName from "@/components/ui/UserName";
import { RichText } from "@/components/ui/RichText";
import { getPersonalizedTags } from "@/lib/personalization";
import Colors from "@/constants/colors";
import { searchMusicTracksByIds, getMusicPlaybackUri, listMusicTracks } from "@/lib/afuMusic";
import type { AfuMusicTrack } from "@/modules/afumusic";
import { MusicBarRow, useGlobalMusicPlayer } from "@/components/GlobalMusicPlayer";
import { getFootballData } from "@/lib/afuFootball";

// ─── Constants ────────────────────────────────────────────────────────────────

const BRAND   = Colors.brand;
const PURPLE  = "#8B5CF6";
const GOLD    = "#D4A853";
const SUCCESS = "#34C759";
const WARN    = "#FF9500";
const RED     = "#FF3B30";
const INDIGO  = "#5856D6";
const BLUE    = Colors.brand;

const RARITY_COLORS: Record<string, string> = {
  common: "#9E9E9E", uncommon: BRAND, rare: "#2979FF",
  epic: "#CE93D8", legendary: "#FFB74D",
};

const FALLBACK_TAGS = [
  "gaming", "photography", "music", "travel", "coding",
  "fitness", "cooking", "art", "fashion", "tech", "crypto", "design",
  "business", "sports", "movies", "food", "nature", "education",
];

type SearchTab = "all" | "images" | "people" | "posts" | "videos" | "music" | "channels" | "events" | "gifts" | "market" | "jobs" | "football";
type FootballSearchResult = { id: string; kind: "team" | "competition" | "player"; name: string; subtitle: string; logo: string | null };
type SortMode  = "relevance" | "recent" | "popular";
type DateRange = "all" | "24h" | "7d" | "30d";

const TABS: { id: SearchTab; label: string; icon: string }[] = [
  { id: "all",      label: "All",      icon: "apps" },
  { id: "images",   label: "Images",   icon: "images" },
  { id: "people",   label: "People",   icon: "people" },
  { id: "posts",    label: "Posts",    icon: "document-text" },
  { id: "videos",   label: "Videos",   icon: "play-circle" },
  { id: "music",    label: "Music",    icon: "musical-notes" },
  { id: "channels", label: "Channels", icon: "megaphone" },
  { id: "events",   label: "Events",   icon: "calendar" },
  { id: "jobs",     label: "Jobs",     icon: "briefcase" },
  { id: "gifts",    label: "Gifts",    icon: "gift" },
  { id: "market",   label: "Market",   icon: "storefront" },
  { id: "football", label: "Football", icon: "football" },
];

// CATEGORIES is computed inside SearchScreen so gradients pick up the
// dynamic accent. See the `const CATEGORIES = …` declaration inside the component.

// ─── Types ────────────────────────────────────────────────────────────────────

type PersonResult  = { id:string; handle:string; display_name:string; avatar_url:string|null; bio:string|null; show_bio_publicly?:boolean; is_private?:boolean; is_verified:boolean; is_organization_verified:boolean; current_grade:string; country:string|null; xp?:number; kind:"profile" };
type OrgPageResult = { id:string; name:string; slug:string; logo_url:string|null; description:string|null; kind:"org" };
type PostResult    = { id:string; content:string; image_url:string|null; author_id:string; author_handle:string; author_name:string; author_avatar:string|null; view_count:number; created_at:string; post_type:string; article_title:string|null };
type VideoResult   = { id:string; content:string; video_url:string; image_url:string|null; author_id:string; author_handle:string; author_name:string; author_avatar:string|null; view_count:number; created_at:string; audio_name:string|null; duration_seconds:number|null };
type ChannelResult = { id:string; name:string; handle:string|null; description:string|null; avatar_url:string|null; subscriber_count:number; is_subscriber?: boolean };
type GroupResult   = { id:string; name:string; handle:string|null; description:string|null; avatar_url:string|null; member_count:number };
type EventResult   = { id:string; title:string; description:string|null; emoji:string; price:number; event_date:string; capacity:number; tickets_sold:number; category:string|null; creator_name:string; creator_handle:string };
type GiftResult    = { id:string; name:string; emoji:string; base_xp_cost:number; rarity:string; description:string|null };
type MarketResult  = { id:string; kind:"product"|"freelance"|"community"; title:string; desc:string|null; emoji:string|null; image_url:string|null; price:number; badge:string|null; seller_name:string; route:string };
type JobResult     = { id:string; title:string; job_type:string|null; location:string|null; description:string|null; apply_url:string|null; created_at:string; company_name:string; company_logo:string|null; company_slug:string|null };
type AiKeyDetail = { lead: string; detail: string };
type AiInsight = { summary:string; suggestions:string[]; intent:string; bestCategory:string; keyTerms:string[]; explanation:string; actions:string[]; navigateTo?:string; navigateLabel?:string; directAnswer?:string; keyDetails?:AiKeyDetail[]; differentWords?:string[] };
type DidYouMeanState = { original: string; suggested: string };
/**
 * What the search results actually contain, handed to the search assistant so
 * its overview is grounded in real platform data instead of guesses. Only the
 * near-match case carries `originalQuery`.
 */
type AiSearchContext = {
  originalQuery?: string;
  matchedQuery: string;
  resultCount: number;
  categoryCounts: string;
  topResults: string[];
};
type SearchSuggestionItem =
  | { kind: "term"; term: string; score: number; growth: number; engagementRate: number; exactMatch: boolean }
  | { kind: "profile"; profile: SearchProfileSuggestion }
  | { kind: "content"; content: PlatformSearchSuggestion };
type VisualMatch = {
  postId: string;
  imageUrl: string | null;
  content: string;
  createdAt: string;
  distance: number;
  similarity: number;
  matchType?: "visual" | "text" | "caption" | "visual+text" | "content-text";
  sourceType?: string;
};
type ImageSearchTileData = {
  key: string;
  imageUrl: string;
  title: string;
  metadata: string;
  label?: string;
  accessibilityLabel: string;
  onPress: () => void;
};
type LensResult = {
  title: string;
  description: string;
  matches: VisualMatch[];
  indexedThisRequest?: number;
  algorithm?: string;
  indexing?: boolean;
};
type SearchIndexRow = { source_type: string; source_id: string; score: number };

type AllResults = {
  people:   (PersonResult|OrgPageResult)[];
  posts:    PostResult[];
  videos:   VideoResult[];
  channels: ChannelResult[];
  groups:   GroupResult[];
  events:   EventResult[];
  gifts:    GiftResult[];
  market:   MarketResult[];
  jobs:     JobResult[];
  music:    AfuMusicTrack[];
};

const EMPTY: AllResults = { people:[], posts:[], videos:[], channels:[], groups:[], events:[], gifts:[], market:[], jobs:[], music:[] };

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1)  return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24); if (d < 30) return `${d}d`;
  return `${Math.floor(d / 30)}mo`;
}

function fmtNum(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function dateRangeCutoff(range: DateRange): string | null {
  if (range === "all") return null;
  const ms = range === "24h" ? 86400000 : range === "7d" ? 604800000 : 2592000000;
  return new Date(Date.now() - ms).toISOString();
}

function buildSearchTermSuggestions(query: string, candidates: string[]): string[] {
  const trimmed = query.trim();
  const normalizedQuery = trimmed.toLowerCase();
  if (normalizedQuery.length < 2) return [];

  const hashtagQuery = normalizedQuery.startsWith("#");
  const needle = normalizedQuery.replace(/^#+/, "");
  if (!needle) return [];

  const prefixMatches: string[] = [];
  const wordMatches: string[] = [];
  const seen = new Set<string>();

  for (const rawCandidate of candidates) {
    const raw = rawCandidate.trim();
    if (!raw) continue;
    const value = hashtagQuery
      ? `#${raw.replace(/^#+/, "")}`
      : raw.replace(/^#+/, "");
    const key = value.toLowerCase();
    const comparable = key.replace(/^#+/, "");
    if (!comparable || comparable === needle || seen.has(key)) continue;

    const isPrefix = comparable.startsWith(needle);
    const isWordPrefix = comparable.split(/[\s_#]+/).some((word) => word.startsWith(needle));
    if (hashtagQuery && !isPrefix) continue;
    if (!isPrefix && !isWordPrefix) continue;

    seen.add(key);
    (isPrefix ? prefixMatches : wordMatches).push(value);
  }

  return [...prefixMatches, ...wordMatches].slice(0, 5);
}

const SEARCH_STOP_WORDS = new Set([
  "about", "after", "again", "also", "because", "before", "being", "could",
  "from", "have", "here", "into", "just", "like", "more", "most", "only",
  "other", "over", "some", "such", "than", "that", "their", "them", "there",
  "these", "they", "this", "those", "through", "under", "very", "what",
  "when", "where", "which", "while", "with", "would", "your", "https", "www",
]);

function extractSearchableTerms(values: Array<string | null | undefined>): string[] {
  const terms = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    const words = value.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || [];
    for (const word of words) {
      if (!SEARCH_STOP_WORDS.has(word)) terms.add(word);
    }
  }
  return Array.from(terms);
}

function editDistanceWithin(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMinimum = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost,
      );
      rowMinimum = Math.min(rowMinimum, current[j]);
    }
    if (rowMinimum > limit) return limit + 1;
    previous = current;
  }
  return previous[b.length];
}

function findRelatedSearchQuery(query: string, candidates: string[]): string | null {
  const parts = query.trim().split(/\s+/);
  let best: { index: number; prefix: string; suffix: string; term: string; score: number } | null = null;

  for (let index = 0; index < parts.length; index++) {
    const match = parts[index].match(/^([#@]*)([\p{L}\p{N}]+)(.*)$/u);
    if (!match) continue;
    const originalWord = match[2].toLowerCase();
    if (originalWord.length < 4) continue;

    const maxDistance = originalWord.length < 8 ? 1 : 2;
    for (const candidate of candidates) {
      const term = candidate.toLowerCase();
      if (term === originalWord || term.length < 4 || Math.abs(term.length - originalWord.length) > maxDistance) continue;
      const distance = editDistanceWithin(originalWord, term, maxDistance);
      const score = 1 - distance / Math.max(originalWord.length, term.length);
      if (distance > maxDistance || score < 0.72) continue;
      if (!best || score > best.score) {
        best = { index, prefix: match[1], suffix: match[3], term, score };
      }
    }
  }

  if (!best) return null;
  parts[best.index] = `${best.prefix}${best.term}${best.suffix}`;
  return parts.join(" ");
}

// ─── No-results fallback helpers ─────────────────────────────────────────────

/** The most significant keyword(s) of a query: whitespace-split, punctuation,
 *  stop-words and #/@ markers dropped, longest keyword first. */
function significantQueryKeywords(query: string): string[] {
  const words = query.trim().toLowerCase().split(/\s+/)
    .map((word) => word.replace(/^[#@]+/, "").replace(/[^\p{L}\p{N}_]/gu, ""))
    .filter((word) => word.length >= 2 && !SEARCH_STOP_WORDS.has(word));
  return Array.from(new Set(words)).sort((a, b) => b.length - a.length);
}

/** Text fields of a result row that count when ranking it against typed words. */
function fallbackRelevanceTexts(row: any): string[] {
  if (!row || typeof row !== "object") return [];
  const texts: string[] = [];
  for (const key of [
    "display_name", "handle", "bio", "name", "slug", "description", "content",
    "article_title", "title", "audio_name", "artist", "genre", "company_name",
    "seller_name", "desc", "job_type", "location",
  ]) {
    const value = row[key];
    if (typeof value === "string") texts.push(value);
  }
  return texts;
}

/**
 * Relevance of one row to the words the user actually typed:
 * 4 = the full phrase appears in name/handle/title/body,
 * 3 = every query word appears, 2 = some words appear,
 * 1 = fuzzy/partial word match, 0 = none (trending filler).
 */
function fallbackRelevanceScore(row: any, typedQuery: string): number {
  const haystack = fallbackRelevanceTexts(row).join(" ").toLowerCase();
  const phrase = typedQuery.trim().toLowerCase();
  if (!phrase) return 0;
  if (haystack.includes(phrase)) return 4;
  const queryWords = phrase.split(/[\s\p{P}]+/u)
    .map((word) => word.replace(/^[#@]+/, ""))
    .filter((word) => word.length >= 2);
  if (queryWords.length === 0) return 0;
  const haystackWords = haystack.match(/[\p{L}\p{N}]{2,}/gu) || [];
  let matched = 0;
  let fuzzy = 0;
  for (const word of queryWords) {
    if (haystack.includes(word)) { matched++; continue; }
    const limit = word.length < 8 ? 1 : 2;
    if (haystackWords.some((token) => token.startsWith(word.slice(0, 3)) || editDistanceWithin(word, token, limit) <= limit)) fuzzy++;
  }
  if (matched === queryWords.length) return 3;
  if (matched > 0) return 2;
  if (fuzzy > 0) return 1;
  return 0;
}

/** De-duplicate rows by id and rank them best match first (stable within a tier). */
function rankFallbackRows<T extends { id: string }>(rows: T[], typedQuery: string): T[] {
  const seen = new Set<string>();
  return rows
    .filter((row) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    })
    .map((row, index) => ({ row, index, score: fallbackRelevanceScore(row, typedQuery) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.row);
}

/** Re-rank every category of a fallback result set by relevance to the typed words. */
function rankFallbackResults(results: AllResults, typedQuery: string): AllResults {
  return {
    people:   rankFallbackRows(results.people, typedQuery),
    posts:    rankFallbackRows(results.posts, typedQuery),
    videos:   rankFallbackRows(results.videos, typedQuery),
    channels: rankFallbackRows(results.channels, typedQuery),
    groups:   rankFallbackRows(results.groups, typedQuery),
    events:   rankFallbackRows(results.events, typedQuery),
    gifts:    rankFallbackRows(results.gifts, typedQuery),
    market:   rankFallbackRows(results.market, typedQuery),
    jobs:     rankFallbackRows(results.jobs, typedQuery),
    music:    rankFallbackRows(results.music, typedQuery),
  };
}

/**
 * Popular-content fill for the no-results fallback: the same public query
 * paths used elsewhere on this screen, aimed at the active tab — or, on the
 * All tab, at whichever categories still return rows. Football comes from an
 * external provider and has no popular fill.
 */
async function loadPopularFallback(currentTab: SearchTab): Promise<AllResults> {
  const all = currentTab === "all";
  const wantsPeople   = all || currentTab === "people";
  const wantsPosts    = all || currentTab === "posts" || currentTab === "images";
  const wantsImages   = currentTab === "images";
  const wantsVideos   = all || currentTab === "videos";
  const wantsChannels = all || currentTab === "channels";
  const wantsEvents   = all || currentTab === "events";
  const wantsGifts    = all || currentTab === "gifts";
  const wantsMarket   = all || currentTab === "market";
  const wantsJobs     = all || currentTab === "jobs";
  const wantsMusic    = all || currentTab === "music";

  const [
    peopleRes, postsRes, videosRes, channelsRes, eventsRes, giftsRes,
    productsRes, freelanceRes, communitiesRes, jobsRes, musicTracks,
  ] = await Promise.all([
    wantsPeople
      ? supabase.from("profiles")
          .select("id, handle, display_name, avatar_url, bio, show_bio_publicly, is_verified, is_organization_verified, current_grade, country, xp")
          .eq("is_verified", true)
          .or("hide_from_search.is.null,hide_from_search.eq.false")
          .order("xp", { ascending: false })
          .limit(all ? 6 : 12)
      : Promise.resolve({ data: [] as any[] | null }),

    wantsPosts
      ? (() => {
          let pq = supabase.from("posts")
            .select("id, slug, public_number, content, image_url, author_id, view_count, created_at, post_type, article_title")
            .eq("visibility", "public")
            .or("is_blocked.is.null,is_blocked.eq.false")
            .neq("post_type", "video")
            .order("view_count", { ascending: false })
            .limit(all ? 6 : 12);
          if (wantsImages) pq = pq.not("image_url", "is", null);
          return pq;
        })()
      : Promise.resolve({ data: [] as any[] | null }),

    wantsVideos
      ? supabase.from("posts")
          .select("id, content, video_url, image_url, author_id, view_count, created_at, audio_name")
          .eq("post_type", "video")
          .eq("visibility", "public")
          .or("is_blocked.is.null,is_blocked.eq.false")
          .not("video_url", "is", null)
          .order("view_count", { ascending: false })
          .limit(all ? 4 : 8)
      : Promise.resolve({ data: [] as any[] | null }),

    wantsChannels
      ? supabase.from("channels")
          .select("id, name, handle, description, avatar_url, subscriber_count")
          .eq("is_public", true)
          .order("subscriber_count", { ascending: false })
          .limit(all ? 4 : 8)
      : Promise.resolve({ data: [] as any[] | null }),

    wantsEvents
      ? supabase.from("digital_events")
          .select("id, title, description, emoji, price, event_date, capacity, tickets_sold, creator_id, category, profiles!digital_events_creator_id_fkey(display_name, handle)")
          .eq("is_active", true)
          .gte("event_date", new Date().toISOString())
          .order("event_date", { ascending: true })
          .limit(all ? 4 : 8)
      : Promise.resolve({ data: [] as any[] | null }),

    wantsGifts
      ? supabase.from("gifts")
          .select("id, name, emoji, base_xp_cost, rarity, description")
          .limit(all ? 6 : 12)
      : Promise.resolve({ data: [] as any[] | null }),

    wantsMarket
      ? supabase.from("shop_products")
          .select("id, name, description, images, price_acoin, seller_id")
          .eq("is_available", true)
          .limit(all ? 4 : 8)
      : Promise.resolve({ data: [] as any[] | null }),

    wantsMarket
      ? supabase.from("freelance_listings")
          .select("id, title, description, price, emoji, seller_id, profiles!freelance_listings_seller_id_fkey(display_name, handle)")
          .eq("is_active", true)
          .limit(all ? 3 : 6)
      : Promise.resolve({ data: [] as any[] | null }),

    wantsMarket
      ? supabase.from("paid_communities")
          .select("id, name, description, emoji, price, creator_id, profiles!paid_communities_creator_id_fkey(display_name, handle)")
          .eq("is_active", true)
          .limit(all ? 3 : 6)
      : Promise.resolve({ data: [] as any[] | null }),

    wantsJobs
      ? supabase.from("org_page_jobs")
          .select("id, title, job_type, location, description, apply_url, created_at, organization_pages!org_page_jobs_page_id_fkey(name, logo_url, slug)")
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .limit(all ? 4 : 8)
      : Promise.resolve({ data: [] as any[] | null }),

    wantsMusic
      ? listMusicTracks()
          .then((tracks) => [...tracks].sort((a, b) => (b.plays || 0) - (a.plays || 0)).slice(0, all ? 4 : 6))
          .catch(() => [] as AfuMusicTrack[])
      : Promise.resolve([] as AfuMusicTrack[]),
  ]);

  const authorIds = [...new Set([
    ...((postsRes.data || []) as any[]).map((post: any) => post.author_id),
    ...((videosRes.data || []) as any[]).map((video: any) => video.author_id),
  ].filter(Boolean))] as string[];
  const { data: authorRows } = authorIds.length
    ? await supabase.from("profiles").select("id, display_name, handle, avatar_url").in("id", authorIds)
    : { data: [] as any[] | null };
  const authorById = new Map((authorRows || []).map((profile: any) => [profile.id, profile]));

  const people: (PersonResult | OrgPageResult)[] = ((peopleRes.data || []) as any[]).map((p: any) => ({
    ...p,
    bio: p.show_bio_publicly === false ? null : p.bio,
    kind: "profile" as const,
  }));

  const posts: PostResult[] = ((postsRes.data || []) as any[]).map((post: any) => {
    const author = authorById.get(post.author_id) || {} as any;
    return {
      id: post.id,
      content: post.content || post.article_title || "",
      image_url: post.image_url || null,
      author_id: post.author_id,
      author_handle: author.handle || "",
      author_name: author.display_name || "",
      author_avatar: author.avatar_url || null,
      view_count: post.view_count || 0,
      created_at: post.created_at,
      post_type: post.post_type || "text",
      article_title: post.article_title || null,
    };
  });

  const videos: VideoResult[] = ((videosRes.data || []) as any[]).map((video: any) => {
    const author = authorById.get(video.author_id) || {} as any;
    return {
      id: video.id, content: video.content || "", video_url: video.video_url,
      image_url: video.image_url || null, author_id: video.author_id,
      author_handle: author.handle || "", author_name: author.display_name || "",
      author_avatar: author.avatar_url || null, view_count: video.view_count || 0,
      created_at: video.created_at, audio_name: video.audio_name || null, duration_seconds: null,
    };
  });

  const channels: ChannelResult[] = ((channelsRes.data || []) as any[]).map((channel: any) => ({
    id: channel.id,
    name: channel.name,
    handle: channel.handle || null,
    description: channel.description || null,
    avatar_url: channel.avatar_url || null,
    subscriber_count: channel.subscriber_count || 0,
  }));

  const events: EventResult[] = ((eventsRes.data || []) as any[]).map((event: any) => {
    const creator = (event.profiles as any) || {};
    return {
      id: event.id, title: event.title, description: event.description, emoji: event.emoji || "🎟️",
      price: event.price || 0, event_date: event.event_date, capacity: event.capacity || 0,
      tickets_sold: event.tickets_sold || 0, category: event.category || null,
      creator_name: creator.display_name || "", creator_handle: creator.handle || "",
    };
  });

  const gifts: GiftResult[] = (giftsRes.data || []) as any[];

  const market: MarketResult[] = [];
  if (productsRes.data) market.push(...(productsRes.data as any[]).map((p: any) => ({
    id: p.id, kind: "product" as const, title: p.name, desc: p.description,
    emoji: null, image_url: (p.images?.[0] || null), price: p.price_acoin || 0,
    badge: "Shop", seller_name: "", route: `/app/afumarket?section=product&id=${p.id}`,
  })));
  if (freelanceRes.data) market.push(...(freelanceRes.data as any[]).map((p: any) => ({
    id: p.id, kind: "freelance" as const, title: p.title, desc: p.description,
    emoji: p.emoji || "💼", image_url: null, price: p.price || 0,
    badge: "Freelance", seller_name: (p.profiles as any)?.display_name || "",
    route: `/app/afufreelance`,
  })));
  if (communitiesRes.data) market.push(...(communitiesRes.data as any[]).map((p: any) => ({
    id: p.id, kind: "community" as const, title: p.name, desc: p.description,
    emoji: p.emoji || "🏠", image_url: null, price: p.price || 0,
    badge: "Community", seller_name: (p.profiles as any)?.display_name || "",
    route: `/paid-communities`,
  })));

  const jobs: JobResult[] = ((jobsRes.data || []) as any[]).map((job: any) => {
    const organization = (job.organization_pages as any) || {};
    return {
      id: job.id, title: job.title, job_type: job.job_type || null, location: job.location || null,
      description: job.description || null, apply_url: job.apply_url || null, created_at: job.created_at,
      company_name: organization.name || "Company", company_logo: organization.logo_url || null,
      company_slug: organization.slug || null,
    };
  });

  return {
    people,
    posts: wantsImages ? posts.filter((post) => Boolean(post.image_url)) : posts,
    videos,
    channels,
    groups: [],
    events,
    gifts,
    market,
    jobs,
    music: musicTracks,
  };
}

// ─── AI Insight Fetcher ───────────────────────────────────────────────────────

/** Names/counts of what the current search actually returned, for the AI overview. */
function buildAiSearchContext(
  matchedQuery: string,
  results: AllResults,
  football: FootballSearchResult[],
  nearMatch: DidYouMeanState | null,
): AiSearchContext {
  const counts: string[] = [];
  const count = (label: string, value: number) => { if (value > 0) counts.push(`${label}: ${value}`); };
  count("people", results.people.length);
  count("posts", results.posts.length);
  count("videos", results.videos.length);
  count("channels", results.channels.length);
  count("groups", results.groups.length);
  count("events", results.events.length);
  count("gifts", results.gifts.length);
  count("market", results.market.length);
  count("jobs", results.jobs.length);
  count("music", results.music.length);
  count("football", football.length);

  const top: string[] = [];
  const push = (line: string) => { if (top.length < 8) top.push(line); };
  for (const person of results.people.slice(0, 3)) {
    if (person.kind === "org") {
      push(`organization page "${person.name}" (@${person.slug})`);
      continue;
    }
    push(`profile ${person.display_name} (@${person.handle}${person.xp ? `, ${formatCompactAmount(person.xp)} XP` : ""})`);
  }
  for (const channel of results.channels.slice(0, 2)) {
    push(`channel "${channel.name}"${channel.handle ? ` (@${channel.handle})` : ""} with ${formatCompactAmount(channel.subscriber_count)} subscribers`);
  }
  for (const group of results.groups.slice(0, 2)) {
    push(`group "${group.name}" with ${formatCompactAmount(group.member_count)} members`);
  }
  for (const post of results.posts.slice(0, 3)) {
    const title = (post.article_title || post.content || "").replace(/\s+/g, " ").trim().slice(0, 70);
    if (!title) continue;
    push(`post "${title}" by ${post.author_name || post.author_handle} with ${formatCompactAmount(post.view_count)} views`);
  }
  for (const video of results.videos.slice(0, 2)) {
    const title = (video.content || "").replace(/\s+/g, " ").trim().slice(0, 70);
    if (!title) continue;
    push(`video "${title}" by ${video.author_name || video.author_handle} with ${formatCompactAmount(video.view_count)} views`);
  }
  for (const event of results.events.slice(0, 2)) push(`event "${event.title}" by ${event.creator_name || event.creator_handle}`);
  for (const item of results.market.slice(0, 2)) push(`${item.badge} "${item.title}"${item.seller_name ? ` by ${item.seller_name}` : ""}`);
  for (const job of results.jobs.slice(0, 2)) push(`job "${job.title}" at ${job.company_name}`);
  for (const track of results.music.slice(0, 2)) push(`music "${track.title}" by ${track.artist || "unknown artist"}`);
  for (const row of football.slice(0, 3)) push(`football ${row.kind} "${row.name}"`);

  const resultCount =
    results.people.length + results.posts.length + results.videos.length + results.channels.length
    + results.groups.length + results.events.length + results.gifts.length + results.market.length
    + results.jobs.length + results.music.length + football.length;
  return {
    originalQuery: nearMatch?.original,
    matchedQuery,
    resultCount,
    categoryCounts: counts.join(", "),
    topResults: top,
  };
}

/** Robustly extract and parse a JSON object from an AI reply that may include markdown fences or prose. */
function parseAiJson(raw: string): Record<string, any> | null {
  if (!raw) return null;
  // Strip markdown code fences if present (```json ... ``` or ``` ... ```)
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenceMatch ? fenceMatch[1].trim() : raw;
  // Find the outermost JSON object
  const objMatch = candidate.match(/\{[\s\S]*\}/);
  if (!objMatch) return null;
  try {
    return JSON.parse(objMatch[0]);
  } catch {
    return null;
  }
}

async function fetchAiInsight(query: string, context?: AiSearchContext): Promise<AiInsight | null> {
  // Fast path: check for navigation intent locally before hitting AI
  const navIntent = detectNavIntent(query);

  // What the search actually returned, so the overview never invents data.
  const contextBlock = context
    ? `

REAL SEARCH DATA for "${context.matchedQuery || query}" — ground every overview claim in it, never invent names, counts or numbers:
${context.originalQuery ? `- typed words: "${context.originalQuery}" (no exact match found for them)` : ""}
- total results: ${context.resultCount}
- results by category: ${context.categoryCounts || "none"}
- top results: ${context.topResults.length > 0 ? context.topResults.join("; ") : "none"}`
    : "";

  try {
    const raw = await askAi(
      `Search query: "${query}"${contextBlock}`,
      `You are AfuChat's intelligent search and navigation assistant. Analyze the user's query in context of the AfuChat platform and return a JSON object that helps them find what they need OR navigate directly to the right screen.

${buildNavigationContext()}

AfuChat search categories (for content search):
- people: user profiles, @handles, bios, organisations
- posts: text posts, articles, photo posts with hashtags/mentions
- videos: short and long video content, tutorials, vlogs
- channels: broadcast feeds by creators/brands (like Telegram channels)
- events: ticketed or free real-world/virtual events
- gifts: virtual digital gifts users send each other
- market: products, freelance services, paid communities
- jobs: job and internship listings by companies

IMPORTANT — detect the query type:
1. If the query is a NAVIGATION request ("go to wallet", "open settings", "how do I top up") → set navigateTo to the exact route path and navigateLabel to a short name, and set directAnswer to a 1-2 sentence how-to.
2. If the query is a FEATURE QUESTION ("how do I send money", "what is Nexa") → set directAnswer to a concise 2-3 sentence answer using platform knowledge, and set navigateTo if relevant.
3. If the query is a CONTENT SEARCH (looking for users/posts/videos) → set bestCategory and leave navigateTo empty.

Reply ONLY with a single JSON object — no markdown, no code fences, no explanation outside JSON:
{"summary":"1-2 sentences on what the user wants","intent":"navigation|question|person|content|video|topic|product|service|event|job|gift|community|mixed","bestCategory":"people|posts|videos|channels|events|gifts|market|jobs|all","keyTerms":["term1","term2"],"suggestions":["refined search 1","related search 2"],"explanation":"one sentence on why bestCategory is best","actions":["specific step 1","specific step 2","specific step 3"],"keyDetails":[{"lead":"short bold lead-in","detail":"one concrete sentence grounded in the real search data"}],"differentWords":["matched word"],"navigateTo":"","navigateLabel":"","directAnswer":""}

- navigateTo: exact route path like /app/afupay or /app/afupay?section=airtime (empty string if not a nav query)
- navigateLabel: short human name for the destination (empty if no nav)
- directAnswer: concise answer if this is a how-to or feature question (empty if pure content search)
- actions: 2-3 concrete steps the user should take in AfuChat
- keyDetails: 2-5 entries that summarise what the search actually found (result counts, best category, notable results with their follower/subscriber/view counts). Use ONLY the real search data provided; when no search data is provided, describe what the platform has for these key terms. Leave [] if there is nothing concrete to say.
- differentWords: when the typed words had no exact match and the results were found for other words, list those matched words (max 4). Otherwise leave [].`,
      { fast: true, maxTokens: 700, feature: "search" },
    );
    const parsed = parseAiJson(raw);
    if (!parsed) return navIntent ? { summary: `Navigate to ${navIntent.label}`, intent: "navigation", bestCategory: "all", keyTerms: [], suggestions: [], explanation: "", actions: [], navigateTo: navIntent.route, navigateLabel: navIntent.label } : null;
    const modelRoute =
      typeof parsed.navigateTo === "string" &&
      parsed.navigateTo &&
      isValidInternalRoute(parsed.navigateTo)
        ? parsed.navigateTo
        : undefined;
    const destination = modelRoute ?? navIntent?.route;
    return {
      summary:       typeof parsed.summary       === "string" ? parsed.summary       : "",
      intent:        typeof parsed.intent         === "string" ? parsed.intent         : "mixed",
      bestCategory:  typeof parsed.bestCategory   === "string" ? parsed.bestCategory   : "all",
      keyTerms:      Array.isArray(parsed.keyTerms)    ? parsed.keyTerms    : [],
      suggestions:   Array.isArray(parsed.suggestions)  ? parsed.suggestions  : [],
      explanation:   typeof parsed.explanation    === "string" ? parsed.explanation    : "",
      actions:       Array.isArray(parsed.actions)     ? parsed.actions     : [],
      navigateTo:    destination,
      navigateLabel: modelRoute
        ? (typeof parsed.navigateLabel === "string" && parsed.navigateLabel ? parsed.navigateLabel : undefined)
        : (destination ? navIntent?.label : undefined),
      directAnswer:  typeof parsed.directAnswer   === "string" && parsed.directAnswer ? parsed.directAnswer : undefined,
      keyDetails:    Array.isArray(parsed.keyDetails)
        ? parsed.keyDetails
            .filter((item: any) => item && typeof item === "object"
              && typeof item.detail === "string" && item.detail.trim().length > 0)
            .map((item: any) => ({ lead: typeof item.lead === "string" ? item.lead : "", detail: item.detail }))
            .slice(0, 6)
        : [],
      differentWords: Array.isArray(parsed.differentWords)
        ? parsed.differentWords.filter((word: any): word is string => typeof word === "string" && word.trim().length > 0).slice(0, 4)
        : [],
    } as AiInsight;
  } catch (error) {
    // A spent AI allowance is not a failure of search — the caller keeps the
    // plain results and simply skips the assistant card.
    if (error instanceof AiQuotaError) throw error;
    return navIntent ? { summary: `Navigate to ${navIntent.label}`, intent: "navigation", bestCategory: "all", keyTerms: [], suggestions: [], explanation: "", actions: [], navigateTo: navIntent.route, navigateLabel: navIntent.label } : null;
  }
}

// ─── Video Thumbnail Cache ────────────────────────────────────────────────────
const thumbCache = new Map<string, string>();

function VideoThumbnailImage({ videoUrl, imageUrl, style }: { videoUrl: string; imageUrl: string | null; style: any }) {
  const [thumbUri, setThumbUri] = useState<string | null>(imageUrl || null);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (thumbUri || tried) return;
    setTried(true);
    if (thumbCache.has(videoUrl)) {
      setThumbUri(thumbCache.get(videoUrl)!);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const VideoThumbnails = require("expo-video-thumbnails");
    VideoThumbnails.getThumbnailAsync(videoUrl, { time: 1500 })
      .then(({ uri }: { uri: string }) => {
        thumbCache.set(videoUrl, uri);
        setThumbUri(uri);
      })
      .catch(() => {});
  }, [videoUrl]);

  if (thumbUri) {
    return <ExpoImage source={{ uri: thumbUri }} style={style} contentFit="cover" cachePolicy="memory-disk" />;
  }
  return null;
}

// ─── Avatar Placeholder ───────────────────────────────────────────────────────

function AvatarPlaceholder({ name, size, color }: { name: string; size: number; color: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", backgroundColor: color + "22" }}>
      <Text style={{ color, fontSize: size * 0.4, fontFamily: "Inter_700Bold" }}>{(name || "?")[0].toUpperCase()}</Text>
    </View>
  );
}

// ─── Skeleton row ─────────────────────────────────────────────────────────────

function RowSkeleton() {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14 }}>
      <Skeleton width={48} height={48} borderRadius={24} />
      <View style={{ flex: 1, gap: 8 }}>
        <Skeleton width="60%" height={13} borderRadius={6} />
        <Skeleton width="40%" height={11} borderRadius={6} />
      </View>
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export function SearchScreen({
  title = "AfuSearch",
  initialTab,
  hasAppBottomNav = true,
}: {
  title?: string;
  initialTab?: SearchTab;
  hasAppBottomNav?: boolean;
} = {}) {
  const { playMusic, activeMusic } = useGlobalMusicPlayer();
  const { user, subscription } = useAuth();
  // The shared daily AI allowance: the search assistant draws from it, and the
  // notice warns before it runs out and offers the upgrade once it has.
  const { budget: aiQuotaBudget, refresh: refreshAiQuota } = useAiQuota();
  // A spent allowance keeps the overview in place — blurred and locked — rather
  // than dropping the assistant out of the results.
  const aiAllowanceSpent =
    !!aiQuotaBudget && Number.isFinite(aiQuotaBudget.limit) && aiQuotaBudget.remaining <= 0;
  const { t } = useLanguage();
  const { colors: themeColors, isDark: themeIsDark } = useTheme();
  // Shadow the module-level BRAND constant so every reference inside this
  // component (and all its inner functions) uses the user's chosen accent.
  const isAfuSearch = title === "AfuSearch";
  const colors = themeColors;
  const isDark = themeIsDark;
  const BRAND = colors.accent;
  const requestedTab: SearchTab = initialTab && TABS.some((item) => item.id === initialTab)
    ? initialTab
    : "all";

  const CATEGORIES = [
    { id: "people",   label: "People",   icon: "people",        gradient: [BRAND,  Colors.brandDark]   as [string,string] },
    { id: "posts",    label: "Posts",    icon: "document-text", gradient: [BRAND, Colors.status.info] as [string,string] },
    { id: "videos",   label: "Videos",   icon: "play-circle",   gradient: [RED,    "#FF6B6B"]   as [string,string] },
    { id: "channels", label: "Channels", icon: "megaphone",     gradient: [PURPLE, "#A855F7"]   as [string,string] },
    { id: "events",   label: "Events",   icon: "calendar",      gradient: [WARN,   "#FFCC00"]   as [string,string] },
    { id: "jobs",     label: "Jobs",     icon: "briefcase",     gradient: [SUCCESS,"#30D158"]   as [string,string] },
    { id: "gifts",    label: "Gifts",    icon: "gift",          gradient: [GOLD,   "#F59E0B"]   as [string,string] },
    { id: "market",   label: "Market",   icon: "storefront",    gradient: [INDIGO, "#7986CB"]   as [string,string] },
    { id: "football", label: "Football", icon: "football",      gradient: ["#247A4B", "#69A85D"] as [string,string] },
  ];

  const insets = useSafeAreaInsets();
  const { width: SW } = useWindowDimensions();
  const { tag: incomingTag, q: incomingQ, imageUrl: incomingImageUrl, entry: incomingEntry } = useLocalSearchParams<{ tag?: string; q?: string; imageUrl?: string; entry?: string }>();
  const handledTagRef = useRef<string | null>(null);
  const handledQRef   = useRef<string | null>(null);
  const handledImageRef = useRef<string | null>(null);

  const scrollPB = insets.bottom + (hasAppBottomNav ? 90 : 16);

  const inputRef    = useRef<TextInputInstance>(null);
  const overlayInputRef = useRef<TextInputInstance>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const searchIdRef = useRef(0);
  const suggestionRequestRef = useRef(0);
  const suggestionAbortRef = useRef<AbortController | null>(null);
  const searchEngagementSentRef = useRef(new Map<string, number>());

  const [query,        setQuery]        = useState("");
  const [searchOverlayOpen, setSearchOverlayOpen] = useState(incomingEntry === "chats");
  const [tab,          setTab]          = useState<SearchTab>(requestedTab);
  const sortMode: SortMode = "relevance";
  const dateRange: DateRange = "all";
  const verifiedOnly = false;
  const [loading,     setLoading]     = useState(false);
  const [results,     setResults]     = useState<AllResults>(EMPTY);
  const [footballResults, setFootballResults] = useState<FootballSearchResult[]>([]);
  const [footballNotice, setFootballNotice] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  function cancelActiveSuggestionRequest() {
    suggestionAbortRef.current?.abort();
    suggestionAbortRef.current = null;
  }
  const [history,          setHistory]          = useState<string[]>([]);
  const [saved,            setSaved]            = useState<SavedSearch[]>([]);
  const [personalizedTags, setPersonalizedTags] = useState<string[]>([]);
  const [searchSuggestions, setSearchSuggestions] = useState<SearchSuggestionItem[]>([]);
  const relatedTermsRef = useRef({ all: [] as string[], posts: [] as string[], people: [] as string[], videos: [] as string[] });
  const relatedIndexReadyRef = useRef<Promise<void> | null>(null);
  const [didYouMean, setDidYouMean] = useState<DidYouMeanState | null>(null);
  // Assistant insight for the current search. It is a bonus layer on top of the
  // plain results: when the user's AI allowance is spent it simply stays empty
  // and search keeps working, just without the extra accuracy.
  const [aiInsight, setAiInsight] = useState<AiInsight | null>(null);
  const aiBlockedRef = useRef(false);
  // Prefetched AI insights: one fetch per term, reused by the submit path so a
  // later Enter press never spends a second AI action on the same words.
  const aiInsightCacheRef = useRef(new Map<string, AiInsight | null>());
  const lastAiTermRef = useRef<string | null>(null);
  const aiInFlightTermRef = useRef<string | null>(null);
  const aiDebounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Latest results, so the prefetched AI context is grounded in what the
  // current (possibly empty) result set actually contains.
  const resultsRef = useRef<AllResults>(EMPTY);
  const footballResultsRef = useRef<FootballSearchResult[]>([]);
  // True while the visible rows are popular-content fillers rather than
  // matches for the typed words.
  const [popularFillActive, setPopularFillActive] = useState(false);

  useEffect(() => { resultsRef.current = results; }, [results]);
  useEffect(() => { footballResultsRef.current = footballResults; }, [footballResults]);

  useLayoutEffect(() => {
    setTab(requestedTab);
  }, [requestedTab]);

  const selectSearchTab = useCallback((next: SearchTab) => {
    setTab(next);
    if (isAfuSearch) router.setParams({ section: next === "all" ? undefined : next });
  }, [isAfuSearch]);

  useEffect(() => {
    if (!searchOverlayOpen || !isAfuSearch) return;
    const timer = setTimeout(() => overlayInputRef.current?.focus(), Platform.OS === "web" ? 40 : 120);
    return () => clearTimeout(timer);
  }, [searchOverlayOpen, isAfuSearch]);

  const [trendingPosts,    setTrendingPosts]    = useState<PostResult[]>([]);
  const [trendingPeople,   setTrendingPeople]   = useState<PersonResult[]>([]);
  const [trendingHashtags, setTrendingHashtags] = useState<{ tag: string; count: number }[]>([]);
  const [trendingVideos,   setTrendingVideos]   = useState<VideoResult[]>([]);
  const [trendingMusic,    setTrendingMusic]    = useState<AfuMusicTrack[]>([]);
  const [trendingSearches, setTrendingSearches] = useState<RankedSearchTerm[]>([]);

  const [lensResult, setLensResult] = useState<LensResult | null>(null);
  const [lensImageUri, setLensImageUri] = useState<string | null>(null);
  const [lensLoading, setLensLoading] = useState(false);
  const [lensError, setLensError] = useState<string | null>(null);
  const [imageSourceSheetOpen, setImageSourceSheetOpen] = useState(false);
  const isVisualSearchActive = Boolean(lensImageUri || lensLoading || lensResult);
  const lensRetryImageRef = useRef<{ uri: string; imageBase64: string; mimeType: string } | null>(null);

  useEffect(() => {
    if (incomingTag && incomingTag !== handledTagRef.current) {
      handledTagRef.current = incomingTag;
      const q = `#${incomingTag}`;
      setQuery(q);
      performSearch(q, "posts", verifiedOnly, sortMode, dateRange);
    }
  }, [incomingTag]);

  useEffect(() => {
    if (incomingQ && incomingQ !== handledQRef.current) {
      handledQRef.current = incomingQ;
      setQuery(incomingQ);
      // A deep-linked query is a submitted search: it gets the AI overview and
      // lands in history exactly like one typed into the bar.
      performSearch(incomingQ, tab, verifiedOnly, sortMode, dateRange, true, undefined, true);
    }
  }, [incomingQ]);

  useEffect(() => {
    if (incomingImageUrl && incomingImageUrl !== handledImageRef.current) {
      handledImageRef.current = incomingImageUrl;
      void searchImageUri(incomingImageUrl);
    }
  }, [incomingImageUrl]);

  useEffect(() => {
    loadInitial();
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      cancelPendingAiPrefetch(true);
      cancelActiveSuggestionRequest();
      suggestionRequestRef.current += 1;
    };
  }, []);

  async function loadInitial() {
    const postIndexLoad = loadTrendingHashtags();
    if (isAfuSearch) {
      relatedIndexReadyRef.current = postIndexLoad.then(() => {}).catch(() => {});
      getRankedSearchSuggestions("", 8)
        .then(setTrendingSearches)
        .catch((error) => console.warn("[AfuSearch] Could not load shared trends:", error?.message || error));
      void loadTrendingVideos();
      if (user) {
        void listMusicTracks()
          .then((tracks) => setTrendingMusic([...tracks].sort((a, b) => (b.plays || 0) - (a.plays || 0)).slice(0, 6)))
          .catch((error) => console.warn("[AfuSearch] Could not load music discovery:", error?.message || error));
      }
    } else {
      const peopleLoad = loadTrendingPeople();
      relatedIndexReadyRef.current = Promise.all([peopleLoad, postIndexLoad])
        .then(() => {})
        .catch(() => {});
      loadTrendingVideos();
      getPersonalizedTags(14).then((tags) => { if (tags.length > 0) setPersonalizedTags(tags); }).catch(() => {});
    }

    const [h, s] = await Promise.all([getSearchHistory(), getSavedSearches()]);
    setHistory(h); setSaved(s);
  }

  function localSuggestionsFor(text: string, recentTerms: string[] = []): string[] {
    if (isAfuSearch && text.trim().startsWith("#")) {
      const tagCandidates = [
        ...recentTerms.filter((term) => term.trim().startsWith("#")),
        ...history.filter((term) => term.trim().startsWith("#")),
        ...personalizedTags.map((tag) => `#${tag.replace(/^#+/, "")}`),
        ...trendingHashtags.map(({ tag }) => `#${tag}`),
      ];
      return buildSearchTermSuggestions(text, tagCandidates);
    }

    const candidates = [
      ...recentTerms,
      ...history,
      ...personalizedTags,
      ...(isAfuSearch ? [] : FALLBACK_TAGS),
      ...trendingHashtags.map(({ tag }) => tag),
      ...trendingPeople.flatMap((person) => [person.display_name, `@${person.handle}`]),
      ...(isAfuSearch
        ? [
            ...relatedTermsRef.current.posts,
            ...relatedTermsRef.current.videos,
            ...relatedTermsRef.current.people,
          ]
        : []),
    ];
    return buildSearchTermSuggestions(text, candidates);
  }

  function mergeSuggestionItems(
    text: string,
    rankedTerms: RankedSearchTerm[],
    profiles: SearchProfileSuggestion[],
    contentSuggestions: PlatformSearchSuggestion[],
    localTerms: string[],
  ): SearchSuggestionItem[] {
    const normalizedQuery = normalizeSearchTerm(text);
    const profileQuery = normalizedQuery.replace(/^@+/, "");
    const orderedProfiles = [...profiles].sort((a, b) => {
      const aExact = normalizeSearchTerm(a.handle) === profileQuery
        || normalizeSearchTerm(a.display_name) === normalizedQuery;
      const bExact = normalizeSearchTerm(b.handle) === profileQuery
        || normalizeSearchTerm(b.display_name) === normalizedQuery;
      return Number(bExact) - Number(aExact);
    });
    const exactProfiles = orderedProfiles.filter((profile) =>
      normalizeSearchTerm(profile.handle) === profileQuery
      || normalizeSearchTerm(profile.display_name) === normalizedQuery,
    );
    const partialProfiles = orderedProfiles.filter((profile) => !exactProfiles.includes(profile));
    const items: SearchSuggestionItem[] = [
      // Shared, completed-search trends always lead the list.
      ...rankedTerms.slice(0, 3).map((row) => ({
        kind: "term" as const,
        term: row.term,
        score: row.score,
        growth: row.growth,
        engagementRate: row.engagementRate,
        exactMatch: row.exactMatch,
      })),
      ...contentSuggestions.slice(0, 4).map((content) => ({ kind: "content" as const, content })),
      ...exactProfiles.slice(0, 2).map((profile) => ({ kind: "profile" as const, profile })),
      ...partialProfiles.slice(0, 2).map((profile) => ({ kind: "profile" as const, profile })),
      ...localTerms.map((term) => ({
        kind: "term" as const,
        term,
        score: 0,
        growth: 0,
        engagementRate: 0,
        exactMatch: false,
      })),
    ];
    const seen = new Set<string>();
    return items.filter((item) => {
      const key = item.kind === "profile"
        ? `profile:${item.profile.profile_id}`
        : item.kind === "content"
          ? `content:${item.content.source_type}:${item.content.source_id}`
          : `term:${normalizeSearchTerm(item.term)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 8);
  }

  function updateRelatedTerms(scope: "posts" | "people" | "videos", values: Array<string | null | undefined>) {
    relatedTermsRef.current[scope] = extractSearchableTerms(values).slice(0, 1500);
    relatedTermsRef.current.all = Array.from(new Set([
      ...relatedTermsRef.current.posts,
      ...relatedTermsRef.current.videos,
      ...relatedTermsRef.current.people,
    ])).slice(0, 3000);
  }

  async function loadTrendingPeople() {
    const { data } = await supabase
      .from("profiles")
        .select("id, handle, display_name, avatar_url, bio, show_bio_publicly, is_verified, is_organization_verified, current_grade, country, xp")
      .eq("is_verified", true)
      .or("hide_from_search.is.null,hide_from_search.eq.false")
      .order("xp", { ascending: false })
      .limit(12);
    if (data) {
      setTrendingPeople(data.map((p: any) => ({
        ...p,
        bio: p.show_bio_publicly === false ? null : p.bio,
        kind: "profile",
      })));
      updateRelatedTerms("people", data.flatMap((p: any) => [p.display_name, p.handle]));
    }
  }

  async function loadTrendingHashtags() {
    try {
      const { data } = await supabase.from("posts")
        .select("id, slug, public_number, content, article_title, post_type, view_count, image_url, author_id, created_at")
        .eq("visibility", "public")
        .order("created_at", { ascending: false })
        .limit(80);
      if (!data) return;
      updateRelatedTerms("posts", data
        .filter((post: any) => post.post_type !== "video")
        .flatMap((post: any) => [post.content, post.article_title]));
      updateRelatedTerms("videos", data
        .filter((post: any) => post.post_type === "video")
        .map((post: any) => post.content));
      const RE = /#(\w{2,30})/g;
      const scores: Record<string, number> = {};
      for (const p of data) {
        if (!p.content) continue;
        RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = RE.exec(p.content))) {
          const t = m[1].toLowerCase();
          scores[t] = (scores[t] || 0) + 1 + Math.log1p(p.view_count || 0) * 0.15;
        }
      }
      setTrendingHashtags(
        Object.entries(scores)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 20)
          .map(([tag, score]) => ({ tag, count: Math.max(1, Math.round(score)) }))
      );
      const featured = data
        .filter((post: any) => post.post_type !== "video" && (post.content || post.article_title))
        .sort((a: any, b: any) => (b.view_count || 0) - (a.view_count || 0))
        .slice(0, 5);
      if (featured.length > 0) void loadFeaturedPosts(featured).catch(() => {});
    } catch {}
  }

  async function loadFeaturedPosts(posts: any[]) {
    const authorIds = [...new Set(posts.map((post) => post.author_id).filter(Boolean))] as string[];
    const { data: profiles } = authorIds.length
      ? await supabase.from("profiles").select("id, display_name, handle, avatar_url").in("id", authorIds)
      : { data: [] as any[] };
    const profileById = new Map((profiles || []).map((profile: any) => [profile.id, profile]));
    setTrendingPosts(posts.map((post) => {
      const author = profileById.get(post.author_id) || {} as any;
      return {
        id: post.id,
        content: post.content || post.article_title || "",
        image_url: post.image_url || null,
        author_id: post.author_id,
        author_handle: author.handle || "",
        author_name: author.display_name || "",
        author_avatar: author.avatar_url || null,
        view_count: post.view_count || 0,
        created_at: post.created_at,
        post_type: post.post_type || "text",
        article_title: post.article_title || null,
      };
    }));
  }

  async function loadTrendingVideos() {
    try {
      const { data } = await supabase
        .from("posts")
        .select("id, content, video_url, image_url, author_id, view_count, created_at, audio_name")
        .eq("post_type", "video")
        .eq("visibility", "public")
        .not("video_url", "is", null)
        .order("view_count", { ascending: false })
        .limit(8);
      if (!data || data.length === 0) return;
      const ids = [...new Set(data.map((v: any) => v.author_id))] as string[];
      const { data: profiles } = await supabase.from("profiles").select("id, display_name, handle, avatar_url").in("id", ids);
      const pm = new Map((profiles || []).map((p: any) => [p.id, p]));
      const videos: VideoResult[] = data.map((v: any) => {
        const a = pm.get(v.author_id) || {} as any;
        return {
          id: v.id, content: v.content || "", video_url: v.video_url,
          image_url: v.image_url || null, author_id: v.author_id,
          author_handle: a.handle || "", author_name: a.display_name || "",
          author_avatar: a.avatar_url || null, view_count: v.view_count || 0,
          created_at: v.created_at, audio_name: v.audio_name || null, duration_seconds: null,
        };
      });
      setTrendingVideos(videos);
      updateRelatedTerms("videos", videos.flatMap((video) => [video.content, video.audio_name]));
    } catch {}
  }

  // ── Main search ─────────────────────────────────────────────────────────────

  /**
   * Asks the search assistant about a query, spending one AI action from the
   * user's shared daily allowance. Signed-out users, and users whose allowance
   * is spent, get plain search results with no assistant card.
   */
  async function loadAiAssistant(term: string, context?: AiSearchContext) {
    if (!user || aiBlockedRef.current || term.trim().length < 3) return;
    const normalizedTerm = normalizeSearchTerm(term);
    if (aiInsightCacheRef.current.has(normalizedTerm)) {
      // Already fetched for this exact term — reuse the cached insight instead
      // of spending a second AI action on the same words.
      setAiInsight(aiInsightCacheRef.current.get(normalizedTerm) ?? null);
      return;
    }
    if (aiInFlightTermRef.current === normalizedTerm) return;
    const tier = getActivePlanTier(subscription) as "free" | "silver" | "gold" | "platinum";
    const budget = await getAiBudget(tier);
    if (!budget.allowed) {
      aiBlockedRef.current = true;
      setAiInsight(null);
      void refreshAiQuota();
      return;
    }
    aiInFlightTermRef.current = normalizedTerm;
    try {
      const insight = await fetchAiInsight(term.trim(), context);
      if (aiInsightCacheRef.current.size >= 24) {
        const oldestKey = aiInsightCacheRef.current.keys().next().value;
        if (oldestKey !== undefined) aiInsightCacheRef.current.delete(oldestKey);
      }
      // Only real answers are cached: a failed or empty one must not poison the
      // term for the rest of the session.
      if (insight) aiInsightCacheRef.current.set(normalizedTerm, insight);
      setAiInsight(insight);
      void refreshAiQuota();
    } catch (error) {
      if (error instanceof AiQuotaError) {
        aiBlockedRef.current = true;
        setAiInsight(null);
        void refreshAiQuota();
      }
    } finally {
      if (aiInFlightTermRef.current === normalizedTerm) aiInFlightTermRef.current = null;
    }
  }

  function cancelPendingAiPrefetch(clearTerm = false) {
    if (aiDebounceRef.current) {
      clearTimeout(aiDebounceRef.current);
      aiDebounceRef.current = undefined;
    }
    if (clearTerm) lastAiTermRef.current = null;
  }

  /**
   * Starts the AI overview before Enter is pressed: ~700ms after typing stops,
   * the assistant insight for the current term is fetched (or restored from
   * the cache). The last-term, in-flight and cache guards keep it to at most
   * one AI action per term, so the later submit never spends a second one.
   */
  function scheduleAiPrefetch(text: string) {
    cancelPendingAiPrefetch();
    const term = text.trim();
    if (term.length === 0) {
      // Query cleared or emptied — nothing may fire for the previous term.
      lastAiTermRef.current = null;
      return;
    }
    if (!user || aiBlockedRef.current || term.length < 3) return;
    const normalizedTerm = normalizeSearchTerm(term);
    const cachedInsight = aiInsightCacheRef.current.get(normalizedTerm);
    if (cachedInsight !== undefined) {
      // Already fetched for this term — surface it right away, no AI spend.
      setAiInsight(cachedInsight);
      return;
    }
    // A new term: drop the previous answer so the panel never shows an
    // overview written for different words.
    setAiInsight(null);
    if (aiInFlightTermRef.current === normalizedTerm || lastAiTermRef.current === normalizedTerm) return;
    aiDebounceRef.current = setTimeout(() => {
      aiDebounceRef.current = undefined;
      lastAiTermRef.current = normalizedTerm;
      const currentContext = buildAiSearchContext(term, resultsRef.current, footballResultsRef.current, null);
      void loadAiAssistant(term, currentContext.resultCount > 0 ? currentContext : undefined);
    }, 700);
  }

  const performSearch = useCallback(async function runSearch(
    q: string,
    currentTab: SearchTab,
    vOnly: boolean,
    sort: SortMode,
    dr: DateRange,
    allowDidYouMean = true,
    fallbackFor?: DidYouMeanState,
    recordExplicitSubmission = false,
    keywordOrigin?: string,
    inheritedId?: number,
  ): Promise<number> {
    const trimmed = q.trim();
    if (!fallbackFor) { setDidYouMean(null); setPopularFillActive(false); }
    if (trimmed.length < 1 && currentTab !== "videos" && currentTab !== "jobs") {
      setResults(EMPTY); setFootballResults([]); setFootballNotice(null); setHasSearched(false); setDidYouMean(null); setAiInsight(null); setPopularFillActive(false); return 0;
    }
    if (recordExplicitSubmission) setAiInsight(null);

    const id = inheritedId ?? ++searchIdRef.current;
    setLoading(true); setHasSearched(true);
    const all = currentTab === "all";
    const cutoff = dateRangeCutoff(dr);

    try {
      const wantsPeople   = all || currentTab === "people";
      const wantsPosts    = all || currentTab === "posts" || currentTab === "images";
      const wantsVideos   = all || currentTab === "videos";
      const wantsChannels = all || currentTab === "channels";
      const wantsEvents   = all || currentTab === "events";
      const wantsGifts    = all || currentTab === "gifts";
      const wantsMarket   = all || currentTab === "market";
      const wantsJobs     = all || currentTab === "jobs";
      const wantsMusic    = all || currentTab === "music";

      const requestedTypes: string[] = [];
      if (wantsPeople) requestedTypes.push("profile", "organization_page");
      if (wantsPosts) requestedTypes.push("post");
      if (wantsVideos) requestedTypes.push("video");
      if (wantsChannels) requestedTypes.push("channel");
      if (wantsChannels && trimmed.length > 0) requestedTypes.push("group");
      if (wantsEvents) requestedTypes.push("event");
      if (wantsGifts) requestedTypes.push("gift");
      if (wantsJobs) requestedTypes.push("job");
      if (wantsMarket) requestedTypes.push("product", "freelance", "paid_community");
      if (wantsMusic && trimmed.length > 0) requestedTypes.push("music");

      const { data: indexData, error: indexError } = await supabase.rpc("search_public_content", {
        p_query: trimmed,
        p_types: requestedTypes,
        p_limit_per_type: all ? 6 : 30,
        p_since: cutoff,
        p_verified_only: vOnly,
        p_sort_mode: sort,
      });
      if (indexError) throw indexError;
      const indexRows: SearchIndexRow[] = Array.isArray(indexData) ? indexData : [];
      const idsFor = (type: string) => indexRows
        .filter((row) => row.source_type === type && typeof row.source_id === "string")
        .map((row) => row.source_id);
      const sortBySearchRank = <T extends { id: string }>(rows: T[], type: string): T[] => {
        const rank = new Map(idsFor(type).map((sourceId, index) => [sourceId, index]));
        return rows.slice().sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER));
      };

      const [peopleRes, orgPageRes, postsRes, videosRes, channelsRes, groupsRes, eventsRes, giftsRes, jobsRes, musicRes] =
        await Promise.all([
          wantsPeople
            ? supabase.rpc("get_public_search_profiles", {
                p_ids: idsFor("profile"),
              })
            : Promise.resolve({ data: [] }),

          wantsPeople
            ? idsFor("organization_page").length
              ? supabase.from("organization_pages")
                .select("id, name, slug, logo_url, description")
                .in("id", idsFor("organization_page"))
              : Promise.resolve({ data: [] })
            : Promise.resolve({ data: [] }),

          wantsPosts
            ? idsFor("post").length
              ? (() => {
                let pq = supabase.from("posts")
                  .select("id, slug, public_number, content, image_url, author_id, view_count, created_at, post_type, article_title")
                  .in("id", idsFor("post"))
                  .eq("visibility", "public")
                  .or("is_blocked.is.null,is_blocked.eq.false")
                  .neq("post_type", "video");
                if (cutoff) pq = pq.gte("created_at", cutoff);
                return pq;
              })()
              : Promise.resolve({ data: [] })
            : Promise.resolve({ data: [] }),

          wantsVideos
            ? idsFor("video").length
              ? (() => {
                let vq = supabase.from("posts")
                  .select("id, content, video_url, image_url, author_id, view_count, created_at, audio_name, video_assets(duration_seconds)")
                  .in("id", idsFor("video"))
                  .eq("post_type", "video")
                  .eq("visibility", "public")
                  .or("is_blocked.is.null,is_blocked.eq.false")
                  .not("video_url", "is", null);
                if (cutoff) vq = vq.gte("created_at", cutoff);
                return vq;
              })()
              : Promise.resolve({ data: [] })
            : Promise.resolve({ data: [] }),

          wantsChannels
            ? idsFor("channel").length
              ? supabase.from("channels")
                .select("id, name, handle, description, avatar_url, subscriber_count")
                .in("id", idsFor("channel"))
                .eq("is_public", true)
              : Promise.resolve({ data: [] })
            : Promise.resolve({ data: [] }),

          wantsChannels && trimmed.length >= 1
            ? idsFor("group").length
              ? supabase.from("chats")
                .select("id, name, handle, description, avatar_url, chat_members(count)")
                .in("id", idsFor("group"))
                .eq("is_group", true)
                .eq("is_private", false)
                .or("is_channel.is.null,is_channel.eq.false")
              : Promise.resolve({ data: [] })
            : Promise.resolve({ data: [] }),

          wantsEvents
            ? idsFor("event").length
              ? supabase.from("digital_events")
                .select("id, title, description, emoji, price, event_date, capacity, tickets_sold, creator_id, category, profiles!digital_events_creator_id_fkey(display_name, handle)")
                .in("id", idsFor("event"))
                .eq("is_active", true)
                .gte("event_date", new Date().toISOString())
              : Promise.resolve({ data: [] })
            : Promise.resolve({ data: [] }),

          wantsGifts
            ? idsFor("gift").length
              ? supabase.from("gifts")
                .select("id, name, emoji, base_xp_cost, rarity, description")
                .in("id", idsFor("gift"))
              : Promise.resolve({ data: [] })
            : Promise.resolve({ data: [] }),

          wantsJobs
            ? idsFor("job").length
              ? supabase.from("org_page_jobs")
                .select("id, title, job_type, location, description, apply_url, created_at, organization_pages!org_page_jobs_page_id_fkey(name, logo_url, slug)")
                .in("id", idsFor("job"))
                .eq("is_active", true)
              : Promise.resolve({ data: [] })
            : Promise.resolve({ data: [] }),

          wantsMusic && trimmed.length > 0
            ? searchMusicTracksByIds(idsFor("music")).catch(() => [] as AfuMusicTrack[])
            : Promise.resolve([] as AfuMusicTrack[]),
        ]);

      let marketItems: MarketResult[] = [];
      if (wantsMarket && trimmed.length > 0) {
        const productIds = idsFor("product");
        const freelanceIds = idsFor("freelance");
        const communityIds = idsFor("paid_community");
        const [prods, frees, comms] = await Promise.all([
          productIds.length
            ? supabase.from("shop_products").select("id, name, description, images, price_acoin, seller_id").in("id", productIds).eq("is_available", true)
            : Promise.resolve({ data: [] }),
          freelanceIds.length
            ? supabase.from("freelance_listings").select("id, title, description, price, emoji, seller_id, profiles!freelance_listings_seller_id_fkey(display_name, handle)").in("id", freelanceIds).eq("is_active", true)
            : Promise.resolve({ data: [] }),
          communityIds.length
            ? supabase.from("paid_communities").select("id, name, description, emoji, price, creator_id, profiles!paid_communities_creator_id_fkey(display_name, handle)").in("id", communityIds).eq("is_active", true)
            : Promise.resolve({ data: [] }),
        ]);
        if (prods.data) marketItems.push(...prods.data.map((p: any) => ({
          id: p.id, kind: "product" as const, title: p.name, desc: p.description,
          emoji: null, image_url: (p.images?.[0] || null), price: p.price_acoin || 0,
          badge: "Shop", seller_name: "", route: `/app/afumarket?section=product&id=${p.id}`,
        })));
        if (frees.data) marketItems.push(...frees.data.map((p: any) => ({
          id: p.id, kind: "freelance" as const, title: p.title, desc: p.description,
          emoji: p.emoji || "💼", image_url: null, price: p.price || 0,
          badge: "Freelance", seller_name: (p.profiles as any)?.display_name || "",
          route: `/app/afufreelance`,
        })));
        if (comms.data) marketItems.push(...comms.data.map((p: any) => ({
          id: p.id, kind: "community" as const, title: p.name, desc: p.description,
          emoji: p.emoji || "🏠", image_url: null, price: p.price || 0,
          badge: "Community", seller_name: (p.profiles as any)?.display_name || "",
          route: `/paid-communities`,
        })));
        const marketRank = new Map(
          [...productIds, ...freelanceIds, ...communityIds].map((sourceId, index) => [sourceId, index]),
        );
        marketItems.sort((a, b) =>
          (marketRank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (marketRank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
        );
      }

      if (id !== searchIdRef.current) return 0;

      const profiles2Map = new Map<string, any>();
      const needsProfiles: string[] = [];
      if (postsRes.data) needsProfiles.push(...(postsRes.data as any[]).map((p: any) => p.author_id));
      if (videosRes.data) needsProfiles.push(...(videosRes.data as any[]).map((v: any) => v.author_id));
      if (needsProfiles.length > 0) {
        const uids = [...new Set(needsProfiles)];
        const { data: ps } = await supabase.from("profiles").select("id, display_name, handle, avatar_url").in("id", uids);
        if (ps) ps.forEach((p: any) => profiles2Map.set(p.id, p));
      }

      const people: (PersonResult | OrgPageResult)[] = [
        ...sortBySearchRank((peopleRes.data || []) as any[], "profile").map((p: any) => ({ ...p, kind: "profile" as const })),
        ...sortBySearchRank((orgPageRes.data || []) as any[], "organization_page").map((o: any) => ({ ...o, kind: "org" as const })),
      ];

      const searchedPosts: PostResult[] = sortBySearchRank((postsRes.data || []) as any[], "post").map((p: any) => {
        const a = profiles2Map.get(p.author_id) || {};
        return { ...p, author_handle: a.handle || "", author_name: a.display_name || "", author_avatar: a.avatar_url || null };
      });
      const posts = currentTab === "images"
        ? searchedPosts.filter((post) => Boolean(post.image_url))
        : searchedPosts;

      const videos: VideoResult[] = sortBySearchRank((videosRes.data || []) as any[], "video").map((v: any) => {
        const a = profiles2Map.get(v.author_id) || {};
        const dur = (v.video_assets as any[] | null)?.[0]?.duration_seconds ?? null;
        return {
          id: v.id, content: v.content || "", video_url: v.video_url, image_url: v.image_url || null,
          author_id: v.author_id, author_handle: a.handle || "", author_name: a.display_name || "",
          author_avatar: a.avatar_url || null, view_count: v.view_count || 0, created_at: v.created_at,
          audio_name: v.audio_name || null, duration_seconds: dur,
        };
      });

      const channelIds = ((channelsRes.data || []) as any[]).map((ch: any) => ch.id).filter(Boolean);
      const { data: channelSubscriptions } = user && channelIds.length
        ? await supabase
            .from("channel_subscriptions")
            .select("channel_id")
            .eq("user_id", user.id)
            .in("channel_id", channelIds)
        : { data: [] as any[] };
      const subscribedChannelIds = new Set((channelSubscriptions || []).map((row: any) => row.channel_id));
      const channels: ChannelResult[] = sortBySearchRank((channelsRes.data || []) as any[], "channel").map((ch: any) => {
        return {
          id: ch.id,
          name: ch.name,
          handle: ch.handle || null,
          description: ch.description || null,
          avatar_url: ch.avatar_url || null,
          subscriber_count: ch.subscriber_count || 0,
          is_subscriber: subscribedChannelIds.has(ch.id),
        };
      });

      const groups: GroupResult[] = sortBySearchRank((groupsRes.data || []) as any[], "group").map((c: any) => {
        const countArr = c.chat_members;
        const member_count = Array.isArray(countArr) && countArr[0]?.count != null ? Number(countArr[0].count) : 0;
        return {
          id: c.id,
          name: c.name || "Unnamed",
          handle: c.handle || null,
          description: c.description || null,
          avatar_url: c.avatar_url || null,
          member_count,
        };
      });

      const events: EventResult[] = sortBySearchRank((eventsRes.data || []) as any[], "event").map((e: any) => {
        const cr = (e.profiles as any) || {};
        return {
          id: e.id, title: e.title, description: e.description, emoji: e.emoji || "🎟️",
          price: e.price || 0, event_date: e.event_date, capacity: e.capacity || 0,
          tickets_sold: e.tickets_sold || 0, category: e.category || null,
          creator_name: cr.display_name || "", creator_handle: cr.handle || "",
        };
      });

      const gifts: GiftResult[] = sortBySearchRank((giftsRes.data || []) as any[], "gift") as any[];

      const jobs: JobResult[] = sortBySearchRank((jobsRes.data || []) as any[], "job").map((j: any) => {
        const op = (j.organization_pages as any) || {};
        return {
          id: j.id, title: j.title, job_type: j.job_type || null, location: j.location || null,
          description: j.description || null, apply_url: j.apply_url || null, created_at: j.created_at,
          company_name: op.name || "Company", company_logo: op.logo_url || null, company_slug: op.slug || null,
        };
      });

      const music = sortBySearchRank((musicRes || []) as AfuMusicTrack[], "music");
      // Football search consumes three provider requests and has a separate
      // results tab. Keep ordinary AfuSearch queries entirely within AfuChat.
      const wantsFootball = currentTab === "football" && trimmed.length >= 2;
      let footballRows: FootballSearchResult[] = [];
      let providerNotice: string | null = null;
      if (wantsFootball) {
        const providerSearches = await Promise.all([
          getFootballData<Record<string, any>>("searchTeams", { search: trimmed })
            .then((data) => ({ data, error: null as string | null }))
            .catch((error) => ({ data: null, error: error instanceof Error ? error.message : "Football search is unavailable." })),
          getFootballData<Record<string, any>>("searchCompetitions", { search: trimmed })
            .then((data) => ({ data, error: null as string | null }))
            .catch((error) => ({ data: null, error: error instanceof Error ? error.message : "Football search is unavailable." })),
          getFootballData<Record<string, any>>("searchPlayers", { search: trimmed })
            .then((data) => ({ data, error: null as string | null }))
            .catch((error) => ({ data: null, error: error instanceof Error ? error.message : "Football search is unavailable." })),
        ]);
        const [teamData, leagueData, playerData] = providerSearches;
        providerNotice = teamData.error ?? leagueData.error ?? playerData.error
          ?? teamData.data?.warning ?? leagueData.data?.warning ?? playerData.data?.warning ?? null;
        footballRows = [
          ...(teamData.data?.response ?? []).map((item) => {
            const team = item.team ?? item;
            return { id: String(team.id), kind: "team" as const, name: team.name ?? "Team", subtitle: item.country ?? item.venue?.city ?? "Team", logo: team.logo ?? null };
          }),
          ...(leagueData.data?.response ?? []).map((item) => {
            const league = item.league ?? item;
            return { id: String(league.id), kind: "competition" as const, name: league.name ?? "Competition", subtitle: [league.country ?? item.country, league.season].filter(Boolean).join(" · ") || "Competition", logo: league.logo ?? null };
          }),
          ...(playerData.data?.response ?? []).map((item) => {
            const player = item.player ?? item;
            const statistics = item.statistics?.[0];
            return { id: String(player.id), kind: "player" as const, name: player.name ?? "Player", subtitle: [statistics?.team?.name, statistics?.league?.name].filter(Boolean).join(" · ") || "Player", logo: player.photo ?? null };
          }),
        ];
      }
      const finalResults: AllResults = { people, posts, videos, channels, groups, events, gifts, market: marketItems, jobs, music };
      if (id !== searchIdRef.current) return 0;

      const total = people.length + posts.length + videos.length + channels.length + groups.length
        + events.length + gifts.length + marketItems.length + jobs.length + music.length + footballRows.length;
      const publicResultCount = people.filter((item) =>
        item.kind === "org" || (item as PersonResult).is_private !== true,
      ).length
        + posts.length + videos.length + channels.length + groups.length
        + events.length + gifts.length + marketItems.length + jobs.length + music.length + footballRows.length;
      if (recordExplicitSubmission && trimmed.length > 0) {
        addToHistory(trimmed).then(setHistory).catch(() => {});
      }
      if (total === 0 && title === "AfuSearch" && allowDidYouMean && trimmed.length >= 4) {
        await relatedIndexReadyRef.current?.catch(() => {});
        if (id !== searchIdRef.current) return 0;
        const localCandidates = currentTab === "people"
          ? relatedTermsRef.current.people
          : currentTab === "posts" || currentTab === "images"
            ? relatedTermsRef.current.posts
            : currentTab === "videos"
              ? relatedTermsRef.current.videos
              : currentTab === "all"
                ? relatedTermsRef.current.all
                : [];
        const similarTerms = await getSimilarSearchTerms(trimmed, 12).catch((error) => {
          console.warn("[AfuSearch] Could not load related search terms:", error?.message || error);
          return [] as RankedSearchTerm[];
        });
        const candidates = [
          ...localCandidates,
          ...similarTerms.map((item) => item.term),
        ];
        const suggested = findRelatedSearchQuery(trimmed, candidates);
        if (suggested && suggested.toLowerCase() !== trimmed.toLowerCase()) {
          await runSearch(suggested, currentTab, vOnly, sort, dr, false, { original: trimmed, suggested }, false);
          return 0;
        }
      }

      // Progressive no-results fallback: after the "did you mean" retry, try
      // the most significant keyword(s) of the query, then popular content, so
      // the results page never dead-ends while the platform has anything to
      // show. The keyword retries inherit this search's id so a keystroke
      // still aborts the whole chain.
      if (total === 0 && id === searchIdRef.current && !keywordOrigin) {
        if (trimmed.length > 0) {
          const relaxationKeywords = significantQueryKeywords(trimmed)
            .filter((keyword) => keyword !== trimmed.toLowerCase())
            .slice(0, 3);
          for (const keyword of relaxationKeywords) {
            if (id !== searchIdRef.current) return 0;
            const keywordTotal = await runSearch(keyword, currentTab, vOnly, sort, dr, false, fallbackFor, false, trimmed, id);
            if (keywordTotal > 0) return keywordTotal;
          }
        }
        const popular = await loadPopularFallback(currentTab);
        const popularTotal = popular.people.length + popular.posts.length + popular.videos.length
          + popular.channels.length + popular.groups.length + popular.events.length
          + popular.gifts.length + popular.market.length + popular.jobs.length + popular.music.length;
        if (popularTotal > 0 && id === searchIdRef.current) {
          const typedWords = fallbackFor?.original ?? trimmed;
          setDidYouMean(null);
          setPopularFillActive(true);
          setResults(rankFallbackResults(popular, typedWords));
          setFootballResults([]);
          setFootballNotice(providerNotice);
          setLoading(false);
          if (user && typedWords.trim().length >= 3) {
            void loadAiAssistant(typedWords, buildAiSearchContext(typedWords, popular, [], null));
          }
          return popularTotal;
        }
      }

      const rankReference = keywordOrigin ?? fallbackFor?.original ?? null;
      const displayResults = rankReference ? rankFallbackResults(finalResults, rankReference) : finalResults;
      setResults(displayResults);
      setFootballResults(footballRows);
      setFootballNotice(providerNotice);
      setLoading(false);
      // One AI call per search: the explicit submission, or the corrected
      // query of a "did you mean" / keyword retry (the original search
      // returned nothing and never reached this line). The context keeps the
      // overview grounded in what the platform actually returned; the cache
      // inside loadAiAssistant makes a prefetched term a free reuse.
      const aiTerm = keywordOrigin ?? trimmed;
      if ((recordExplicitSubmission || ((fallbackFor || keywordOrigin) && total > 0)) && aiTerm.trim().length >= 3 && user) {
        void loadAiAssistant(aiTerm, buildAiSearchContext(aiTerm, displayResults, footballRows, fallbackFor ?? null));
      }
      if (keywordOrigin && total > 0) {
        setDidYouMean({ original: fallbackFor?.original ?? keywordOrigin, suggested: trimmed });
      } else if (fallbackFor) {
        setDidYouMean(total > 0 ? fallbackFor : null);
      }
      if (recordExplicitSubmission && trimmed.length > 0 && publicResultCount > 0 && user) {
        void recordSearchSubmission(trimmed, publicResultCount)
          .then((submission) => {
            if (submission.analytics_enabled) {
              trackEvent("search", { query: trimmed, tab: currentTab, results_count: total });
            }
          })
          .catch((error) => {
            console.warn("[AfuSearch] Could not record submitted search:", error?.message || error);
          });
      }
      return total;
    } catch {
      if (id === searchIdRef.current) {
        setLoading(false);
        if (fallbackFor) {
          setDidYouMean(null);
          setResults(EMPTY);
        }
      }
      return 0;
    }
  }, [user, subscription, title]);

  // ── Event handlers ───────────────────────────────────────────────────────────

  function openSearchOverlay() {
    if (!isAfuSearch) {
      inputRef.current?.focus();
      return;
    }
    setSearchOverlayOpen(true);
  }

  function closeSearchOverlay(resetDraft = false) {
    if (isAfuSearch && incomingEntry === "chats") {
      overlayInputRef.current?.blur();
      if (resetDraft) {
        setSearchOverlayOpen(false);
        safeRouter.back("/(tabs)");
      }
      return;
    }
    setSearchOverlayOpen(false);
    overlayInputRef.current?.blur();
    if (resetDraft && !hasSearched) {
      setQuery("");
      setSearchSuggestions([]);
      setDidYouMean(null);
    }
  }

  function AfuSearchBackButton({ style }: { style?: any } = {}) {
    return (
      <GlassBackButton
        fallback="/apps"
        accessibilityLabel="Go back"
        icon="arrow-back"
        iconSize={18}
        size={40}
        style={style}
      />
    );
  }

  function trackSearchClick() {
    if (!user || !query.trim()) return;
    const normalizedQuery = normalizeSearchTerm(query);
    const key = `${user.id}:${normalizedQuery}`;
    const now = Date.now();
    const previous = searchEngagementSentRef.current.get(key);
    if (previous && now - previous < 24 * 60 * 60 * 1000) return;
    searchEngagementSentRef.current.set(key, now);
    for (const [sentKey, sentAt] of searchEngagementSentRef.current) {
      if (now - sentAt >= 24 * 60 * 60 * 1000) searchEngagementSentRef.current.delete(sentKey);
    }
    void recordSearchResultEngagement(query).catch((error) => {
      if (searchEngagementSentRef.current.get(key) === now) searchEngagementSentRef.current.delete(key);
      console.warn("[AfuSearch] Could not record result engagement:", error?.message || error);
    });
  }

  function clearLensResults() {
    setLensResult(null);
    setLensImageUri(null);
    setLensError(null);
    lensRetryImageRef.current = null;
  }

  function onChangeText(t: string) {
    clearLensResults();
    setQuery(t);
    setDidYouMean(null);
    setPopularFillActive(false);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    cancelActiveSuggestionRequest();
    searchIdRef.current += 1;
    setResults(EMPTY);
    setHasSearched(false);
    setLoading(false);
    scheduleAiPrefetch(t);
    if (t.trim().length === 0) {
      suggestionRequestRef.current += 1;
      setSearchSuggestions([]); return;
    }
    const requestId = ++suggestionRequestRef.current;
    setSearchSuggestions(mergeSuggestionItems(t, [], [], [], localSuggestionsFor(t)));
    if (t.trim().length >= 2) {
      debounceRef.current = setTimeout(async () => {
        const controller = new AbortController();
        suggestionAbortRef.current = controller;
        const [rankedTerms, profileSuggestions, contentSuggestions] = await Promise.all([
          getRankedSearchSuggestions(t, 6, false, controller.signal).catch((error) => {
            if (!controller.signal.aborted) console.warn("[AfuSearch] Ranked suggestions unavailable:", error?.message || error);
            return [] as RankedSearchTerm[];
          }),
          getSearchProfileSuggestions(t, user?.id, 4, controller.signal).catch((error) => {
            if (!controller.signal.aborted) console.warn("[AfuSearch] Profile suggestions unavailable:", error?.message || error);
            return [] as SearchProfileSuggestion[];
          }),
          isAfuSearch
            ? getPlatformSearchSuggestions(t, 8, controller.signal).catch((error) => {
                if (!controller.signal.aborted) console.warn("[AfuSearch] Content suggestions unavailable:", error?.message || error);
                return [] as PlatformSearchSuggestion[];
              })
            : Promise.resolve([] as PlatformSearchSuggestion[]),
        ]);
        if (suggestionAbortRef.current === controller) suggestionAbortRef.current = null;
        if (controller.signal.aborted || requestId !== suggestionRequestRef.current) return;
        setSearchSuggestions(mergeSuggestionItems(
          t,
          rankedTerms,
          profileSuggestions,
          contentSuggestions,
          localSuggestionsFor(t),
        ));
      }, 220);
    }
  }

  function onSubmit() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    cancelPendingAiPrefetch();
    cancelActiveSuggestionRequest();
    suggestionRequestRef.current += 1;
    setSearchSuggestions([]);
    clearLensResults();
    closeSearchOverlay();
    // Always runs for a non-empty query: the only silent no-op left in the
    // submit path is the intentional empty/whitespace reset inside
    // performSearch, which never crashes and never searches.
    performSearch(query, tab, verifiedOnly, sortMode, dateRange, true, undefined, true);
    overlayInputRef.current?.blur();
    inputRef.current?.blur();
  }

  function trackSuggestionSelection(sourceType: string) {
    const submittedText = query.trim();
    if (!submittedText) return;
    void recordSearchSuggestionSelection(submittedText, sourceType).catch((error) => {
      console.warn("[AfuSearch] Could not record suggestion selection:", error?.message || error);
    });
  }

  function onSuggestionPress(suggestion: SearchSuggestionItem) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    cancelPendingAiPrefetch();
    cancelActiveSuggestionRequest();
    suggestionRequestRef.current += 1;
    setSearchSuggestions([]);
    clearLensResults();
    closeSearchOverlay();
    if (suggestion.kind === "profile") {
      trackSuggestionSelection("profile");
      const profile = suggestion.profile;
      setQuery(profile.display_name || `@${profile.handle}`);
      inputRef.current?.blur();
      navigateToKnownProfile({
        id: profile.profile_id,
        handle: profile.handle,
        display_name: profile.display_name,
        avatar_url: profile.avatar_url,
      });
      return;
    }
    if (suggestion.kind === "content") {
      const content = suggestion.content;
      trackSuggestionSelection(content.source_type);
      if (content.source_type === "feature" && content.target_path?.startsWith("/")) {
        inputRef.current?.blur();
        router.push(content.target_path as any);
        return;
      }
      const targetTab: SearchTab = content.source_type === "music" ? "music"
        : content.source_type === "post" ? "posts"
        : content.source_type === "video" ? "videos"
        : content.source_type === "gift" ? "gifts"
        : content.source_type === "event" ? "events"
        : content.source_type === "job" ? "jobs"
        : ["product", "freelance", "paid_community"].includes(content.source_type) ? "market"
        : ["channel", "group"].includes(content.source_type) ? "channels"
        : "all";
      setQuery(content.title);
      selectSearchTab(targetTab);
      performSearch(content.title, targetTab, verifiedOnly, sortMode, dateRange, true, undefined, false);
      inputRef.current?.blur();
      return;
    }
    trackSuggestionSelection("search_term");
    setQuery(suggestion.term);
    performSearch(suggestion.term, tab, verifiedOnly, sortMode, dateRange, true, undefined, false);
    inputRef.current?.blur();
  }

  function renderSuggestionRow(suggestion: SearchSuggestionItem, index: number) {
    const profile = suggestion.kind === "profile" ? suggestion.profile : null;
    const content = suggestion.kind === "content" ? suggestion.content : null;
    const term = suggestion.kind === "term" ? suggestion.term : "";
    const label = suggestion.kind === "profile"
      ? suggestion.profile.display_name || `@${suggestion.profile.handle}`
      : suggestion.kind === "content"
        ? suggestion.content.title
        : suggestion.term;
    const isTrending = suggestion.kind === "term" && suggestion.growth > 0.35;
    const contentIcon: Record<string, string> = {
      music: "musical-notes",
      organization_page: "business-outline",
      post: "document-text-outline",
      video: "play-circle-outline",
      gift: "gift-outline",
      feature: "apps-outline",
      channel: "megaphone-outline",
      group: "people-outline",
      event: "calendar-outline",
      job: "briefcase-outline",
      product: "storefront-outline",
      freelance: "briefcase-outline",
      paid_community: "people-outline",
    };
    const icon = profile
      ? "person-outline"
      : content
        ? contentIcon[content.source_type] || "search-outline"
        : term.startsWith("#")
          ? "pricetag-outline"
          : isTrending
            ? "trending-up"
            : "search-outline";

    return (
      <TouchableOpacity
        key={`${suggestion.kind}-${suggestion.kind === "profile" ? suggestion.profile.profile_id : suggestion.kind === "content" ? `${suggestion.content.source_type}:${suggestion.content.source_id}` : normalizeSearchTerm(suggestion.term)}-${index}`}
        testID={`search-suggestion-${index}`}
        onPress={() => onSuggestionPress(suggestion)}
        style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}
        activeOpacity={0.72}
        accessibilityRole="button"
        accessibilityLabel={profile || content?.source_type === "feature" ? `Open ${label}` : `Search for ${label}`}
      >
        {profile ? (
          <Avatar uri={profile.avatar_url} name={label} size={32} userId={profile.profile_id} />
        ) : (
          <Ionicons name={icon as any} size={18} color={isTrending ? BRAND : colors.textMuted} />
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: colors.text, fontSize: 15, fontFamily: "Inter_500Medium" }} numberOfLines={1}>
            {label}
          </Text>
          {profile ? (
            <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
              @{profile.handle}
            </Text>
          ) : content ? (
            <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
              {content.subtitle}
            </Text>
          ) : null}
        </View>
        {profile?.is_verified && (
          <Ionicons name="checkmark-circle" size={15} color={profile.is_organization_verified ? GOLD : BRAND} />
        )}
        <Ionicons name="arrow-forward-outline" size={16} color={colors.textMuted} />
      </TouchableOpacity>
    );
  }

  function renderAfuSearchOverlayList() {
    const hasPopularContent = trendingPosts.length > 0 || trendingVideos.length > 0 || trendingMusic.length > 0;
    return (
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: scrollPB }}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
      >
        {history.length > 0 && (
          <View style={{ paddingBottom: 10 }}>
            <View style={{ minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: colors.textMuted, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>Recent searches</Text>
              <TouchableOpacity
                onPress={() => { void clearHistory().then(() => setHistory([])); }}
                accessibilityRole="button"
                accessibilityLabel="Clear search history"
                hitSlop={8}
              >
                <Text style={{ color: BRAND, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>Clear history</Text>
              </TouchableOpacity>
            </View>
            {history.map((term) => (
              <View key={`overlay-history-${term}`} style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12 }}>
                <TouchableOpacity
                  onPress={() => onHistoryPress(term)}
                  style={{ flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12 }}
                  activeOpacity={0.72}
                  accessibilityRole="button"
                  accessibilityLabel={`Search again for ${term}`}
                >
                  <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
                    <Ionicons name="time-outline" size={17} color={colors.textMuted} />
                  </View>
                  <Text style={{ flex: 1, color: colors.text, fontSize: 15 }} numberOfLines={1}>{term}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => { void removeFromHistory(term).then(setHistory); }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${term} from search history`}
                >
                  <Ionicons name="close" size={17} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {(trendingSearches.length > 0 || hasPopularContent) && (
          <Text style={{ color: colors.textMuted, fontSize: 12, fontFamily: "Inter_600SemiBold", paddingTop: history.length ? 8 : 6, paddingBottom: 4 }}>
            {history.length ? "Trending searches" : "Popular searches"}
          </Text>
        )}
        {trendingSearches.slice(0, 8).map((item) => (
          <TouchableOpacity
            key={`overlay-trend-${item.term}`}
            onPress={() => onSuggestionPress({
              kind: "term",
              term: item.term,
              score: item.score,
              growth: item.growth,
              engagementRate: item.engagementRate,
              exactMatch: item.exactMatch,
            })}
            style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12 }}
            activeOpacity={0.72}
            accessibilityRole="button"
            accessibilityLabel={`Search for ${item.term}`}
          >
            <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
              <Ionicons name={item.growth > 0.35 ? "trending-up" : "search-outline"} size={17} color={item.growth > 0.35 ? BRAND : colors.textMuted} />
            </View>
            <Text style={{ flex: 1, color: colors.text, fontSize: 15 }} numberOfLines={1}>{item.term}</Text>
            <Ionicons name="arrow-forward-outline" size={15} color={colors.textMuted} />
          </TouchableOpacity>
        ))}

        {trendingPosts.length > 0 && (
          <View style={{ gap: 8, paddingTop: 10 }}>
            {trendingPosts.slice(0, 4).map((post, index) => <PostCard key={`overlay-post-${post.id}`} p={post} i={index} />)}
          </View>
        )}
        {trendingVideos.slice(0, 3).map((video) => (
          <View key={`overlay-video-${video.id}`} style={{ paddingTop: 8 }}>
            <DiscoveryVideoRow video={video} />
          </View>
        ))}
        {trendingMusic.slice(0, 4).map((track) => (
          <View key={`overlay-music-${track.id}`} style={{ paddingTop: 8 }}>
            <DiscoveryMusicRow track={track} queue={trendingMusic} />
          </View>
        ))}

        {history.length === 0 && trendingSearches.length === 0 && !hasPopularContent && (
          <View style={{ alignItems: "center", paddingTop: 44, paddingHorizontal: 20 }}>
            <Ionicons name="search-outline" size={28} color={colors.textMuted} />
            <Text style={{ color: colors.textSecondary, fontSize: 14, marginTop: 10, textAlign: "center" }}>Popular searches will appear here.</Text>
          </View>
        )}
      </ScrollView>
    );
  }

  function renderAfuSearchOverlay() {
    if (!isAfuSearch || !searchOverlayOpen) return null;
    return (
      <Modal
        visible
        animationType="fade"
        onRequestClose={() => closeSearchOverlay(true)}
        statusBarTranslucent={false}
      >
        <View style={{ flex: 1, backgroundColor: colors.backgroundSecondary }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingTop: insets.top + 6, paddingBottom: 10, backgroundColor: colors.surface }}>
            <TouchableOpacity
              onPress={() => closeSearchOverlay(true)}
              accessibilityRole="button"
              accessibilityLabel="Close search"
              hitSlop={8}
              style={{ width: 34, height: 42, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </TouchableOpacity>
            <View style={[ss.searchBar, {
              flex: 1,
              height: 48,
              marginBottom: 0,
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: 1,
              shadowOpacity: 0,
              elevation: 0,
            }]}>
              <TextInput
                ref={overlayInputRef}
                appearance="embedded"
                testID="afusearch-overlay-input"
                accessibilityLabel="Search people, posts, videos, and more"
                style={[ss.searchInput, { color: colors.text, fontFamily: "Inter_500Medium" }]}
                placeholder="Search people, posts, videos..."
                placeholderTextColor={colors.textMuted}
                value={query}
                onChangeText={onChangeText}
                onSubmitEditing={onSubmit}
                returnKeyType="search"
                numberOfLines={1}
                autoCorrect={false}
                autoCapitalize="none"
              />
            </View>
            <TouchableOpacity
              onPress={() => { closeSearchOverlay(); void openLens(); }}
              accessibilityRole="button"
              accessibilityLabel="Search with an image"
              hitSlop={8}
              style={{ width: 34, height: 42, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name="scan" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>
          <View style={[ss.tabBar, { backgroundColor: colors.surface, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingHorizontal: 12 }}>
              {(isVisualSearchActive ? TABS.filter((item) => item.id === "all" || item.id === "images") : TABS).map((filter) => {
                const active = tab === filter.id;
                return (
                  <TouchableOpacity
                    key={filter.id}
                    style={[
                      ss.tabBtn,
                      { borderWidth: 1, borderColor: active ? BRAND : colors.border },
                      active && { backgroundColor: BRAND, borderColor: BRAND },
                    ]}
                    onPress={() => onTabPress(filter.id)}
                    activeOpacity={0.78}
                    accessibilityRole="button"
                    accessibilityLabel={`Filter search results by ${filter.label}`}
                  >
                    <Ionicons name={filter.icon as any} size={13} color={active ? "#fff" : colors.textMuted} />
                    <Text style={{ color: active ? "#fff" : colors.textSecondary, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>{filter.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
          {loading ? (
            <View style={{ flex: 1, paddingTop: 8 }}>
              {[1, 2, 3, 4, 5, 6].map((index) => <RowSkeleton key={index} />)}
            </View>
          ) : hasSearched ? (
            <View style={{ flex: 1 }}>{renderResults()}</View>
          ) : query.trim().length > 0 ? (
            renderSuggestionPage()
          ) : (
            renderAfuSearchOverlayList()
          )}
        </View>
      </Modal>
    );
  }

  function clearSearch() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    cancelPendingAiPrefetch(true);
    cancelActiveSuggestionRequest();
    suggestionRequestRef.current += 1;
    setQuery(""); setResults(EMPTY); setHasSearched(false);
    setSearchSuggestions([]); setDidYouMean(null);
    setPopularFillActive(false);
    clearLensResults();
    if (isAfuSearch) openSearchOverlay();
    else inputRef.current?.focus();
  }

  function onHistoryPress(term: string) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    cancelPendingAiPrefetch();
    cancelActiveSuggestionRequest();
    suggestionRequestRef.current += 1;
    setSearchSuggestions([]);
    clearLensResults();
    closeSearchOverlay();
    setQuery(term);
    performSearch(term, tab, verifiedOnly, sortMode, dateRange, true, undefined, true);
    overlayInputRef.current?.blur();
    inputRef.current?.blur();
  }

  function onTagPress(tag: string) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    cancelPendingAiPrefetch();
    cancelActiveSuggestionRequest();
    suggestionRequestRef.current += 1;
    setSearchSuggestions([]);
    clearLensResults();
    closeSearchOverlay();
    const q = `#${tag}`;
    setQuery(q); selectSearchTab("posts");
    performSearch(q, "posts", verifiedOnly, sortMode, dateRange, true, undefined, true);
    overlayInputRef.current?.blur();
    inputRef.current?.blur();
  }

  function onTabPress(t: SearchTab) {
    Haptics.selectionAsync();
    selectSearchTab(t);
    if (isVisualSearchActive) return;
    if (hasSearched) performSearch(query, t, verifiedOnly, sortMode, dateRange);
    else if (t === "videos" || t === "jobs") performSearch("", t, verifiedOnly, "popular", "all");
  }


  function openLens() {
    if (lensLoading) return;
    Haptics.selectionAsync();
    setLensError(null);
    setImageSourceSheetOpen(true);
  }

  function chooseLensSource(source: "camera" | "gallery") {
    setImageSourceSheetOpen(false);
    void openLensWithSource(source);
  }

  async function openLensWithSource(source: "camera" | "gallery") {
    if (lensLoading) return;
    setLensError(null);
    lensRetryImageRef.current = null;
    try {
      const permission = source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setLensError(source === "camera"
          ? "Allow camera access to search with a photo."
          : "Allow photo access to search with an image.");
        return;
      }
      const options = { mediaTypes: ["images"] as any, allowsEditing: false, quality: 0.75 as const, base64: false };
      const pickerResult = source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (pickerResult.canceled || !pickerResult.assets?.[0]) return;
      const asset = pickerResult.assets[0];
      // Normalize camera/gallery inputs so both pixel matching and OCR receive
      // a predictable format, regardless of the source image encoding.
      const normalized = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ resize: { width: 512 } }],
        { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );
      if (!normalized.base64) throw new Error("That image could not be read. Please try another photo.");
      await analyzeLensImage(asset.uri, normalized.base64, "image/jpeg");
    } catch (error: any) {
      setLensError(error?.message || "Image search is unavailable right now. Please try again.");
    }
  }

  async function searchImageUri(uri: string) {
    if (lensLoading) return;
    setLensError(null);
    lensRetryImageRef.current = null;
    try {
      const response = await fetch(uri);
      if (!response.ok) throw new Error("This image could not be loaded for visual search.");
      const blob = await response.blob();
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === "string" ? reader.result : "";
          const comma = dataUrl.indexOf(",");
          if (comma < 0) reject(new Error("This image could not be read for visual search."));
          else resolve(dataUrl.slice(comma + 1));
        };
        reader.onerror = () => reject(new Error("This image could not be read for visual search."));
        reader.readAsDataURL(blob);
      });
      await analyzeLensImage(uri, base64, blob.type || "image/jpeg");
    } catch (error: any) {
      setLensError(error?.message || "Could not search this image. Try another image.");
    }
  }

  async function analyzeLensImage(uri: string, imageBase64: string, mimeType: string) {
    if (lensLoading) return;
    lensRetryImageRef.current = { uri, imageBase64, mimeType };
    searchIdRef.current += 1;
    setLoading(false);
    setLensImageUri(uri);
    setLensResult(null);
    setLensLoading(true);
    setLensError(null);
    selectSearchTab("all");
    setResults(EMPTY);
    setDidYouMean(null);
    setPopularFillActive(false);
    setHasSearched(true);
    const requestController = new AbortController();
    let requestTimeout: ReturnType<typeof setTimeout> | undefined;
    const timeoutError = new Error("Visual and text search did not finish within 30 seconds. Please try again.");
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) {
        throw new Error("Please sign in again to search images.");
      }

      // Start the 3-second budget only when the actual request is about to begin.
      // Session restoration must not consume the network search timeout.
      requestTimeout = setTimeout(() => {
        requestController.abort();
      }, 30_000);
      const response = await fetch(`${getEdgeFnBase()}/visual-image-search`, {
        method: "POST",
        headers: edgeHeadersWithAuth(session.access_token),
        signal: requestController.signal,
        body: JSON.stringify({ imageBase64, mimeType, imageUrl: uri, queryText: query.trim() }),
      });
      const payload = await response.json().catch(() => null);
      if (requestController.signal.aborted) throw timeoutError;
      if (!response.ok || !payload) throw new Error(payload?.error || "Visual image search failed.");
      const matches: VisualMatch[] = Array.isArray(payload.matches)
        ? payload.matches.filter((match: any) =>
            typeof match?.postId === "string" &&
            (typeof match?.imageUrl === "string" || match?.imageUrl === null) &&
            typeof match?.distance === "number"
          )
        : [];
      setLensResult({
        title: matches.length
          ? "Visual search matches"
          : "No results found",
        description: String(payload.message || "AfuSearch combines traditional image matching with OCR text search."),
        matches,
        indexedThisRequest: Number(payload.indexedThisRequest) || 0,
        algorithm: String(payload.algorithm || "dhash"),
        indexing: Boolean(payload.indexing),
      });
      if (matches.length || !payload.indexing) lensRetryImageRef.current = null;
    } catch (error: any) {
      lensRetryImageRef.current = null;
      setLensError(requestController.signal.aborted
        ? timeoutError.message
        : error?.message || "Visual image search failed. Please try again.");
    } finally {
      if (requestTimeout) clearTimeout(requestTimeout);
      setLensLoading(false);
    }
  }

  // ─── Section header ──────────────────────────────────────────────────────────

  function SectionHeader({ icon, label, color, onSeeAll }: {
    icon: string; label: string; color: string; onSeeAll?: () => void;
  }) {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 22, paddingBottom: 8, gap: 8 }}>
        <View style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: color + "1A", alignItems: "center", justifyContent: "center" }}>
          <Ionicons name={icon as any} size={14} color={color} />
        </View>
        <Text style={{ flex: 1, fontSize: 14, fontFamily: "Inter_700Bold", color: colors.text, letterSpacing: 0.1 }}>{label}</Text>
        {onSeeAll && (
          <TouchableOpacity onPress={onSeeAll} style={{ flexDirection: "row", alignItems: "center", gap: 2, marginLeft: 2 }}>
            <Text style={{ color, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>See all</Text>
            <Ionicons name="chevron-forward" size={12} color={color} />
          </TouchableOpacity>
        )}
      </View>
    );
  }

  // ─── PersonCard ──────────────────────────────────────────────────────────────

  function PersonCard({ p, i }: { p: PersonResult | OrgPageResult; i: number }) {
    if (p.kind === "org") {
      const o = p as OrgPageResult;
      return (
        <View >
          <TouchableOpacity style={[ss.listRow, { backgroundColor: colors.surface }]} onPress={() => { trackSearchClick(); router.push(`/company/${o.slug}` as any); }} activeOpacity={0.75}>
            <View style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: GOLD + "1A", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
              {o.logo_url ? <ExpoImage source={{ uri: o.logo_url }} style={{ width: 48, height: 48, borderRadius: 12 }} contentFit="cover" cachePolicy="memory-disk" /> : <Ionicons name="business" size={22} color={GOLD} />}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={[ss.rowTitle, { color: colors.text }]} numberOfLines={1}>{o.name}</Text>
                <View style={{ backgroundColor: GOLD + "22", paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                  <Text style={{ color: GOLD, fontSize: 9, fontFamily: "Inter_700Bold" }}>ORG</Text>
                </View>
              </View>
              {o.description ? <Text style={[ss.rowSub, { color: colors.textMuted }]} numberOfLines={1}>{o.description}</Text> : null}
            </View>
            <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      );
    }
    const per = p as PersonResult;
    return (
      <View >
        <TouchableOpacity style={[ss.listRow, { backgroundColor: colors.surface }]} onPress={() => { trackSearchClick(); navigateToKnownProfile(per); }} activeOpacity={0.75}>
          <View style={{ position: "relative" }}>
            <Avatar uri={per.avatar_url} name={per.display_name} size={48} square={per.is_organization_verified} userId={per.id} />
            {per.is_verified && (
              <View style={[ss.verifyBadge, { backgroundColor: colors.background }]}>
                <Ionicons name="checkmark-circle" size={14} color={per.is_organization_verified ? GOLD : BRAND} />
              </View>
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <UserName userId={per.id} name={per.display_name} style={[ss.rowTitle, { color: colors.text }]} numberOfLines={1} />
            <Text style={[ss.rowSub, { color: colors.textMuted }]} numberOfLines={1}>@{per.handle}{per.country ? ` · ${per.country}` : ""}</Text>
            {per.show_bio_publicly !== false && per.bio ? <Text style={{ fontSize: 12, color: colors.textSecondary, fontFamily: "Inter_400Regular" }} numberOfLines={1}>{per.bio}</Text> : null}
          </View>
          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
    );
  }

  // ─── PostCard ────────────────────────────────────────────────────────────────

  function PostCard({ p, i }: { p: PostResult; i: number }) {
    const showSideImage = isAfuSearch && Boolean(p.image_url);
    return (
      <View >
        <TouchableOpacity
          style={[ss.contentCard, { backgroundColor: colors.cardSurface }]}
          activeOpacity={0.82}
          onPress={() => {
            trackSearchClick();
              if (p.post_type === "video") {
                router.push({ pathname: "/video/[id]", params: { id: p.id } } as any);
              } else {
                router.push((p.post_type === "article" ? `/article/${postKey(p)}` : `/post/${postKey(p)}`) as any);
              }
          }}
        >
          {showSideImage ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 7 }}>
                  {p.author_avatar
                    ? <ExpoImage source={{ uri: p.author_avatar }} style={{ width: 24, height: 24, borderRadius: 12 }} contentFit="cover" cachePolicy="memory-disk" />
                    : <AvatarPlaceholder name={p.author_name} size={24} color={BRAND} />}
                  <UserName userId={p.author_id} name={p.author_name || p.author_handle} style={{ color: colors.textSecondary, fontSize: 11, fontFamily: "Inter_500Medium", flex: 1 }} numberOfLines={1} />
                  <Text style={{ color: colors.textMuted, fontSize: 10 }}>{timeAgo(p.created_at)}</Text>
                </View>
                {p.article_title && <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.text, marginBottom: 4 }} numberOfLines={2}>{p.article_title}</Text>}
                <RichText style={{ fontSize: 13, color: colors.textSecondary, lineHeight: 18 }} numberOfLines={3} plainMentions mentionDisplay="name">{p.content}</RichText>
              </View>
              <ExpoImage source={{ uri: p.image_url! }} style={{ width: 88, height: 88, borderRadius: 10, backgroundColor: colors.inputBg }} contentFit="cover" cachePolicy="memory-disk" />
            </View>
          ) : (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
                {p.author_avatar
                  ? <ExpoImage source={{ uri: p.author_avatar }} style={{ width: 28, height: 28, borderRadius: 14 }} contentFit="cover" cachePolicy="memory-disk" />
                  : <AvatarPlaceholder name={p.author_name} size={28} color={BRAND} />}
                <UserName userId={p.author_id} name={p.author_name || p.author_handle} style={{ color: colors.textSecondary, fontSize: 12, fontFamily: "Inter_500Medium", flex: 1 }} numberOfLines={1} />
                <Text style={{ color: colors.textMuted, fontSize: 11 }}>{timeAgo(p.created_at)}</Text>
              </View>
              {p.article_title && <Text style={{ fontSize: 15, fontFamily: "Inter_700Bold", color: colors.text, marginBottom: 5 }} numberOfLines={2}>{p.article_title}</Text>}
              <RichText style={{ fontSize: 13, color: colors.textSecondary, lineHeight: 19 }} numberOfLines={3} plainMentions mentionDisplay="name">{p.content}</RichText>
              {p.image_url && <ExpoImage source={{ uri: p.image_url }} style={ss.postImage} contentFit="cover" cachePolicy="memory-disk" />}
            </>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Ionicons name="eye" size={12} color={colors.textMuted} />
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>{fmtNum(p.view_count)}</Text>
            </View>
            {p.post_type === "article" && (
              <View style={{ backgroundColor: PURPLE + "1A", paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                <Text style={{ color: PURPLE, fontSize: 10, fontFamily: "Inter_600SemiBold" }}>ARTICLE</Text>
              </View>
            )}
          </View>
        </TouchableOpacity>
      </View>
    );
  }

  async function openDiscoveryTrack(track: AfuMusicTrack, queue: AfuMusicTrack[]) {
    if (track.price > 0 && !track.isOwned) {
      safeRouter.push("/app/afumusic" as any);
      return;
    }
    try {
      const uri = await getMusicPlaybackUri(track);
      if (uri) {
        const playableQueue = queue.filter((item) => item.isOwned || item.price === 0);
        playMusic(track, uri, playableQueue, getMusicPlaybackUri);
      } else {
        safeRouter.push("/app/afumusic" as any);
      }
    } catch {
      safeRouter.push("/app/afumusic" as any);
    }
  }

  function DiscoveryVideoRow({ video }: { video: VideoResult }) {
    return (
      <TouchableOpacity
        onPress={() => router.push(`/video/${postKey(video)}` as any)}
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel={`Open video by ${video.author_name || video.author_handle}`}
        style={{
          minHeight: 104,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          padding: 12,
          borderRadius: 14,
          backgroundColor: colors.surface,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <Text style={{ color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 14, lineHeight: 19 }} numberOfLines={3}>
            {video.content || "Video"}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {video.author_avatar
              ? <ExpoImage source={{ uri: video.author_avatar }} style={{ width: 18, height: 18, borderRadius: 9 }} contentFit="cover" cachePolicy="memory-disk" />
              : <AvatarPlaceholder name={video.author_name || video.author_handle} size={18} color={RED} />}
            <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center" }}>
              <UserName userId={video.author_id} name={video.author_name || video.author_handle} style={{ flexShrink: 1, color: colors.textMuted, fontSize: 11 }} numberOfLines={1} />
              <Text style={{ color: colors.textMuted, fontSize: 11 }}> · {fmtNum(video.view_count)} views</Text>
            </View>
          </View>
        </View>
        <View style={{ width: 92, height: 78, borderRadius: 10, overflow: "hidden", backgroundColor: colors.inputBg }}>
          <VideoThumbnailImage videoUrl={video.video_url} imageUrl={video.image_url} style={{ width: "100%", height: "100%" }} />
          <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" } as any}>
            <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "#00000088" }}>
              <Ionicons name="play" size={13} color="#fff" style={{ marginLeft: 2 }} />
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  function DiscoveryMusicRow({ track, queue }: { track: AfuMusicTrack; queue: AfuMusicTrack[] }) {
    const action = track.price > 0 && !track.isOwned ? "Unlock" : "Play";
    return (
      <TouchableOpacity
        onPress={() => void openDiscoveryTrack(track, queue)}
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel={`${action} ${track.title} by ${track.artist}`}
        style={{
          minHeight: 82,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          padding: 12,
          borderRadius: 14,
          backgroundColor: colors.surface,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={{ color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 14 }} numberOfLines={1}>{track.title}</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 12 }} numberOfLines={1}>{track.artist} · {track.genre}</Text>
          <Text style={{ color: BRAND, fontFamily: "Inter_600SemiBold", fontSize: 11 }}>{action}</Text>
        </View>
        <View style={{ width: 58, height: 58, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: track.coverColor || "#19172F", overflow: "hidden" }}>
          {track.coverUrl ? (
            <ExpoImage source={{ uri: track.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <Ionicons name="musical-notes" size={22} color={track.accentColor || BRAND} />
          )}
        </View>
      </TouchableOpacity>
    );
  }

  // ─── Video grid (TikTok 2-col) ───────────────────────────────────────────────

  const VID_W = (SW - 32 - 8) / 2;
  const VID_H = VID_W * 1.5;

  function VideoGrid({ videos }: { videos: VideoResult[] }) {
    const rows: VideoResult[][] = [];
    for (let i = 0; i < videos.length; i += 2) rows.push(videos.slice(i, i + 2));
    return (
      <View style={{ paddingHorizontal: 12, gap: 8 }}>
        {rows.map((row, ri) => (
          <View key={ri} style={{ flexDirection: "row", gap: 8 }}>
            {row.map((v) => <VideoTile key={v.id} v={v} />)}
          </View>
        ))}
      </View>
    );
  }

  function VideoTile({ v }: { v: VideoResult }) {
    return (
      <TouchableOpacity
        style={{ width: VID_W, height: VID_H, borderRadius: 12, overflow: "hidden", backgroundColor: isDark ? "#1a1a2e" : "#f0f0f0" }}
        onPress={() => { trackSearchClick(); router.push(`/video/${postKey(v)}` as any); }}
        activeOpacity={0.88}
      >
        {/* Gradient background always present as base layer */}
        <LinearGradient colors={["#1a1a2e", RED + "88"]} style={{ position: "absolute", width: "100%", height: "100%", alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="play-circle" size={36} color="#ffffff44" />
        </LinearGradient>
        {/* Thumbnail: stored image_url or auto-generated from video */}
        <VideoThumbnailImage
          videoUrl={v.video_url}
          imageUrl={v.image_url}
          style={{ position: "absolute", width: "100%", height: "100%" }}
        />
        {/* Duration badge */}
        {v.duration_seconds != null && (
          <View style={{ position: "absolute", bottom: 44, right: 7, backgroundColor: "#000000bb", borderRadius: 4, paddingHorizontal: 5, paddingVertical: 2 }}>
            <Text style={{ color: "#fff", fontSize: 9, fontFamily: "Inter_700Bold" }}>
              {Math.floor(v.duration_seconds / 60)}:{String(Math.floor(v.duration_seconds % 60)).padStart(2, "0")}
            </Text>
          </View>
        )}
        <LinearGradient colors={["transparent", "#00000099"]} style={{ position: "absolute", bottom: 0, left: 0, right: 0, padding: 8, paddingBottom: 10 }}>
          <Text style={{ color: "#fff", fontSize: 11, fontFamily: "Inter_500Medium", lineHeight: 15 }} numberOfLines={2}>{v.content || "Video"}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 }}>
            <Ionicons name="eye" size={10} color="#ffffffaa" />
            <Text style={{ color: "#ffffffaa", fontSize: 10 }}>{fmtNum(v.view_count)}</Text>
            {v.author_name ? (
              <>
                <Text style={{ color: "#ffffff55", fontSize: 10 }}>·</Text>
                <UserName userId={v.author_id} name={v.author_name || v.author_handle} style={{ color: "#ffffffaa", fontSize: 10 }} numberOfLines={1} />
              </>
            ) : null}
          </View>
        </LinearGradient>
        <View style={{ position: "absolute", top: 8, left: 8, backgroundColor: "#00000066", borderRadius: 5, paddingHorizontal: 5, paddingVertical: 2, flexDirection: "row", alignItems: "center", gap: 3 }}>
          <Ionicons name="play" size={8} color="#fff" />
          <Text style={{ color: "#fff", fontSize: 9, fontFamily: "Inter_700Bold" }}>VIDEO</Text>
        </View>
      </TouchableOpacity>
    );
  }

  // ─── GroupCard ────────────────────────────────────────────────────────────────

  function GroupCard({ gr, i }: { gr: GroupResult; i: number }) {
    return (
      <View >
        <TouchableOpacity style={[ss.listRow, { backgroundColor: colors.surface }]} onPress={() => { trackSearchClick(); router.push(`/group/${gr.id}` as any); }} activeOpacity={0.75}>
          <View style={{ width: 48, height: 48, borderRadius: 14, overflow: "hidden" }}>
            {gr.avatar_url
              ? <ExpoImage source={{ uri: gr.avatar_url }} style={{ width: 48, height: 48 }} contentFit="cover" cachePolicy="memory-disk" />
              : <LinearGradient colors={[BRAND, Colors.brandDark]} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Ionicons name="people" size={22} color="#fff" /></LinearGradient>}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[ss.rowTitle, { color: colors.text }]} numberOfLines={1}>{gr.name}</Text>
            {gr.handle ? <Text style={[ss.rowSub, { color: BRAND }]} numberOfLines={1}>@{gr.handle}</Text> : null}
            {gr.description ? <Text style={[ss.rowSub, { color: colors.textMuted }]} numberOfLines={1}>{gr.description}</Text> : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Ionicons name="people" size={11} color={BRAND} />
              <Text style={{ color: BRAND, fontSize: 11, fontFamily: "Inter_600SemiBold" }}>{fmtNum(gr.member_count)} members</Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
    );
  }

  // ─── ChannelCard ─────────────────────────────────────────────────────────────

  function ChannelCard({ ch, i }: { ch: ChannelResult; i: number }) {
    return (
      <View >
        <TouchableOpacity
          style={[ss.listRow, { backgroundColor: colors.surface }]}
          onPress={() => {
            trackSearchClick();
            router.push({
              pathname: "/chat/[id]",
              params: {
                id: ch.id,
                isChannel: "true",
                channelRole: ch.is_subscriber ? "member" : "",
                isMember: ch.is_subscriber ? "true" : "false",
                chatName: ch.name,
                chatAvatar: ch.avatar_url || "",
                channelHandle: ch.handle || "",
                channelDescription: ch.description || "",
              },
            } as any);
          }}
          activeOpacity={0.75}
        >
          <View style={{ width: 48, height: 48, borderRadius: 14, overflow: "hidden" }}>
            {ch.avatar_url
              ? <ExpoImage source={{ uri: ch.avatar_url }} style={{ width: 48, height: 48 }} contentFit="cover" cachePolicy="memory-disk" />
              : <LinearGradient colors={[PURPLE, "#A855F7"]} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Ionicons name="megaphone" size={22} color="#fff" /></LinearGradient>}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[ss.rowTitle, { color: colors.text }]} numberOfLines={1}>{ch.name}</Text>
            {ch.handle ? <Text style={[ss.rowSub, { color: PURPLE }]} numberOfLines={1}>@{ch.handle}</Text> : null}
            {ch.description
              ? <Text style={[ss.rowSub, { color: colors.textMuted }]} numberOfLines={1}>{ch.description}</Text>
              : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Ionicons name="people" size={11} color={PURPLE} />
              <Text style={{ color: PURPLE, fontSize: 11, fontFamily: "Inter_600SemiBold" }}>{fmtNum(ch.subscriber_count)} subscribers</Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
    );
  }

  // ─── EventCard ───────────────────────────────────────────────────────────────

  function EventCard({ ev, i }: { ev: EventResult; i: number }) {
    const d = new Date(ev.event_date);
    const sold = ev.capacity > 0 ? Math.round((ev.tickets_sold / ev.capacity) * 100) : 0;
    return (
      <View >
        <TouchableOpacity style={[ss.listRow, { backgroundColor: colors.surface }]} onPress={() => { trackSearchClick(); router.push("/app/afuevents" as any); }} activeOpacity={0.75}>
          <View style={{ width: 48, height: 52, borderRadius: 12, backgroundColor: WARN + "1A", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: WARN, fontSize: 9, fontFamily: "Inter_700Bold" }}>{d.toLocaleDateString("en-US", { month: "short" }).toUpperCase()}</Text>
            <Text style={{ color: WARN, fontSize: 20, fontFamily: "Inter_700Bold", lineHeight: 24 }}>{d.getDate()}</Text>
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[ss.rowTitle, { color: colors.text }]} numberOfLines={1}>{ev.emoji} {ev.title}</Text>
            <Text style={[ss.rowSub, { color: colors.textMuted }]}>by @{ev.creator_handle}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ backgroundColor: ev.price === 0 ? SUCCESS + "1A" : WARN + "1A", borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                <Text style={{ color: ev.price === 0 ? SUCCESS : WARN, fontSize: 11, fontFamily: "Inter_600SemiBold" }}>{ev.price === 0 ? "Free" : `${ev.price} AC`}</Text>
              </View>
              {sold > 0 && <Text style={{ color: colors.textMuted, fontSize: 11 }}>{sold}% sold</Text>}
            </View>
          </View>
          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
    );
  }

  // ─── GiftGrid ────────────────────────────────────────────────────────────────

  const GIFT_W = Math.floor((SW - 32 - 10 * 3) / 4);

  function GiftGrid({ gifts }: { gifts: GiftResult[] }) {
    return (
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 16 }}>
        {gifts.map((g, i) => {
          const rc = RARITY_COLORS[g.rarity] || "#9E9E9E";
          return (
            <View key={g.id} >
              <TouchableOpacity onPress={() => { trackSearchClick(); router.push("/app/afugifts?section=marketplace" as any); }} activeOpacity={0.8} style={{ width: GIFT_W, backgroundColor: colors.surface, borderRadius: 14, padding: 10, alignItems: "center", gap: 4, borderWidth: isAfuSearch ? 0 : 1, borderColor: rc + "30" }}>
                <Text style={{ fontSize: 26 }}>{g.emoji}</Text>
                <Text style={{ fontSize: 10, fontFamily: "Inter_600SemiBold", color: colors.text, textAlign: "center" }} numberOfLines={2}>{g.name}</Text>
                <View style={{ backgroundColor: rc + "1A", borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 }}>
                  <Text style={{ color: rc, fontSize: 9, fontFamily: "Inter_700Bold", textTransform: "capitalize" }}>{g.rarity}</Text>
                </View>
                <Text style={{ color: GOLD, fontSize: 11, fontFamily: "Inter_700Bold" }}>{formatCompactAmount(g.base_xp_cost)}</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
    );
  }

  // ─── MarketCard ──────────────────────────────────────────────────────────────

  function MarketCard({ s, i }: { s: MarketResult; i: number }) {
    const c = s.kind === "product" ? BRAND : s.kind === "freelance" ? PURPLE : SUCCESS;
    return (
      <View >
        <TouchableOpacity style={[ss.listRow, { backgroundColor: colors.surface }]} onPress={() => { trackSearchClick(); router.push(s.route as any); }} activeOpacity={0.75}>
          <View style={{ width: 48, height: 48, borderRadius: 12, overflow: "hidden", backgroundColor: c + "1A", alignItems: "center", justifyContent: "center" }}>
            {s.image_url
              ? <ExpoImage source={{ uri: s.image_url }} style={{ width: 48, height: 48 }} contentFit="cover" cachePolicy="memory-disk" />
              : <Text style={{ fontSize: 22 }}>{s.emoji || "🛍️"}</Text>}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[ss.rowTitle, { color: colors.text }]} numberOfLines={1}>{s.title}</Text>
            {s.desc ? <Text style={[ss.rowSub, { color: colors.textMuted }]} numberOfLines={1}>{s.desc}</Text> : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ backgroundColor: c + "1A", borderRadius: 6, paddingHorizontal: 7, paddingVertical: 1 }}>
                <Text style={{ color: c, fontSize: 10, fontFamily: "Inter_700Bold" }}>{s.badge}</Text>
              </View>
              {s.price > 0 && <Text style={{ color: GOLD, fontSize: 12, fontFamily: "Inter_700Bold" }}>⬡ {s.price} AC</Text>}
            </View>
          </View>
          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
    );
  }

  // ─── JobCard ─────────────────────────────────────────────────────────────────

  function JobCard({ j, i }: { j: JobResult; i: number }) {
    const openLink = useOpenLink();
    const tc = j.job_type?.toLowerCase().includes("remote") ? SUCCESS
      : j.job_type?.toLowerCase().includes("full") ? Colors.brand
      : j.job_type?.toLowerCase().includes("part") ? WARN : BRAND;
    return (
      <View >
        <TouchableOpacity
          style={[ss.contentCard, { backgroundColor: colors.cardSurface }]}
          onPress={() => {
            trackSearchClick();
            Haptics.selectionAsync();
            if (j.apply_url) openLink(j.apply_url);
            else if (j.company_slug) router.push(`/company/${j.company_slug}` as any);
          }}
          activeOpacity={0.75}
        >
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
            {j.company_logo
              ? <ExpoImage source={{ uri: j.company_logo }} style={{ width: 44, height: 44, borderRadius: 12 }} contentFit="cover" cachePolicy="memory-disk" />
              : <LinearGradient colors={[SUCCESS, "#30D158"]} style={{ width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" }}><Ionicons name="business" size={20} color="#fff" /></LinearGradient>}
            <View style={{ flex: 1 }}>
              <Text style={[ss.rowTitle, { color: colors.text, marginBottom: 2 }]} numberOfLines={2}>{j.title}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 12, fontFamily: "Inter_500Medium", marginBottom: 7 }}>{j.company_name}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
                {j.job_type && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: tc + "1A", paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7 }}>
                    <Ionicons name="briefcase" size={10} color={tc} />
                    <Text style={{ color: tc, fontSize: 10, fontFamily: "Inter_600SemiBold" }}>{j.job_type}</Text>
                  </View>
                )}
                {j.location && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: colors.backgroundSecondary, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7 }}>
                    <Ionicons name="location" size={10} color={colors.textMuted} />
                    <Text style={{ color: colors.textMuted, fontSize: 10 }}>{j.location}</Text>
                  </View>
                )}
                <View style={{ flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: colors.backgroundSecondary, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7 }}>
                  <Ionicons name="time" size={10} color={colors.textMuted} />
                  <Text style={{ color: colors.textMuted, fontSize: 10 }}>{timeAgo(j.created_at)}</Text>
                </View>
              </View>
            </View>
            <View style={{ backgroundColor: SUCCESS, width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="open" size={14} color="#fff" />
            </View>
          </View>
          {j.description ? <Text style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 18, marginTop: 8 }} numberOfLines={2}>{j.description}</Text> : null}
        </TouchableOpacity>
      </View>
    );
  }

  function ImageSearchGrid({ items }: { items: ImageSearchTileData[] }) {
    const tileWidth = (SW - 32 - 10) / 2;
    const rows: ImageSearchTileData[][] = [];
    for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));

    return (
      <View style={{ paddingHorizontal: 16, gap: 14 }}>
        {rows.map((row, rowIndex) => (
          <View key={`image-row-${rowIndex}`} style={{ flexDirection: "row", gap: 10 }}>
            {row.map((item) => (
              <TouchableOpacity
                key={item.key}
                style={{ width: tileWidth }}
                onPress={item.onPress}
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityLabel={item.accessibilityLabel}
              >
                <View style={{ width: tileWidth, height: tileWidth * 1.04, overflow: "hidden", borderRadius: 13, backgroundColor: colors.inputBg }}>
                  <ExpoImage
                    source={{ uri: item.imageUrl }}
                    style={{ width: "100%", height: "100%" }}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                  {!!item.label && (
                    <View style={{ position: "absolute", left: 7, bottom: 7, maxWidth: "88%", borderRadius: 6, backgroundColor: "rgba(0,0,0,0.68)", paddingHorizontal: 7, paddingVertical: 4 }}>
                      <Text numberOfLines={1} style={{ color: "#fff", fontSize: 9, fontFamily: "Inter_600SemiBold" }}>{item.label}</Text>
                    </View>
                  )}
                </View>
                <Text numberOfLines={2} style={{ color: colors.text, fontSize: 12, lineHeight: 16, marginTop: 6 }}>
                  {item.title || "AfuChat post"}
                </Text>
                <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 10, marginTop: 3 }}>
                  {item.metadata}
                </Text>
              </TouchableOpacity>
            ))}
            {row.length === 1 && <View style={{ width: tileWidth }} />}
          </View>
        ))}
      </View>
    );
  }

  function PostImageGrid({ posts }: { posts: PostResult[] }) {
    const items: ImageSearchTileData[] = posts
      .filter((post) => Boolean(post.image_url))
      .map((post) => ({
        key: `post-image:${post.id}`,
        imageUrl: post.image_url!,
        title: post.article_title || post.content || "AfuChat post",
        metadata: `${post.author_handle ? `@${post.author_handle} · ` : ""}${timeAgo(post.created_at)}`,
        accessibilityLabel: `Open AfuChat image post by ${post.author_name || post.author_handle}`,
        onPress: () => {
          trackSearchClick();
          if (post.post_type === "video") {
            router.push({ pathname: "/video/[id]", params: { id: post.id } } as any);
          } else {
            router.push((post.post_type === "article" ? `/article/${postKey(post)}` : `/post/${postKey(post)}`) as any);
          }
        },
      }));

    return <ImageSearchGrid items={items} />;
  }

  // ─── Lens result card ─────────────────────────────────────────────────────────

  function LensCard() {
    const matches = lensResult?.matches ?? [];
    const imageMatches = matches.filter((match) => Boolean(match.imageUrl));
    const contentMatches = Array.from(
      new Map(matches.map((match) => [match.postId, match] as const)).values(),
    );

    const matchLabel = (match: VisualMatch) => match.matchType === "text"
      ? "TEXT IN IMAGE"
      : match.matchType === "content-text"
        ? "POST TEXT"
        : match.matchType === "visual+text"
          ? "VISUAL + TEXT"
          : match.matchType === "caption"
            ? "RELATED POST"
            : match.distance <= 3 ? "CLOSE IMAGE MATCH" : "IMAGE MATCH";

    const openMatch = (match: VisualMatch) => {
      trackSearchClick();
      if (!match.sourceType || match.sourceType === "post" || match.sourceType === "video") {
        router.push({ pathname: "/post/[id]", params: { id: postKey({ id: match.postId }) } } as any);
      } else {
        router.push({ pathname: "/app/afusearch", params: { q: match.content.slice(0, 100) } } as any);
      }
    };

    if (lensLoading) {
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 18 }}>
          <ActivityIndicator size="small" color={BRAND} />
          <Text style={{ color: colors.textSecondary, fontSize: 13, fontFamily: "Inter_500Medium", flex: 1 }}>
            Searching public AfuChat posts for matching images and content…
          </Text>
        </View>
      );
    }
    if (!lensResult) {
      if (!lensError || !lensImageUri) return null;
      return (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingVertical: 18 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontFamily: "Inter_700Bold" }}>Image search could not finish</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginTop: 4 }}>{lensError}</Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              clearLensResults();
              setHasSearched(false);
              setResults(EMPTY);
              selectSearchTab("all");
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close image search results"
          >
            <Ionicons name="close-circle" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      );
    }

    const imageItems: ImageSearchTileData[] = imageMatches.map((match) => ({
      key: `${match.sourceType ?? "post"}:${match.postId}:${match.imageUrl}`,
      imageUrl: match.imageUrl!,
      title: match.content || "AfuChat post",
      metadata: `${match.sourceType === "video" ? "AfuChat video" : "AfuChat post"} · ${timeAgo(match.createdAt)}`,
      label: matchLabel(match),
      accessibilityLabel: `Open matching AfuChat content: ${match.content || matchLabel(match)}`,
      onPress: () => openMatch(match),
    }));
    return (
      <View style={{ paddingTop: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 16, paddingBottom: 16 }}>
          {lensImageUri ? (
            <ExpoImage source={{ uri: lensImageUri }} style={{ width: 48, height: 48, borderRadius: 10, backgroundColor: colors.inputBg }} contentFit="cover" />
          ) : (
            <View style={{ width: 48, height: 48, borderRadius: 10, backgroundColor: BRAND + "12", alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="scan-outline" size={22} color={BRAND} />
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: BRAND, fontSize: 10, fontFamily: "Inter_700Bold", letterSpacing: 0.55, marginBottom: 3 }}>
              AFUSEARCH · PUBLIC POSTS
            </Text>
            <Text style={{ color: colors.text, fontSize: 15, fontFamily: "Inter_700Bold" }} numberOfLines={1}>
              {lensResult.title}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }} numberOfLines={2}>
              {lensResult.description}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              clearLensResults();
              setHasSearched(false);
              setResults(EMPTY);
              selectSearchTab("all");
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close image search results"
          >
            <Ionicons name="close-circle" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {tab === "images" ? (
          imageItems.length ? (
            <ImageSearchGrid items={imageItems} />
          ) : (
            <View style={{ paddingHorizontal: 16, paddingVertical: 18 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
                No matching images. Switch to All to see related AfuChat posts and text matches.
              </Text>
            </View>
          )
        ) : (
          <>
            {imageItems.length > 0 && (
              <>
                <SectionHeader icon="images" label="Matching images" color={BRAND} />
                <ImageSearchGrid items={imageItems} />
              </>
            )}
            {contentMatches.length > 0 && (
              <>
                <SectionHeader icon="document-text" label="Related AfuChat posts" color={BLUE} />
                <View style={{ paddingHorizontal: 16 }}>
                  {contentMatches.map((match) => (
                    <TouchableOpacity
                      key={`content-match:${match.postId}`}
                      onPress={() => openMatch(match)}
                      activeOpacity={0.76}
                      accessibilityRole="button"
                      accessibilityLabel={`Open matching AfuChat content: ${match.content || matchLabel(match)}`}
                      style={{ flexDirection: "row", alignItems: "flex-start", gap: 11, paddingVertical: 12, borderBottomWidth: isAfuSearch ? 0 : StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
                    >
                      {match.imageUrl ? (
                        <ExpoImage source={{ uri: match.imageUrl }} style={{ width: 54, height: 54, borderRadius: 9, backgroundColor: colors.inputBg }} contentFit="cover" cachePolicy="memory-disk" />
                      ) : (
                        <View style={{ width: 54, height: 54, borderRadius: 9, backgroundColor: BRAND + "12", alignItems: "center", justifyContent: "center" }}>
                          <Ionicons name={match.sourceType === "video" ? "play-circle-outline" : "document-text-outline"} size={22} color={BRAND} />
                        </View>
                      )}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 }}>
                          <Text style={{ color: colors.textMuted, fontSize: 10, fontFamily: "Inter_600SemiBold", flex: 1 }}>
                            {match.sourceType === "video" ? "AFUCHAT VIDEO" : "AFUCHAT POST"}
                          </Text>
                          <Text style={{ color: colors.textMuted, fontSize: 10 }}>{timeAgo(match.createdAt)}</Text>
                        </View>
                        <Text style={{ color: colors.text, fontSize: 13, lineHeight: 18 }} numberOfLines={3}>
                          {match.content || "Open matching AfuChat post"}
                        </Text>
                        <Text style={{ color: BRAND, fontSize: 10, fontFamily: "Inter_600SemiBold", marginTop: 5 }}>
                          {matchLabel(match)}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
            {!imageItems.length && !contentMatches.length && (
              <View style={{ paddingHorizontal: 16, paddingVertical: 18 }}>
                <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
                  No public AfuChat posts matched this image.
                </Text>
              </View>
            )}
          </>
        )}
      </View>
    );
  }
  // ─── No Results ──────────────────────────────────────────────────────────────

  function NoResults() {
    if (isAfuSearch) {
      return (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 18, paddingBottom: scrollPB }}
          showsVerticalScrollIndicator={false}
        >
          {(lensResult || lensLoading) && <View style={{ marginBottom: 16 }}><LensCard /></View>}
          {renderAiOverview()}
          {!!query.trim() && (
            <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20 }}>
              No results for <Text style={{ color: colors.text, fontFamily: "Inter_600SemiBold" }}>"{query.trim()}"</Text>
            </Text>
          )}
          {trendingSearches.length > 0 && (
            <View style={{ marginTop: 18 }}>
              <Text style={{ color: colors.textMuted, fontSize: 12, fontFamily: "Inter_600SemiBold", marginBottom: 4 }}>
                Trending searches
              </Text>
              {trendingSearches.slice(0, 5).map((item) => (
                <TouchableOpacity
                  key={item.term}
                  onPress={() => onSuggestionPress({
                    kind: "term",
                    term: item.term,
                    score: item.score,
                    growth: item.growth,
                    engagementRate: item.engagementRate,
                    exactMatch: item.exactMatch,
                  })}
                  style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 }}
                  activeOpacity={0.7}
                >
                  <Ionicons name={item.growth > 0.35 ? "trending-up" : "search-outline"} size={16} color={item.growth > 0.35 ? BRAND : colors.textMuted} />
                  <Text style={{ flex: 1, color: colors.text, fontSize: 14, fontFamily: "Inter_500Medium" }}>{item.term}</Text>
                  <Ionicons name="arrow-forward-outline" size={15} color={colors.textMuted} />
                </TouchableOpacity>
              ))}
            </View>
          )}
          {trendingSearches.length === 0 && trendingHashtags.length > 0 && (
            <View style={{ marginTop: 18 }}>
              <Text style={{ color: colors.textMuted, fontSize: 12, fontFamily: "Inter_600SemiBold", marginBottom: 4 }}>
                Topics in public posts
              </Text>
              {trendingHashtags.slice(0, 4).map(({ tag }) => (
                <TouchableOpacity
                  key={tag}
                  onPress={() => onTagPress(tag)}
                  style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="pricetag-outline" size={16} color={colors.textMuted} />
                  <Text style={{ flex: 1, color: colors.text, fontSize: 14, fontFamily: "Inter_500Medium" }}>#{tag}</Text>
                  <Ionicons name="arrow-forward-outline" size={15} color={colors.textMuted} />
                </TouchableOpacity>
              ))}
            </View>
          )}
        </ScrollView>
      );
    }

    const tags = trendingHashtags.length > 0
      ? trendingHashtags.slice(0, 8)
      : (personalizedTags.length > 0 ? personalizedTags : FALLBACK_TAGS).slice(0, 8).map((tag) => ({ tag, count: 0 }));
    return (
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: scrollPB + 16 }} showsVerticalScrollIndicator={false}>
        {/* Even a search that matched nothing keeps the assistant: its overview
            explains what the platform does have, or stays locked with the
            usage once the allowance is spent. */}
        {renderAiOverview()}
        <View style={{ alignItems: "center", paddingTop: 36, paddingHorizontal: 24 }}>
          {/* Icon cluster */}
          <View style={{ marginBottom: 20, alignItems: "center", justifyContent: "center" }}>
            <LinearGradient colors={[BRAND + "30", BRAND + "08"]} style={{ width: 110, height: 110, borderRadius: 55, alignItems: "center", justifyContent: "center" }}>
              <LinearGradient colors={[BRAND + "60", BRAND + "25"]} style={{ width: 75, height: 75, borderRadius: 38, alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="search" size={36} color={BRAND} />
              </LinearGradient>
            </LinearGradient>
          </View>
          <Text style={{ fontSize: 21, fontFamily: "Inter_700Bold", color: colors.text, textAlign: "center", marginBottom: 8 }}>
            No results found
          </Text>
          <Text style={{ fontSize: 14, color: colors.textSecondary, textAlign: "center", lineHeight: 21, marginBottom: 24 }}>
            Nothing matched{" "}
            <Text style={{ fontFamily: "Inter_600SemiBold", color: colors.text }}>"{query.trim()}"</Text>
            {"\n"}Try different keywords or explore below.
          </Text>

          <View style={{ width: "100%", marginBottom: 16 }}>
            <LensCard />
          </View>

          {/* Trending alternatives */}
          <View style={{ width: "100%", backgroundColor: colors.surface, borderRadius: 18, padding: 16, gap: 12, marginBottom: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
              <Ionicons name="flame" size={14} color={RED} />
              <Text style={{ fontSize: 13, fontFamily: "Inter_700Bold", color: colors.text }}>Trending on AfuChat</Text>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {tags.map(({ tag }) => (
                <TouchableOpacity key={tag} style={{ backgroundColor: BRAND + "12", borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, borderWidth: isAfuSearch ? 0 : 1, borderColor: BRAND + "25" }} onPress={() => onTagPress(tag)} activeOpacity={0.7}>
                  <Text style={{ color: BRAND, fontSize: 13, fontFamily: "Inter_500Medium" }}>#{tag}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

        </View>
      </ScrollView>
    );
  }

  // ─── Results view ────────────────────────────────────────────────────────────

  /**
   * The AI Overview sits above the results and replaces the older, flatter
   * assistant card — the app never shows two AI cards for one search.
   */
  function renderAiOverview() {
    // The allowance notice rides with the assistant: it warns as the daily AI
    // actions run low and offers the upgrade once they are spent, whether or
    // not this particular query produced an overview.
    const quotaNotice = aiQuotaBudget ? <AiQuotaNotice budget={aiQuotaBudget} /> : null;
    // The allowance is spent: show the overview locked and blurred, with the
    // usage that spent it, instead of showing no assistant at all.
    if (aiAllowanceSpent && aiQuotaBudget) {
      return <AiOverviewLockedCard budget={aiQuotaBudget} />;
    }
    if (!aiInsight) return quotaNotice;
    // What the results actually contain, so a follow-up question about this
    // overview is answered from the same real data the overview used.
    const aiContext = query.trim().length >= 3
      ? buildAiSearchContext(query, resultsRef.current, footballResultsRef.current, null)
      : null;
    const searchSummary = aiContext && aiContext.resultCount > 0
      ? `total results: ${aiContext.resultCount}; by category: ${aiContext.categoryCounts || "none"}; top results: ${aiContext.topResults.join("; ") || "none"}`
      : undefined;
    return (
      <View>
        {quotaNotice}
        <AiOverviewCard
          insight={aiInsight}
          query={query}
          searchSummary={searchSummary}
          onSuggestion={(term) => {
            setQuery(term);
            performSearch(term, tab, verifiedOnly, sortMode, dateRange, false, undefined, true);
          }}
          onNavigate={(route) => router.push(route as any)}
          onQuotaSpent={() => { void refreshAiQuota(); }}
        />
      </View>
    );
  }

  function renderResults() {
    const showLens = isVisualSearchActive;
    const showImages = !isVisualSearchActive && tab === "images" && results.posts.length > 0;
    const showPeople   = (tab === "all" || tab === "people")   && results.people.length > 0;
    const showPosts    = (tab === "all" || tab === "posts")    && results.posts.length > 0;
    const showVideos   = (tab === "all" || tab === "videos")   && results.videos.length > 0;
    const showMusic    = (tab === "all" || tab === "music")    && results.music.length > 0;
    const showChannels = (tab === "all" || tab === "channels") && results.channels.length > 0;
    const showEvents   = (tab === "all" || tab === "events")   && results.events.length > 0;
    const showGifts    = (tab === "all" || tab === "gifts")    && results.gifts.length > 0;
    const showMarket   = (tab === "all" || tab === "market")   && results.market.length > 0;
    const showJobs     = (tab === "all" || tab === "jobs")     && results.jobs.length > 0;
    const showFootball = tab === "football" && footballResults.length > 0;
    const any = showLens || showImages || showPeople || showPosts || showVideos || showMusic || showChannels || showEvents || showGifts || showMarket || showJobs || showFootball || ((tab === "football" || tab === "all") && !!footballNotice && !footballResults.length);

    if (!any) return <NoResults />;

    return (
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: scrollPB }}>
        {didYouMean && (
          <View style={{ paddingHorizontal: 14, paddingVertical: 10, backgroundColor: colors.surface, borderBottomWidth: isAfuSearch ? 0 : 0.5, borderBottomColor: colors.border }}>
            {/* Results-header note: what is listed below matched other words than
                the ones typed, so the list never looks like exact matches. */}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Ionicons name="swap-horizontal-outline" size={13} color={colors.textSecondary} />
              <Text style={{ color: colors.text, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>
                {t("Showing results containing different words")}
              </Text>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5, marginTop: 6 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18 }}>"{didYouMean.original}"</Text>
              <Ionicons name="arrow-forward" size={11} color={colors.textMuted} />
              <Text style={{ color: BRAND, fontSize: 13, lineHeight: 18, fontFamily: "Inter_600SemiBold" }}>"{didYouMean.suggested}"</Text>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, marginTop: 8 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 13 }}>No exact match for "{didYouMean.original}". Did you mean</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Use suggested keyword ${didYouMean.suggested}`}
                onPress={() => {
                  const suggested = didYouMean.suggested;
                  setQuery(suggested);
                  setDidYouMean(null);
                  performSearch(suggested, tab, verifiedOnly, sortMode, dateRange, false, undefined, true);
                }}
              >
                <Text style={{ color: BRAND, fontSize: 13, fontFamily: "Inter_700Bold" }}>"{didYouMean.suggested}"?</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Search for ${didYouMean.original} instead`}
              onPress={() => {
                const original = didYouMean.original;
                setDidYouMean(null);
                performSearch(original, tab, verifiedOnly, sortMode, dateRange, false, undefined, true);
              }}
              style={{ alignSelf: "flex-start", paddingTop: 6 }}
            >
              <Text style={{ color: BRAND, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>Search for "{didYouMean.original}" instead</Text>
            </TouchableOpacity>
          </View>
        )}

        {popularFillActive && (
          <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 2, flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Ionicons name="swap-horizontal-outline" size={13} color={colors.textSecondary} />
            <Text style={{ color: colors.text, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>
              {t("Showing results containing different words")}
            </Text>
          </View>
        )}

        {showLens && <LensCard />}

        {renderAiOverview()}

        {showImages && (
          <View>
            <SectionHeader icon="images" label="Images" color={BRAND} />
            <PostImageGrid posts={results.posts} />
          </View>
        )}

        {showPeople && (
          <View>
            <SectionHeader icon="people" label="People & Organizations" color={BRAND} onSeeAll={tab === "all" && results.people.length >= 5 ? () => onTabPress("people") : undefined} />
            {results.people.map((p, i) => <PersonCard key={`${(p as any).kind}-${p.id}`} p={p} i={i} />)}
          </View>
        )}
        {showPosts && (
          <View>
            <SectionHeader icon="document-text" label="Posts & Articles" color={BLUE} onSeeAll={tab === "all" && results.posts.length >= 5 ? () => onTabPress("posts") : undefined} />
            <View style={{ paddingHorizontal: 12, gap: 10 }}>
              {results.posts.map((p, i) => <PostCard key={p.id} p={p} i={i} />)}
            </View>
          </View>
        )}
        {showVideos && (
          <View>
            <SectionHeader icon="play-circle" label="Videos" color={RED} onSeeAll={tab === "all" && results.videos.length >= 4 ? () => onTabPress("videos") : undefined} />
            <VideoGrid videos={tab === "all" ? results.videos.slice(0, 4) : results.videos} />
          </View>
        )}
        {showMusic && (
          <View>
            <SectionHeader icon="musical-notes" label="Music" color={BRAND} onSeeAll={tab === "all" && results.music.length >= 4 ? () => onTabPress("music") : undefined} />
            <View style={{ paddingHorizontal: 12 }}>
              {results.music.slice(0, tab === "all" ? 4 : results.music.length).map((track) => (
                <TouchableOpacity
                  key={track.id}
                  activeOpacity={0.75}
                  onPress={async () => {
                    trackSearchClick();
                    if (track.price > 0 && !track.isOwned) {
                      safeRouter.push("/app/afumusic" as any);
                      return;
                    }
                    try {
                      const uri = await getMusicPlaybackUri(track);
                      if (uri) {
                        const playableQueue = results.music.filter((item) => item.isOwned || item.price === 0);
                        playMusic(track, uri, playableQueue, getMusicPlaybackUri);
                      }
                    } catch {
                      safeRouter.push("/app/afumusic" as any);
                    }
                  }}
                  style={[ss.musicResultRow, { borderBottomColor: colors.border, borderBottomWidth: isAfuSearch ? 0 : StyleSheet.hairlineWidth }]}
                >
                  <View style={[ss.musicResultArt, { backgroundColor: track.coverColor || "#19172F" }]}>
                    {track.coverUrl ? (
                      <ExpoImage source={{ uri: track.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
                    ) : (
                      <Ionicons name="musical-notes" size={19} color={track.accentColor || BRAND} />
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={{ color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>{track.title}</Text>
                    <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 11, marginTop: 3 }}>{track.artist} · {track.genre}</Text>
                  </View>
                  <Text style={{ color: BRAND, fontFamily: "Inter_600SemiBold", fontSize: 12 }}>
                    {track.price > 0 && !track.isOwned ? "Unlock" : "Play"}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
        {showJobs && (
          <View>
            <SectionHeader icon="briefcase" label="Jobs & Opportunities" color={SUCCESS} onSeeAll={tab === "all" && results.jobs.length >= 4 ? () => onTabPress("jobs") : undefined} />
            <View style={{ paddingHorizontal: 12, gap: 10 }}>
              {results.jobs.map((j, i) => <JobCard key={j.id} j={j} i={i} />)}
            </View>
          </View>
        )}
        {showFootball && (
          <View>
            <SectionHeader icon="football" label="Football" color="#247A4B" />
            <View style={{ paddingHorizontal: 12, gap: 8 }}>
              {footballResults.map((item) => (
                <TouchableOpacity
                  key={`${item.kind}-${item.id}`}
                  onPress={() => {
                    if (item.kind === "team") safeRouter.push(`/football/team/${item.id}`);
                    else if (item.kind === "competition") safeRouter.push(`/football/league/${item.id}`);
                  }}
                  disabled={item.kind === "player"}
                  activeOpacity={0.76}
                  accessibilityRole={item.kind === "player" ? undefined : "button"}
                  accessibilityLabel={`${item.kind} ${item.name}`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 11, padding: 12, borderRadius: 16, backgroundColor: colors.surface }}
                >
                  <View style={{ width: 42, height: 42, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "#247A4B18", overflow: "hidden" }}>
                    {item.logo ? <ExpoImage source={{ uri: item.logo }} style={{ width: 30, height: 30 }} contentFit="contain" /> : <Ionicons name={item.kind === "player" ? "person-outline" : item.kind === "competition" ? "trophy-outline" : "football-outline"} size={19} color="#247A4B" />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>{item.name}</Text>
                    <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 11, marginTop: 3 }}>{item.subtitle}</Text>
                  </View>
                  {item.kind === "player" ? <Text style={{ color: colors.textMuted, fontSize: 10 }}>Player</Text> : <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
        {tab === "football" && footballNotice && footballResults.length === 0 ? (
          <View style={{ marginHorizontal: 16, marginTop: 12, padding: 15, borderRadius: 17, backgroundColor: colors.surface, flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
            <Ionicons name="cloud-offline-outline" size={20} color={colors.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>Football provider connection</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: 4 }}>{footballNotice}</Text>
              <TouchableOpacity onPress={() => performSearch(query, "football", verifiedOnly, sortMode, dateRange)} style={{ alignSelf: "flex-start", paddingTop: 8 }}>
                <Text style={{ color: BRAND, fontFamily: "Inter_600SemiBold", fontSize: 12 }}>Try again</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
        {showChannels && (
          <View>
            <SectionHeader icon="megaphone" label="Channels" color={PURPLE} onSeeAll={tab === "all" && results.channels.length >= 4 ? () => onTabPress("channels") : undefined} />
            {results.channels.map((ch, i) => <ChannelCard key={ch.id} ch={ch} i={i} />)}
          </View>
        )}
        {showEvents && (
          <View>
            <SectionHeader icon="calendar" label="Events" color={WARN} onSeeAll={tab === "all" && results.events.length >= 3 ? () => onTabPress("events") : undefined} />
            {results.events.map((ev, i) => <EventCard key={ev.id} ev={ev} i={i} />)}
          </View>
        )}
        {showGifts && (
          <View>
            <SectionHeader icon="gift" label="Gifts" color={GOLD} onSeeAll={tab === "all" && results.gifts.length >= 6 ? () => onTabPress("gifts") : undefined} />
            <GiftGrid gifts={results.gifts} />
          </View>
        )}
        {showMarket && (
          <View>
            <SectionHeader icon="storefront" label="Marketplace" color={INDIGO} onSeeAll={tab === "all" && results.market.length >= 5 ? () => onTabPress("market") : undefined} />
            {results.market.map((s, i) => <MarketCard key={`${s.kind}-${s.id}`} s={s} i={i} />)}
          </View>
        )}
      </ScrollView>
    );
  }

  // ─── Discovery (idle) view ────────────────────────────────────────────────────

  function renderDiscovery() {
    const displayTags = trendingHashtags.length > 0
      ? trendingHashtags.slice(0, 10)
      : (personalizedTags.length > 0 ? personalizedTags : FALLBACK_TAGS).slice(0, 10).map((tag) => ({ tag, count: 0 }));

    if (isAfuSearch) {
      const feedRows: Array<
        | { kind: "post"; item: PostResult }
        | { kind: "video"; item: VideoResult }
        | { kind: "music"; item: AfuMusicTrack }
      > = [];
      const rowCount = Math.max(trendingPosts.length, trendingVideos.length, trendingMusic.length);
      for (let index = 0; index < rowCount; index++) {
        if (trendingPosts[index]) feedRows.push({ kind: "post", item: trendingPosts[index] });
        if (trendingVideos[index]) feedRows.push({ kind: "video", item: trendingVideos[index] });
        if (trendingMusic[index]) feedRows.push({ kind: "music", item: trendingMusic[index] });
      }

      return (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: scrollPB }}
        >
          <View style={{ paddingHorizontal: 16, paddingTop: insets.top + 6 }}>
            <View style={{ height: 48, alignItems: "center", justifyContent: "center", marginBottom: 10 }}>
              <AfuSearchBackButton style={{ position: "absolute", left: 0 }} />
              <Text style={{ color: colors.text, fontSize: 32, fontFamily: "Inter_700Bold", letterSpacing: -1.2 }}>AfuSearch</Text>
            </View>

            {/* One bar: the search field and the player row share this card. */}
            <View style={[ss.searchBarStack, { backgroundColor: colors.inputBg, borderWidth: 0, borderRadius: activeMusic ? 26 : 999 }]}>
              <View style={[ss.searchBarRow, { height: 54 }]}>
                <TouchableOpacity
                  testID="afusearch-home-search"
                  onPress={openSearchOverlay}
                  activeOpacity={0.78}
                  accessibilityRole="button"
                  accessibilityLabel="Open AfuSearch"
                  style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 9 }}
                >
                  <Ionicons name="search" size={20} color={colors.textMuted} />
                  <Text style={{ flex: 1, color: colors.textMuted, fontSize: 16, fontFamily: "Inter_400Regular" }}>Search AfuChat</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={openLens}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Search with an image"
                  style={{ width: 50, height: 50, alignItems: "center", justifyContent: "center", borderRadius: 25, backgroundColor: colors.surface }}
                >
                  {lensLoading ? <ActivityIndicator size="small" color={BRAND} /> : <Ionicons name="scan" size={22} color={BRAND} />}
                </TouchableOpacity>
              </View>
              <MusicBarRow />
            </View>

            <View style={{ flexDirection: "row", gap: 8, paddingTop: 12, paddingBottom: 8 }}>
              {([
                { id: "all", label: "All", icon: "apps-outline" },
                { id: "posts", label: "Posts", icon: "document-text-outline" },
                { id: "videos", label: "Videos", icon: "play-circle-outline" },
                { id: "music", label: "Music", icon: "musical-notes-outline" },
              ] as const).map((category) => (
                <TouchableOpacity
                  key={category.id}
                  onPress={() => { selectSearchTab(category.id); openSearchOverlay(); }}
                  style={{ flex: 1, minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 6, borderRadius: 20, backgroundColor: tab === category.id ? BRAND + "18" : colors.surface }}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={`Search ${category.label.toLowerCase()}`}
                >
                  <Ionicons name={category.icon as any} size={14} color={tab === category.id ? BRAND : colors.textMuted} />
                  <Text style={{ color: tab === category.id ? BRAND : colors.textSecondary, fontSize: 11, fontFamily: "Inter_600SemiBold" }} numberOfLines={1}>
                    {category.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Ionicons name="sparkles" size={16} color={BRAND} />
            <Text style={{ color: colors.text, fontSize: 17, fontFamily: "Inter_700Bold" }}>For you</Text>
          </View>

          {feedRows.length > 0 ? (
            <View style={{ paddingHorizontal: 12, gap: 9 }}>
              {feedRows.map((row, index) => row.kind === "post"
                ? <PostCard key={`post-${row.item.id}`} p={row.item} i={index} />
                : row.kind === "video"
                  ? <DiscoveryVideoRow key={`video-${row.item.id}`} video={row.item} />
                  : <DiscoveryMusicRow key={`music-${row.item.id}`} track={row.item} queue={trendingMusic} />)}
            </View>
          ) : (
            <View style={{ alignItems: "center", paddingHorizontal: 24, paddingVertical: 42 }}>
              <Ionicons name="search-outline" size={28} color={colors.textMuted} />
              <Text style={{ color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 15, marginTop: 10 }}>Nothing to explore yet</Text>
              <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: "center", marginTop: 4 }}>Posts, videos, and music will appear here as they’re available.</Text>
            </View>
          )}
        </ScrollView>
      );
    }

    const G = 10;
    const PH = 16;
    const AW = SW - PH * 2;
    const half  = (AW - G) / 2;
    const third = (AW - G * 2) / 3;

    // Subtitle copy for each browse card
    const CAT_SUB: Record<string, string> = {
      people:   "Find people & orgs",
      posts:    "Articles & photos",
      videos:   "Watch trending clips",
      channels: "Follow creators",
      events:   "Upcoming events",
      jobs:     "Career listings",
      gifts:    "Send virtual gifts",
      market:   "Buy & sell",
    };

    function BrowseCard({ cat, w, h, iconSz }: { cat: typeof CATEGORIES[0]; w: number; h: number; iconSz: number }) {
      return (
        <TouchableOpacity
          activeOpacity={0.78}
          onPress={() => {
            const t = cat.id as SearchTab;
            onTabPress(t);
            if (t !== "videos" && t !== "jobs") setTimeout(() => inputRef.current?.focus(), 100);
          }}
          style={{ width: w, height: h, borderRadius: 22, overflow: "hidden" }}
        >
          <LinearGradient colors={cat.gradient} style={{ flex: 1, padding: 14, justifyContent: "space-between" }} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
            {/* Icon circle */}
            <View style={{ width: iconSz + 16, height: iconSz + 16, borderRadius: (iconSz + 16) / 2, backgroundColor: "rgba(255,255,255,0.22)", alignItems: "center", justifyContent: "center" }}>
              <Ionicons name={cat.icon as any} size={iconSz} color="#fff" />
            </View>
            {/* Label + sub */}
            <View>
              <Text style={{ fontSize: h > 105 ? 16 : 13, fontFamily: "Inter_700Bold", color: "#fff", letterSpacing: -0.2 }}>{cat.label}</Text>
              {h > 105 && !isAfuSearch && (
                <Text style={{ fontSize: 11, color: "rgba(255,255,255,0.78)", fontFamily: "Inter_400Regular", marginTop: 2 }} numberOfLines={1}>
                  {CAT_SUB[cat.id]}
                </Text>
              )}
            </View>
          </LinearGradient>
        </TouchableOpacity>
      );
    }

    const browseGrid = (
      <View style={{ paddingTop: 22, paddingHorizontal: PH }}>
        <View style={{ flexDirection: "row", alignItems: "flex-end", marginBottom: 16 }}>
          <Text style={{ fontSize: 22, fontFamily: "Inter_700Bold", color: colors.text, flex: 1, letterSpacing: -0.5 }}>
            {isAfuSearch ? "Explore content" : "Browse"}
          </Text>
        </View>

        <View style={{ flexDirection: "row", gap: G }}>
          {CATEGORIES.slice(0, 2).map((cat) => (
            <View key={cat.id}>
              <BrowseCard cat={cat} w={half} h={130} iconSz={30} />
            </View>
          ))}
        </View>

        <View style={{ flexDirection: "row", gap: G, marginTop: G }}>
          {CATEGORIES.slice(2, 5).map((cat) => (
            <View key={cat.id}>
              <BrowseCard cat={cat} w={third} h={100} iconSz={24} />
            </View>
          ))}
        </View>

        <View style={{ flexDirection: "row", gap: G, marginTop: G }}>
          {CATEGORIES.slice(5, 8).map((cat) => (
            <View key={cat.id}>
              <BrowseCard cat={cat} w={third} h={100} iconSz={24} />
            </View>
          ))}
        </View>
      </View>
    );

    return (
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: scrollPB }}>

        {/* ── Recent searches ── */}
        {history.length > 0 && (
          <View style={{ paddingHorizontal: PH, paddingTop: 16, paddingBottom: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 10 }}>
              <Ionicons name="time" size={15} color={colors.textMuted} />
              <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.text, flex: 1 }}>Recent</Text>
              <TouchableOpacity onPress={() => clearHistory().then(() => setHistory([]))}>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>Clear all</Text>
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
              {history.slice(0, 8).map((term, i) => (
                <TouchableOpacity
                  key={`h-${i}`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.surface, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, borderWidth: isAfuSearch ? 0 : 0.5, borderColor: colors.border }}
                  onPress={() => onHistoryPress(term)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="time" size={12} color={colors.textMuted} />
                  <Text style={{ fontSize: 13, color: colors.text, fontFamily: "Inter_500Medium" }}>{term}</Text>
                  <TouchableOpacity hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }} onPress={() => removeFromHistory(term).then(setHistory)}>
                    <Ionicons name="close" size={12} color={colors.textMuted} />
                  </TouchableOpacity>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* ── Saved searches ── */}
        {saved.length > 0 && (
          <View style={{ paddingHorizontal: PH, paddingTop: 16, paddingBottom: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 10 }}>
              <Ionicons name="bookmark" size={15} color={GOLD} />
              <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.text }}>Saved</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
              {saved.slice(0, 6).map((s) => (
                <TouchableOpacity
                  key={s.id}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: GOLD + "14", borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, borderWidth: isAfuSearch ? 0 : 1, borderColor: GOLD + "30" }}
                  onPress={() => onHistoryPress(s.query)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="bookmark" size={12} color={GOLD} />
                  <Text style={{ fontSize: 13, color: colors.text, fontFamily: "Inter_500Medium" }}>{s.query}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* AfuSearch leads with live discovery content; categories stay available below. */}
        {!isAfuSearch && browseGrid}

        {isAfuSearch && trendingPosts.length > 0 && (
          <View style={{ paddingTop: 24 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: PH, marginBottom: 12 }}>
              <Ionicons name="document-text" size={18} color={BRAND} />
              <Text style={{ fontSize: 22, fontFamily: "Inter_700Bold", color: colors.text, letterSpacing: -0.5 }}>Posts to explore</Text>
            </View>
            <View style={{ paddingHorizontal: 12, gap: 10 }}>
              {trendingPosts.map((post, index) => <PostCard key={post.id} p={post} i={index} />)}
            </View>
          </View>
        )}

        {/* ── Trending hashtags — 2-col ranked grid ── */}
        {displayTags.length > 0 && (
          <View style={{ paddingTop: 28 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: PH, marginBottom: 14 }}>
              <Ionicons name={trendingHashtags.length === 0 && personalizedTags.length > 0 ? "bulb-outline" as any : "flame"} size={18} color={trendingHashtags.length === 0 && personalizedTags.length > 0 ? BRAND : RED} />
              <Text style={{ fontSize: 22, fontFamily: "Inter_700Bold", color: colors.text, flex: 1, letterSpacing: -0.5 }}>
                {trendingHashtags.length === 0 && personalizedTags.length > 0 ? "Based on your interests" : "Trending"}
              </Text>
              <TouchableOpacity onPress={() => { setQuery("#"); inputRef.current?.focus(); }} activeOpacity={0.7}>
                <Text style={{ fontSize: 13, color: BRAND, fontFamily: "Inter_600SemiBold" }}>See all</Text>
              </TouchableOpacity>
            </View>
            <View style={{ paddingHorizontal: PH, flexDirection: "row", flexWrap: "wrap", gap: G }}>
              {displayTags.map(({ tag, count }, i) => (
                <View key={tag} >
                  <TouchableOpacity
                    onPress={() => onTagPress(tag)}
                    activeOpacity={0.72}
                    style={{ width: half, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 13, borderWidth: isAfuSearch ? 0 : 0.5, borderColor: colors.border }}
                  >
                    <Text style={{ fontSize: 22, fontFamily: "Inter_700Bold", color: i < 3 ? RED : colors.textMuted, width: 30, textAlign: "center", letterSpacing: -1 }}>{i + 1}</Text>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: BRAND }} numberOfLines={1}>#{tag}</Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted, fontFamily: "Inter_400Regular" }}>
                        {count > 0 ? `${fmtNum(count)} posts` : "Trending"}
                      </Text>
                    </View>
                    {i < 3 && <Ionicons name="flame" size={14} color={RED} />}
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* ── People to follow — enhanced cards ── */}
        {trendingPeople.length > 0 && (
          <View style={{ paddingTop: 28 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: PH, marginBottom: 14 }}>
              <Ionicons name="people" size={18} color={BRAND} />
              <Text style={{ fontSize: 22, fontFamily: "Inter_700Bold", color: colors.text, flex: 1, letterSpacing: -0.5 }}>People to follow</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: PH, gap: 12 }}>
              {trendingPeople.slice(0, 10).map((p) => (
                <TouchableOpacity
                  key={p.id}
                  style={{ width: 148, backgroundColor: colors.surface, borderRadius: 22, overflow: "hidden", borderWidth: isAfuSearch ? 0 : 0.5, borderColor: colors.border }}
                  onPress={() => navigateToKnownProfile(p)}
                  activeOpacity={0.8}
                >
                  {/* Gradient top band */}
                  <LinearGradient colors={[BRAND + "44", BRAND + "08"]} style={{ height: 52, alignItems: "center" }} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
                    <View style={{ position: "absolute", bottom: -28, alignItems: "center" }}>
                      {p.avatar_url
                        ? <ExpoImage source={{ uri: p.avatar_url }} style={{ width: 56, height: 56, borderRadius: 28, borderWidth: isAfuSearch ? 0 : 3, borderColor: colors.surface }} contentFit="cover" cachePolicy="memory-disk" />
                        : <AvatarPlaceholder name={p.display_name || p.handle} size={56} color={BRAND} />
                      }
                      {(p.is_verified || p.is_organization_verified) && (
                        <View style={{ position: "absolute", bottom: 0, right: 0, backgroundColor: colors.surface, borderRadius: 10, padding: 1 }}>
                          <Ionicons name="checkmark-circle" size={16} color={p.is_organization_verified ? GOLD : BRAND} />
                        </View>
                      )}
                    </View>
                  </LinearGradient>

                  {/* Card body */}
                  <View style={{ paddingHorizontal: 12, paddingTop: 36, paddingBottom: 14, alignItems: "center", gap: 4 }}>
                    <UserName userId={p.id} name={p.display_name || p.handle} style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.text, textAlign: "center" }} numberOfLines={1} />
                    <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>@{p.handle}</Text>
                    {p.bio && (
                      <Text style={{ fontSize: 11, color: colors.textSecondary, textAlign: "center", lineHeight: 15, marginTop: 2 }} numberOfLines={2}>{p.bio}</Text>
                    )}
                    {p.xp != null && (
                      <View style={{ backgroundColor: BRAND + "15", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginTop: 2 }}>
                        <Text style={{ color: BRAND, fontSize: 11, fontFamily: "Inter_700Bold" }}>{fmtNum(p.xp)} XP</Text>
                      </View>
                    )}
                    <View style={{ marginTop: 6, backgroundColor: BRAND, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 7, width: "100%", alignItems: "center" }}>
                      <Text style={{ color: "#fff", fontSize: 12, fontFamily: "Inter_700Bold" }}>Follow</Text>
                    </View>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* ── Trending videos — cinematic horizontal scroll ── */}
        {trendingVideos.length > 0 && (
          <View style={{ paddingTop: 28 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: PH, marginBottom: 14 }}>
              <Ionicons name="play-circle" size={18} color={RED} />
              <Text style={{ fontSize: 22, fontFamily: "Inter_700Bold", color: colors.text, flex: 1, letterSpacing: -0.5 }}>Trending videos</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: PH, gap: 12 }}>
              {trendingVideos.slice(0, 8).map((v) => {
                const vw = SW * 0.62;
                const vh = vw * 0.58;
                return (
                  <View key={v.id} >
                    <TouchableOpacity
                      style={{ width: vw, backgroundColor: colors.surface, borderRadius: 22, overflow: "hidden", borderWidth: isAfuSearch ? 0 : 0.5, borderColor: colors.border }}
                      onPress={() => router.push(`/video/${postKey(v)}` as any)}
                      activeOpacity={0.82}
                    >
                      {/* Thumbnail */}
                      <View style={{ width: vw, height: vh, backgroundColor: colors.inputBg }}>
                        <VideoThumbnailImage videoUrl={v.video_url} imageUrl={v.image_url} style={{ width: vw, height: vh }} />
                        {/* Gradient overlay */}
                        <LinearGradient
                          colors={["transparent", "rgba(0,0,0,0.72)"]}
                          style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: vh * 0.5, justifyContent: "flex-end", padding: 10 }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                              <Ionicons name="eye" size={11} color="#fff" />
                              <Text style={{ color: "#fff", fontSize: 11, fontFamily: "Inter_600SemiBold" }}>{fmtNum(v.view_count)}</Text>
                            </View>
                            {v.duration_seconds != null && (
                              <View style={{ backgroundColor: "#000000BB", borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 }}>
                                <Text style={{ color: "#fff", fontSize: 10, fontFamily: "Inter_600SemiBold" }}>
                                  {Math.floor(v.duration_seconds / 60)}:{String(v.duration_seconds % 60).padStart(2, "0")}
                                </Text>
                              </View>
                            )}
                          </View>
                        </LinearGradient>
                        {/* Play button */}
                        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
                          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.52)", alignItems: "center", justifyContent: "center", borderWidth: isAfuSearch ? 0 : 1.5, borderColor: "rgba(255,255,255,0.5)" }}>
                            <Ionicons name="play" size={18} color="#fff" style={{ marginLeft: 3 }} />
                          </View>
                        </View>
                      </View>

                      {/* Metadata */}
                      <View style={{ padding: 12, gap: 4 }}>
                        <Text style={{ fontSize: 13, fontFamily: "Inter_700Bold", color: colors.text, lineHeight: 18 }} numberOfLines={2}>{v.content || "Video"}</Text>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
                          {v.author_avatar
                            ? <ExpoImage source={{ uri: v.author_avatar }} style={{ width: 18, height: 18, borderRadius: 9 }} contentFit="cover" cachePolicy="memory-disk" />
                            : <AvatarPlaceholder name={v.author_name || v.author_handle} size={18} color={RED} />
                          }
                <UserName userId={v.author_id} name={v.author_name || v.author_handle} style={{ fontSize: 12, color: colors.textMuted, fontFamily: "Inter_500Medium" }} numberOfLines={1} />
                        </View>
                      </View>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        )}

        {isAfuSearch && browseGrid}
        <View style={{ height: 24 }} />
      </ScrollView>
    );
  }

  function renderSuggestionPage() {
    const normalizedQuery = normalizeSearchTerm(query);
    const suggestions = searchSuggestions.filter((suggestion) =>
      suggestion.kind !== "term" || normalizeSearchTerm(suggestion.term) !== normalizedQuery,
    );

    return (
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 6, paddingBottom: scrollPB }}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          onPress={onSubmit}
          style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={`Search for ${query.trim()}`}
          testID="search-submit-suggestion"
        >
          <Ionicons name="search-outline" size={18} color={BRAND} />
          <Text style={{ flex: 1, color: colors.text, fontSize: 15, fontFamily: "Inter_500Medium" }} numberOfLines={1}>
            Search for “{query.trim()}”
          </Text>
          <Ionicons name="arrow-forward-outline" size={16} color={colors.textMuted} />
        </TouchableOpacity>
        {/* The assistant answers while the user is still typing — before Enter
            and before any suggestion is tapped. A spent allowance still shows
            its locked overview here. */}
        {aiInsight || aiAllowanceSpent ? renderAiOverview() : null}
        {suggestions.map(renderSuggestionRow)}
      </ScrollView>
    );
  }

  // ─── Main render ──────────────────────────────────────────────────────────────
  return (
    <View style={[ss.root, { backgroundColor: colors.backgroundSecondary }]}>

      {/* Keep AfuSearch's home hero inside its feed; the compact header is for search results and other search pages. */}
      {(!isAfuSearch || hasSearched) && (
      <View style={[ss.header, { paddingTop: insets.top + 8, backgroundColor: colors.surface + "CC", borderBottomColor: colors.border }]}>

        {/* Title + image search */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
            {isAfuSearch
              ? <AfuSearchBackButton style={{ marginRight: 6 }} />
              : <GlassBackButton
                  onPress={() => safeRouter.back("/(tabs)/discover")}
                  style={{ marginRight: 6 }}
                  accessibilityLabel="Go back"
                />}
            <Text style={{ fontSize: 24, fontFamily: "Inter_700Bold", color: colors.text, letterSpacing: -0.3 }}>{title}</Text>
          </View>
        </View>

        {/* Search bar */}
        {isAfuSearch ? (
          <View style={[ss.searchBarStack, { backgroundColor: colors.inputBg, borderColor: query.length > 0 ? BRAND + "66" : colors.border, borderWidth: 0, borderRadius: activeMusic ? 26 : 999 }]}>
            <View style={ss.searchBarRow}>
              <TouchableOpacity
                onPress={openSearchOverlay}
                style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 9 }}
                accessibilityRole="button"
                accessibilityLabel="Edit AfuSearch query"
              >
                <Ionicons name="search" size={17} color={query.length > 0 ? BRAND : colors.textMuted} />
                <Text style={{ flex: 1, color: query ? colors.text : colors.textMuted, fontSize: 15 }} numberOfLines={1}>
                  {query || "Search AfuChat"}
                </Text>
              </TouchableOpacity>
              {query.length > 0 && <TouchableOpacity onPress={clearSearch} hitSlop={8}><Ionicons name="close-circle" size={17} color={colors.textMuted} /></TouchableOpacity>}
              <TouchableOpacity
                onPress={openLens}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Search AfuChat with an image"
                hitSlop={8}
                style={[ss.lensInlineButton, { backgroundColor: colors.text + "18" }]}
              >
                {lensLoading ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name="scan" size={22} color={colors.text} />}
              </TouchableOpacity>
            </View>
            {/* One bar: the player row rides inside this same search card. */}
            <MusicBarRow />
          </View>
        ) : (
          <AfuInputSurface style={ss.searchBar} attachMusic>
            <TouchableOpacity
              onPress={onSubmit}
              accessibilityRole="button"
              accessibilityLabel="Submit search"
              hitSlop={8}
            >
              <Ionicons name="search" size={17} color={query.length > 0 ? BRAND : colors.textMuted} />
            </TouchableOpacity>
            <TextInput
              ref={inputRef}
              appearance="embedded"
              style={[ss.searchInput, { color: colors.text }]}
              placeholder="Search…"
              placeholderTextColor={colors.textMuted}
              value={query}
              onChangeText={onChangeText}
              onSubmitEditing={onSubmit}
              returnKeyType="search"
              numberOfLines={1}
              autoCorrect={false}
              autoCapitalize="none"
            />
            {query.length > 0
              ? <TouchableOpacity onPress={clearSearch} hitSlop={8}><Ionicons name="close-circle" size={17} color={colors.textMuted} /></TouchableOpacity>
              : null}
            <TouchableOpacity
              onPress={openLens}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Search AfuChat with an image"
              hitSlop={8}
              style={[ss.lensInlineButton, { backgroundColor: colors.text + "18" }]}
            >
              {lensLoading ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name="scan" size={22} color={colors.text} />}
            </TouchableOpacity>
          </AfuInputSurface>
        )}
        {!!lensError && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 4, paddingTop: 6 }}>
            <Ionicons name="alert-circle-outline" size={15} color={RED} />
            <Text style={{ color: RED, fontSize: 12, flex: 1 }}>{lensError}</Text>
            <TouchableOpacity onPress={() => setLensError(null)} hitSlop={8}>
              <Ionicons name="close" size={15} color={RED} />
            </TouchableOpacity>
          </View>
        )}

      </View>
      )}

      {/* Tab bar — only shown when results are present */}
      {hasSearched && !loading && (
        <View style={[ss.tabBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4, paddingHorizontal: 12 }}>
            {(isVisualSearchActive ? TABS.filter((item) => item.id === "all" || item.id === "images") : TABS).map((tabItem) => {
              const active = tab === tabItem.id;
              return (
                <TouchableOpacity
                  key={tabItem.id}
                  style={[ss.tabBtn, active && { backgroundColor: BRAND }]}
                  onPress={() => onTabPress(tabItem.id)}
                  activeOpacity={0.78}
                >
                  <Ionicons name={tabItem.icon as any} size={13} color={active ? "#fff" : colors.textMuted} />
                  <Text style={{ color: active ? "#fff" : colors.textSecondary, fontSize: 12, fontFamily: "Inter_600SemiBold" }}>{tabItem.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {(lensResult || lensLoading) && !hasSearched && (
        <View style={{ paddingHorizontal: 14, paddingTop: 14 }}>
          <LensCard />
        </View>
      )}

      {/* Content area */}
      {loading
        ? <View style={{ flex: 1 }}>
            {[1, 2, 3, 4, 5, 6].map(i => <RowSkeleton key={i} />)}
          </View>
        : hasSearched
          ? renderResults()
          : renderDiscovery()}
      {renderAfuSearchOverlay()}
      <Modal
        visible={imageSourceSheetOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setImageSourceSheetOpen(false)}
      >
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.52)" }}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setImageSourceSheetOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close image search options"
          />
          <View
            style={{
              paddingHorizontal: 18,
              paddingTop: 14,
              paddingBottom: Platform.OS === "web" ? 12 : Math.max(insets.bottom, 12) + 8,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              backgroundColor: colors.surface,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: BRAND + "1C", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Ionicons name="scan" size={21} color={BRAND} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: colors.text, fontSize: 17, lineHeight: 22, fontFamily: "Inter_700Bold", textAlign: "left", flexShrink: 1 }}>
                  {"Search with an image"}
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 2, textAlign: "left", flexShrink: 1 }}>
                  {"Choose a photo to find similar posts."}
                </Text>
              </View>
            </View>
            {Platform.OS !== "web" && (
              <TouchableOpacity
                onPress={() => chooseLensSource("camera")}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Take a photo"
                style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.backgroundSecondary, marginBottom: 8 }}
              >
                <Ionicons name="camera-outline" size={21} color={BRAND} />
                <Text style={{ color: colors.text, fontSize: 15, fontFamily: "Inter_600SemiBold" }}>Take a photo</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => chooseLensSource("gallery")}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Choose a photo from your gallery"
              style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.backgroundSecondary, marginBottom: 8 }}
            >
              <Ionicons name="images-outline" size={21} color={BRAND} />
              <Text style={{ color: colors.text, fontSize: 15, fontFamily: "Inter_600SemiBold" }}>Choose from gallery</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setImageSourceSheetOpen(false)}
              activeOpacity={0.72}
              accessibilityRole="button"
              accessibilityLabel="Cancel image search"
              style={{ minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 14 }}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 14, fontFamily: "Inter_600SemiBold" }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export default function SearchRoute() {
  const params = useLocalSearchParams<{ tag?: string; q?: string; imageUrl?: string; section?: string }>();
  // Keep old links working without rendering a second search experience.
  return <Redirect href={{ pathname: "/app/afusearch", params } as any} />;
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const ss = StyleSheet.create({
  musicResultRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  musicResultArt: { width: 42, height: 42, borderRadius: 8, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  root: { flex: 1 },

  header: {
    paddingHorizontal: 16,
    paddingBottom: 6,
    zIndex: 20,
    overflow: "visible" as any,
  },

  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    paddingHorizontal: 13,
    height: 44,
    gap: 9,
    borderWidth: 0.5,
    marginBottom: 2,
    ...Platform.select({
      web: { boxShadow: "0 4px 20px rgba(0,0,0,0.13)" } as any,
      default: { shadowColor: "#000", shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.13, shadowRadius: 12, elevation: 8 },
    }),
  },
  /** Search card that also holds the player row, so both read as one bar. */
  searchBarStack: {
    overflow: "hidden",
    marginBottom: 2,
    ...Platform.select({
      web: { boxShadow: "0 4px 20px rgba(0,0,0,0.13)" } as any,
      default: { shadowColor: "#000", shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.13, shadowRadius: 12, elevation: 8 },
    }),
  },
  searchBarRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 13,
    height: 44,
    gap: 9,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    paddingVertical: 0,
    ...Platform.select({
      web: {
        overflow: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "ellipsis",
      } as any,
    }),
  },
  lensInlineButton: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },

  tabBar: {
    paddingVertical: 8,
  },
  tabBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 20,
  },

  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowTitle: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  rowSub: {
    fontSize: 12,
  },

  verifyBadge: {
    position: "absolute",
    bottom: -1,
    right: -1,
    backgroundColor: "#fff",
    borderRadius: 8,
  },

  contentCard: {
    borderRadius: 14,
    padding: 14,
  },

  postImage: {
    width: "100%" as any,
    height: 160,
    borderRadius: 10,
    marginTop: 10,
  },
});
