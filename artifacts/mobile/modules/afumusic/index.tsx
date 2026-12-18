import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { TextInput } from "@/components/ui/AfuTextInput";
import { OptimizedImage as Image } from "@/components/ui/OptimizedImage";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { showAlert } from "@/lib/alert";
import { safeRouter } from "@/lib/navUtils";
import { prepareMediaForUpload } from "@/lib/mediaUpload";
import { extractEmbeddedArtwork } from "@/lib/musicArtwork";
import type { MusicTrackInput } from "@/lib/afuMusic";
import { useGlobalMusicPlayer } from "@/components/GlobalMusicPlayer";
import { useTheme } from "@/hooks/useTheme";
import { useSectionScrollMemory } from "@/lib/hooks/useSectionScrollMemory";
import { useLanguage } from "@/context/LanguageContext";
import { GlassBackButton } from "@/components/ui/GlassBackButton";

type MusicSection = "discover" | "library" | "offline" | "studio";

type CoverFile = {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number;
};

export type AfuMusicTrack = {
  id: string;
  title: string;
  artist: string;
  handle?: string;
  coverColor?: string;
  accentColor?: string;
  genre: string;
  duration?: string;
  durationSeconds?: number;
  plays?: number;
  price: number;
  isOwned?: boolean;
  isCached?: boolean;
  isFeatured?: boolean;
  playsThisWeek?: number;
  trendingScore?: number;
  audioUrl?: string | null;
  coverUrl?: string;
  coverStoragePath?: string;
  creatorId?: string;
  storagePath?: string;
  mimeType?: string;
  fileSize?: number;
  createdAt?: string;
};

export type AfuMusicCallbacks = {
  onBrowse?: () => Promise<AfuMusicTrack[]>;
  onListStudio?: () => Promise<AfuMusicTrack[]>;
  onSearch?: (query: string) => Promise<AfuMusicTrack[]>;
  onPurchase?: (track: AfuMusicTrack) => Promise<void | { alreadyOwned?: boolean }>;
  onCache?: (track: AfuMusicTrack) => Promise<void>;
  onRemoveCache?: (track: AfuMusicTrack) => Promise<void>;
  onListOffline?: () => Promise<AfuMusicTrack[]>;
  onResolveAudio?: (track: AfuMusicTrack) => Promise<string | null>;
  onPlay?: (track: AfuMusicTrack) => void | Promise<void>;
  onUpload?: (input: MusicTrackInput & { fileUri: string; fileName: string }) => Promise<AfuMusicTrack>;
  onUpdateUpload?: (track: AfuMusicTrack, input: MusicTrackInput) => Promise<AfuMusicTrack>;
  onDeleteUpload?: (track: AfuMusicTrack) => Promise<void>;
  onOpenWallet?: () => void;
  onOpenPlans?: () => void;
};

type Props = AfuMusicCallbacks & {
  initialSection?: MusicSection;
  canMonetize?: boolean;
  /**
   * Passed only for a visitor without an account. The catalog stays browsable;
   * playing, saving and publishing ask them to sign in.
   */
  onRequireSignIn?: () => void;
  /** Where a visitor without an account goes back to. */
  onBack?: () => void;
};

const INK = "#000000";
const CORAL = "#3934A3";
const COBALT = "#3934A3";
const GOLD = "#D4A853";
const CANVAS = "#F0EBE1";
const PAPER = "#FFFFFF";
const MUTED = "#625B50";

const GENRES = ["All", "Ambient", "Electronic", "R&B", "Acoustic", "Lo-fi"];

function formatPlays(value?: number) {
  if (!value) return "New";
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k plays`;
  return `${value} plays`;
}

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function TrackArt({
  track,
  size = 72,
  radius = 18,
}: {
  track: AfuMusicTrack;
  size?: number;
  radius?: number;
}) {
  const { accent } = useTheme();
  return (
    <View
      style={[
        styles.trackArt,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: track.coverColor || accent,
        },
      ]}
    >
      {track.coverUrl ? (
        <Image
          source={{ uri: track.coverUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={120}
        />
      ) : (
        <Text style={[styles.artInitials, { fontSize: Math.max(11, size * 0.2) }]}>
          {initials(track.title || track.artist)}
        </Text>
      )}
    </View>
  );
}

function TrackRow({
  track,
  owned,
  cached,
  managed = false,
  onOpen,
  onPlay,
  onCache,
  onEdit,
  onDelete,
  canCache = true,
}: {
  track: AfuMusicTrack;
  owned: boolean;
  cached: boolean;
  managed?: boolean;
  onOpen: () => void;
  onPlay: () => void;
  onCache: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  canCache?: boolean;
}) {
  const { colors, accent } = useTheme();
  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [styles.trackRow, { borderBottomColor: colors.border }, pressed && styles.trackRowPressed]}>
      <TrackArt track={track} size={64} radius={6} />
      <View style={styles.trackCopy}>
        <Text style={[styles.trackTitle, { color: colors.text }]} numberOfLines={1}>{track.title}</Text>
        <Text style={[styles.trackArtist, { color: colors.textSecondary }]} numberOfLines={1}>{track.artist} · {track.genre}</Text>
        <Text style={[styles.trackMeta, { color: colors.textMuted }]}>{formatPlays(track.plays)}{track.duration ? ` · ${track.duration}` : ""}</Text>
      </View>
      <View style={styles.rowActions}>
        {managed ? (
          <View style={styles.managedActions}>
            <Pressable
              testID={`music-track-edit-${track.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${track.title}`}
              onPress={(event) => {
                event.stopPropagation();
                onEdit?.();
              }}
              hitSlop={8}
              style={styles.removeTrackButton}
            >
              <Ionicons name="create-outline" size={18} color={colors.textSecondary} />
            </Pressable>
            <Pressable
              testID={`music-track-play-${track.id}`}
              accessibilityLabel={`Play ${track.title}`}
              onPress={(event) => {
                event.stopPropagation();
                onPlay();
              }}
              hitSlop={8}
              style={({ pressed }) => [styles.miniPlay, { backgroundColor: accent }, pressed && styles.miniPlayPressed]}
            >
              <Ionicons name="play" size={13} color={PAPER} />
            </Pressable>
            <Pressable
              testID={`music-track-remove-${track.id}`}
              onPress={(event) => {
                event.stopPropagation();
                onDelete?.();
              }}
              hitSlop={8}
              accessibilityLabel={`Remove ${track.title}`}
              style={styles.removeTrackButton}
            >
              <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
            </Pressable>
          </View>
        ) : owned ? (
          <Pressable
            accessibilityLabel={`Play ${track.title}`}
            onPress={(event) => {
              event.stopPropagation();
              onPlay();
            }}
            hitSlop={8}
            style={({ pressed }) => [styles.miniPlay, { backgroundColor: accent }, pressed && styles.miniPlayPressed]}
          >
            <Ionicons name="play" size={13} color={PAPER} />
          </Pressable>
        ) : (
          <Text style={[styles.priceText, { color: accent }]}>{track.price === 0 ? "Free" : `${track.price} AC`}</Text>
        )}
        {owned && canCache ? (
          <Pressable onPress={onCache} hitSlop={8} accessibilityLabel={cached ? "Available offline" : "Save offline"}>
            <Ionicons name={cached ? "arrow-down-circle" : "arrow-down-circle-outline"} size={21} color={cached ? "#6C66D6" : colors.textMuted} />
          </Pressable>
        ) : null}
        <Ionicons name="chevron-forward" size={17} color="#B2A79B" />
      </View>
    </Pressable>
  );
}

function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  action?: { label: string; onPress: () => void };
}) {
  const { colors, accent } = useTheme();
  return (
    <View style={styles.emptyState}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.inputBg }]}><Ionicons name={icon} size={25} color={accent} /></View>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.emptyMessage, { color: colors.textMuted }]}>{message}</Text>
      {action ? (
        <Pressable onPress={action.onPress} style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}>
          <Text style={styles.outlineButtonText}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function AfuMusicApp({
  initialSection = "discover",
  onBrowse,
  onListStudio,
  onSearch,
  onPurchase,
  onCache,
  onRemoveCache,
  onListOffline,
  onResolveAudio,
  onPlay,
  onUpload,
  onUpdateUpload,
  onDeleteUpload,
  onOpenWallet,
  onOpenPlans,
  onRequireSignIn,
  onBack,
  acoinBalance,
  canMonetize = false,
}: Props & { acoinBalance?: number }) {
  const insets = useSafeAreaInsets();
  const { colors, accent, isDark } = useTheme();
  const { t } = useLanguage();
  const { playMusic } = useGlobalMusicPlayer();
  const handleBack = useCallback(() => {
    if (onBack) {
      onBack();
      return;
    }
    safeRouter.back("/apps");
  }, [onBack]);
  const requestedSection = ["discover", "library", "offline", "studio"].includes(initialSection)
    ? initialSection as MusicSection
    : "discover";
  const [section, setSection] = useState<MusicSection>(Platform.OS === "web" && requestedSection === "offline" ? "discover" : requestedSection);
  const [tracks, setTracks] = useState<AfuMusicTrack[]>([]);
  const [studioTracks, setStudioTracks] = useState<AfuMusicTrack[]>([]);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("All");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [cachedIds, setCachedIds] = useState<string[]>([]);
  const [offlineTracks, setOfflineTracks] = useState<AfuMusicTrack[]>([]);
  const [ownedIds, setOwnedIds] = useState<string[]>([]);
  const [purchaseTrack, setPurchaseTrack] = useState<AfuMusicTrack | null>(null);
  const [purchasing, setPurchasing] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editingTrack, setEditingTrack] = useState<AfuMusicTrack | null>(null);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadGenre, setUploadGenre] = useState("Ambient");
  const [uploadMode, setUploadMode] = useState<"free" | "paid">("free");
  const [uploadPrice, setUploadPrice] = useState("20");
  const [uploadFile, setUploadFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [coverFile, setCoverFile] = useState<CoverFile | null>(null);
  const [coverAutoFilled, setCoverAutoFilled] = useState(false);
  const searchRequestRef = useRef(0);
  const sectionScroll = useSectionScrollMemory("afumusic", section);

  const loadTracks = useCallback(async () => {
    setLoadError(false);
    setLoading(true);
    try {
      if (!onBrowse) throw new Error("AfuMusic is not connected to the catalog.");
      const result = await onBrowse();
      setTracks(result);
      setOwnedIds(result.filter((track) => track.isOwned || track.price === 0).map((track) => track.id));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [onBrowse]);

  const loadStudioTracks = useCallback(async () => {
    setLoadError(false);
    setLoading(true);
    try {
      if (!onListStudio) throw new Error("AfuMusic Studio is not connected to your uploads.");
      setStudioTracks(await onListStudio());
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [onListStudio]);

  const syncOffline = useCallback(async () => {
    if (!onListOffline) return;
    try {
      const result = await onListOffline();
      setOfflineTracks(result);
      setCachedIds(result.map((track) => track.id));
      setOwnedIds((ids) => Array.from(new Set([...ids, ...result.map((track) => track.id)])));
    } catch {
      setOfflineTracks([]);
      setCachedIds([]);
    }
  }, [onListOffline]);

  const loadOfflineTracks = useCallback(async () => {
    setLoadError(false);
    setLoading(true);
    try {
      if (!onListOffline) throw new Error("AfuMusic downloads are unavailable.");
      const result = await onListOffline();
      setOfflineTracks(result);
      setCachedIds(result.map((track) => track.id));
      setOwnedIds((ids) => Array.from(new Set([...ids, ...result.map((track) => track.id)])));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [onListOffline]);

  const loadCurrentSection = useCallback(async () => {
    if (section === "studio") return loadStudioTracks();
    if (section === "offline") return loadOfflineTracks();
    return loadTracks();
  }, [loadOfflineTracks, loadStudioTracks, loadTracks, section]);

  useLayoutEffect(() => {
    const next = ["discover", "library", "offline", "studio"].includes(initialSection)
      ? initialSection as MusicSection
      : "discover";
    setSection(Platform.OS === "web" && next === "offline" ? "discover" : next);
  }, [initialSection]);

  useEffect(() => {
    searchRequestRef.current += 1;
    void loadCurrentSection();
    if (section !== "offline") void syncOffline();
  }, [loadCurrentSection, section, syncOffline]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCurrentSection();
      if (section !== "offline") await syncOffline();
    } finally {
      setRefreshing(false);
    }
  }, [loadCurrentSection, section, syncOffline]);

  const filteredTracks = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const source = section === "studio"
      ? studioTracks
      : section === "offline" && onListOffline ? offlineTracks : tracks;
    return source.filter((track) => {
      const matchesGenre = genre === "All" || track.genre === genre;
      const matchesQuery = !normalized ||
        `${track.title} ${track.artist} ${track.genre}`.toLowerCase().includes(normalized);
      const matchesSection =
        section === "library" ? ownedIds.includes(track.id) || track.isOwned :
        section === "offline" ? cachedIds.includes(track.id) :
        true;
      return matchesGenre && matchesQuery && matchesSection;
    });
  }, [cachedIds, genre, offlineTracks, onListOffline, ownedIds, query, section, studioTracks, tracks]);

  // The catalog arrives pre-ranked by the discovery function (momentum, all-time
  // plays, featuring, freshness). The rail keeps that order and only makes sure
  // editorial picks are represented.
  const featuredTracks = useMemo(() => {
    const ranked = tracks.filter((track) => (track.trendingScore ?? 0) > 0 || track.isFeatured);
    const ordered = ranked.length
      ? [...ranked].sort((left, right) => (right.trendingScore ?? 0) - (left.trendingScore ?? 0))
      : [...tracks].sort((left, right) => (right.plays ?? 0) - (left.plays ?? 0));
    return ordered.slice(0, 6);
  }, [tracks]);

  const handleSearch = useCallback(async (value: string) => {
    setQuery(value);
    const requestId = ++searchRequestRef.current;
    if (section !== "discover") return;
    setLoadError(false);
    setLoading(true);
    try {
      const normalized = value.trim();
      const result = normalized
        ? await onSearch?.(normalized)
        : await onBrowse?.();
      if (!result) throw new Error("AfuMusic search is unavailable.");
      if (requestId !== searchRequestRef.current) return;
      setTracks(result);
      setOwnedIds(result.filter((track) => track.isOwned || track.price === 0).map((track) => track.id));
    } catch (error) {
      if (requestId === searchRequestRef.current) setLoadError(true);
    } finally {
      if (requestId === searchRequestRef.current) setLoading(false);
    }
  }, [onBrowse, onSearch, section]);

  const openTrack = useCallback(async (track: AfuMusicTrack) => {
    if (onRequireSignIn) {
      onRequireSignIn();
      return;
    }
    const owned = ownedIds.includes(track.id) || track.isOwned || track.price === 0;
    if (!owned) {
      setPurchaseTrack(track);
      return;
    }
    try {
      const audioUrl = onResolveAudio ? await onResolveAudio(track) : track.audioUrl ?? null;
      if (!audioUrl) {
        showAlert("Playback unavailable", "Audio is not available for this track yet.");
        return;
      }
      const playableQueue = filteredTracks.filter((item) => ownedIds.includes(item.id) || item.isOwned || item.price === 0);
      playMusic(track, audioUrl, playableQueue, onResolveAudio);
    } catch (error) {
      showAlert("Playback unavailable", error);
    }
  }, [filteredTracks, onRequireSignIn, onResolveAudio, ownedIds, playMusic]);

  const playTrack = useCallback(async (track: AfuMusicTrack) => {
    if (onRequireSignIn) {
      onRequireSignIn();
      return;
    }
    try {
      await onPlay?.(track);
      const audioUrl = onResolveAudio ? await onResolveAudio(track) : track.audioUrl ?? null;
      if (!audioUrl) {
        showAlert("Playback unavailable", "Audio is not available for this track yet.");
        return;
      }
      const playableQueue = filteredTracks.filter((item) => ownedIds.includes(item.id) || item.isOwned || item.price === 0);
      playMusic(track, audioUrl, playableQueue, onResolveAudio);
    } catch (error) {
      showAlert("Playback unavailable", error);
    }
  }, [filteredTracks, onPlay, onRequireSignIn, onResolveAudio, playMusic]);

  const handleCache = useCallback(async (track: AfuMusicTrack) => {
    if (onRequireSignIn) {
      onRequireSignIn();
      return;
    }
    try {
      if (cachedIds.includes(track.id)) {
        if (!onRemoveCache) throw new Error("Offline removal is unavailable.");
        await onRemoveCache(track);
        setCachedIds((ids) => ids.filter((id) => id !== track.id));
        setOfflineTracks((current) => current.filter((item) => item.id !== track.id));
        return;
      }
      if (!onCache) throw new Error("Offline saving is unavailable.");
      await onCache(track);
      setCachedIds((ids) => ids.includes(track.id) ? ids : [...ids, track.id]);
      setOfflineTracks((current) => [{ ...track, isCached: true }, ...current.filter((item) => item.id !== track.id)]);
    } catch (error) {
      if (error instanceof Error && error.message === "Offline removal is unavailable.") {
        showAlert("Could not remove offline copy", "Try again in a moment.");
        return;
      }
      showAlert("Could not save offline", "Try again when you have a stronger connection.");
    }
  }, [cachedIds, onCache, onRemoveCache, onRequireSignIn]);

  const handleDeleteUpload = useCallback((track: AfuMusicTrack) => {
    showAlert("Remove this track?", "Listeners will no longer see it in AfuMusic.", [
      { text: "Keep track", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          try {
            if (!onDeleteUpload) throw new Error("Track removal is unavailable.");
            await onDeleteUpload(track);
            setTracks((current) => current.filter((item) => item.id !== track.id));
            setStudioTracks((current) => current.filter((item) => item.id !== track.id));
          } catch (error) {
            showAlert(
              "Could not remove track",
              error instanceof Error ? error.message : "Try again in a moment.",
            );
          }
        },
      },
    ]);
  }, [onDeleteUpload]);

  const confirmPurchase = useCallback(async () => {
    if (!purchaseTrack) return;
    if (purchasing) return;
    const price = Math.max(0, purchaseTrack.price);
    if (price > 0 && typeof acoinBalance === "number" && acoinBalance < price) {
      showAlert(
        "Not enough ACoin",
        `You need ${price} ACoin, but your balance is ${Math.floor(acoinBalance)} ACoin.`,
        [
          { text: "Not now", style: "cancel" },
          ...(onOpenWallet ? [{ text: "Open AfuPay", onPress: onOpenWallet }] : []),
        ],
      );
      return;
    }
    setPurchasing(true);
    try {
      if (!onPurchase) throw new Error("AfuPay purchase is unavailable.");
      const result = await onPurchase(purchaseTrack);
      setOwnedIds((ids) => [...ids, purchaseTrack.id]);
      setTracks((current) => current.map((track) => (
        track.id === purchaseTrack.id ? { ...track, isOwned: true } : track
      )));
      setPurchaseTrack(null);
      showAlert(
        result?.alreadyOwned ? "Already in your library" : "Purchase complete",
        result?.alreadyOwned
          ? `${purchaseTrack.title} was already owned, so no ACoin was charged.`
          : Platform.OS === "web"
            ? `${purchaseTrack.title} is now in your library and ready to play on the web.`
            : `${purchaseTrack.title} is now in your library and available offline.`,
      );
    } catch {
      showAlert("Purchase could not be completed", "Your ACoin balance was not changed. Try again.");
    } finally {
      setPurchasing(false);
    }
  }, [acoinBalance, onOpenWallet, onPurchase, purchaseTrack, purchasing]);

  const closeUpload = useCallback(() => {
    setUploadOpen(false);
    setEditingTrack(null);
    setUploadTitle("");
    setUploadGenre("Ambient");
    setUploadMode("free");
    setUploadPrice("20");
    setUploadFile(null);
    setCoverFile(null);
    setCoverAutoFilled(false);
  }, []);

  const openCreateUpload = useCallback(() => {
    setEditingTrack(null);
    setUploadTitle("");
    setUploadGenre("Ambient");
    setUploadMode("free");
    setUploadPrice("20");
    setUploadFile(null);
    setCoverFile(null);
    setCoverAutoFilled(false);
    setUploadOpen(true);
  }, []);

  const openEditUpload = useCallback((track: AfuMusicTrack) => {
    setEditingTrack(track);
    setUploadTitle(track.title);
    setUploadGenre(track.genre || "Ambient");
    setUploadMode(track.price > 0 ? "paid" : "free");
    setUploadPrice(String(track.price || 20));
    setUploadFile(null);
    setCoverFile(null);
    setCoverAutoFilled(false);
    setUploadOpen(true);
  }, []);

  const pickAudio = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "audio/*",
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      setUploadFile(file);
      const titleFromFile = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
      if (!editingTrack || !uploadTitle.trim()) setUploadTitle(titleFromFile || file.name);

      // Reuse the artwork already embedded in the audio file.
      if (!coverFile && !editingTrack?.coverUrl) {
        const artwork = await extractEmbeddedArtwork({
          uri: file.uri,
          fileSize: file.size,
          file: (file as { file?: unknown }).file,
        });
        if (artwork) {
          setCoverFile(artwork);
          setCoverAutoFilled(true);
        }
      }
    } catch (error) {
      showAlert("Could not choose audio", error);
    }
  }, [coverFile, editingTrack, uploadTitle]);

  const pickCover = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled) {
        setCoverFile(result.assets[0]);
        setCoverAutoFilled(false);
      }
    } catch (error) {
      showAlert("Could not choose cover art", error);
    }
  }, []);

  const submitUpload = useCallback(async () => {
    if (uploading) return;
    if (!uploadTitle.trim() || (!editingTrack && !uploadFile)) {
      showAlert(
        editingTrack ? "Add a track title" : "Add a title and audio",
        editingTrack
          ? "Enter a title before saving your changes."
          : "Choose the track you want to publish before continuing.",
      );
      return;
    }

    const price = uploadMode === "free" ? 0 : Number(uploadPrice);
    if (uploadMode === "paid" && (!Number.isInteger(price) || price < 1 || price > 100000)) {
      showAlert("Check the ACoin price", "Enter a whole-number price from 1 to 100,000 ACoin.");
      return;
    }
    const keepingCurrentPrice = !!editingTrack && price === editingTrack.price;
    if (price > 0 && !canMonetize && !keepingCurrentPrice) {
      showAlert("Verified creator access required", "An active Standard or Pro plan, or an existing verified badge, is required to sell music.", [
        { text: "Not now", style: "cancel" },
        ...(onOpenPlans ? [{ text: "View plans", onPress: onOpenPlans }] : []),
      ]);
      return;
    }

    setUploading(true);
    try {
      const payload: MusicTrackInput = {
        title: uploadTitle.trim(),
        genre: uploadGenre,
        price,
        ...(uploadFile ? {
          fileUri: uploadFile.uri,
          fileName: uploadFile.name,
          mimeType: uploadFile.mimeType ?? undefined,
          fileSize: uploadFile.size ?? undefined,
        } : {}),
        ...(coverFile ? {
          coverFileUri: coverFile.uri,
          coverFileName: coverFile.fileName ?? undefined,
          coverMimeType: coverFile.mimeType ?? undefined,
          coverFileSize: coverFile.fileSize ?? undefined,
        } : {}),
      };

      if (editingTrack) {
        if (!onUpdateUpload) throw new Error("Track editing is unavailable.");
        const result = await onUpdateUpload(editingTrack, payload);
        const savedTrack = {
          ...result,
          artist: result.artist || "You",
          handle: result.handle || "@you",
        };
        setTracks((current) => current.map((track) => track.id === savedTrack.id ? savedTrack : track));
        setStudioTracks((current) => current.map((track) => track.id === savedTrack.id ? savedTrack : track));
        const hadOfflineCopy = cachedIds.includes(savedTrack.id);
        if (uploadFile && hadOfflineCopy) {
          setCachedIds((ids) => ids.filter((id) => id !== savedTrack.id));
          setOfflineTracks((current) => current.filter((track) => track.id !== savedTrack.id));
        }
        closeUpload();
        showAlert(
          "Track updated",
          `${savedTrack.title} was updated in your catalog.${uploadFile && hadOfflineCopy ? " Download the new audio again for offline listening." : ""}`,
        );
      } else {
        if (!onUpload || !uploadFile) throw new Error("Choose an audio file before publishing.");
        const result = await onUpload({
          ...payload,
          fileUri: uploadFile.uri,
          fileName: uploadFile.name,
        });
        const publishedTrack = {
          ...result,
          artist: result.artist || "You",
          handle: result.handle || "@you",
        };
        setTracks((current) => [publishedTrack, ...current]);
        setStudioTracks((current) => [publishedTrack, ...current.filter((item) => item.id !== publishedTrack.id)]);
        closeUpload();
        showAlert("Published to AfuMusic", "Your track is ready for listeners.");
      }
    } catch (error) {
      showAlert(editingTrack ? "Could not update track" : "Upload failed", error);
    } finally {
      setUploading(false);
    }
  }, [
    canMonetize,
    cachedIds,
    closeUpload,
    coverFile,
    editingTrack,
    onOpenPlans,
    onUpdateUpload,
    onUpload,
    uploadFile,
    uploadGenre,
    uploadMode,
    uploadPrice,
    uploadTitle,
    uploading,
  ]);

  const renderTrack = useCallback(({ item }: { item: AfuMusicTrack }) => (
    <TrackRow
      track={item}
      owned={ownedIds.includes(item.id) || item.isOwned || item.price === 0}
      cached={cachedIds.includes(item.id)}
      managed={section === "studio"}
      onOpen={() => { void openTrack(item); }}
      onPlay={() => { void playTrack(item); }}
      onCache={() => handleCache(item)}
      canCache={Platform.OS !== "web"}
      onEdit={() => openEditUpload(item)}
      onDelete={() => handleDeleteUpload(item)}
    />
  ), [cachedIds, handleCache, handleDeleteUpload, openEditUpload, openTrack, ownedIds, playTrack, section]);

  const sectionTitle = section === "discover" ? "Discover" :
    section === "library" ? "Your library" :
    section === "offline" ? "Downloads" : "Your tracks";

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        <View style={styles.topBarStart}>
          <GlassBackButton onPress={handleBack} accessibilityLabel="Go back" />
          <View style={[styles.coinBadge, { backgroundColor: colors.inputBg }]}>
            <Ionicons name="flash" size={13} color={GOLD} />
            <Text style={[styles.coinText, { color: colors.text }]}>
              {typeof acoinBalance === "number" ? `${Math.floor(acoinBalance)} AC` : "ACoin"}
            </Text>
          </View>
        </View>
      </View>
      <ScrollView
        ref={sectionScroll.scrollRef}
        onScroll={sectionScroll.onScroll}
        scrollEventThrottle={16}
        style={styles.pageScroll}
        contentContainerStyle={styles.pageContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={accent} />}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >

      <View style={[styles.searchWrap, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={handleSearch}
          placeholder="Search tracks, artists, sounds"
          placeholderTextColor={colors.textMuted}
          style={[styles.searchInput, { color: colors.text }]}
          returnKeyType="search"
          accessibilityLabel="Search AfuMusic"
        />
        {query ? <Pressable onPress={() => handleSearch("")} hitSlop={8}><Ionicons name="close-circle" size={18} color={colors.textMuted} /></Pressable> : null}
      </View>

      {section === "discover" && !query && featuredTracks.length > 0 ? (
        <View style={styles.featuredBlock}>
          <View style={styles.featuredHeader}>
            <View>
              <Text style={[styles.featuredTitle, { color: colors.text }]}>Featured tracks</Text>
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.featuredRail}>
            {featuredTracks.map((track) => (
              <Pressable key={track.id} onPress={() => { void openTrack(track); }} style={({ pressed }) => [styles.featuredCard, pressed && styles.pressed]}>
                <TrackArt track={track} size={78} radius={6} />
                <Text style={[styles.featuredCardTitle, { color: colors.text }]} numberOfLines={1}>{track.title}</Text>
                <Text style={[styles.featuredCardArtist, { color: colors.textMuted }]} numberOfLines={1}>{track.artist}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.contentHeader}>
        <View>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>{sectionTitle}</Text>
          {section === "studio" ? (
            <Text style={[styles.studioSummary, { color: colors.textMuted }]}>
              {studioTracks.length} {studioTracks.length === 1 ? "release" : "releases"} in your catalog
            </Text>
          ) : null}
        </View>
        {section === "studio" ? (
          <Pressable
            onPress={openCreateUpload}
            style={({ pressed }) => [styles.addButton, pressed && styles.addButtonPressed]}
          >
            <Ionicons name="add" size={19} color={PAPER} />
            <Text style={styles.addButtonText}>Publish</Text>
          </Pressable>
        ) : null}
      </View>

      {section === "discover" && !query ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.genreRail}>
          {GENRES.map((item) => (
            <Pressable key={item} onPress={() => setGenre(item)} style={[styles.genreChip, { backgroundColor: genre === item ? accent : colors.inputBg, borderColor: genre === item ? accent : colors.border }]}>
              <Text style={[styles.genreText, { color: genre === item ? "#FFFFFF" : colors.text }]}>{item}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}


      {onRequireSignIn && section !== "discover" ? (
        <EmptyState
          icon="lock-closed-outline"
          title={t("music.guest_title")}
          message={t("music.guest_body")}
          action={{ label: t("music.guest_cta"), onPress: onRequireSignIn }}
        />
      ) : loading ? (
        <View style={styles.loadingState}>
          <ActivityIndicator size="small" color={accent} />
          <Text style={[styles.loadingLabel, { color: colors.textMuted }]}>Loading your music</Text>
        </View>
      ) : loadError ? (
        <EmptyState icon="cloud-offline-outline" title="The signal slipped" message="We couldn't load your listening space." action={{ label: "Try again", onPress: loadCurrentSection }} />
      ) : filteredTracks.length === 0 ? (
        <EmptyState
          icon={section === "offline" ? "cloud-download-outline" : section === "studio" ? "mic-outline" : "albums-outline"}
          title={section === "offline" ? "Nothing saved offline" : section === "library" ? "Your library is waiting" : section === "studio" ? "Your studio is ready" : "No tracks found"}
          message={section === "offline" ? "Save purchased tracks here for flights, commutes, and quiet corners." : section === "library" ? "Unlock a track to make it part of your private collection." : section === "studio" ? "Tracks you publish will appear here. Choose an audio file to release your first track." : "Try another search or publish your first track."}
          action={section === "studio" ? { label: "Publish a track", onPress: openCreateUpload } : undefined}
        />
      ) : (
        <View style={styles.trackList}>
          {filteredTracks.map((track) => (
            <React.Fragment key={track.id}>{renderTrack({ item: track })}</React.Fragment>
          ))}
        </View>
      )}
      </ScrollView>

      <Modal visible={!!purchaseTrack} animationType="slide" transparent onRequestClose={() => setPurchaseTrack(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.purchaseSheet, { backgroundColor: colors.surface }]}>
            {purchaseTrack ? <TrackArt track={purchaseTrack} size={78} radius={6} /> : null}
            <Text style={styles.purchaseKicker}>UNLOCK THIS TRACK</Text>
            <Text style={[styles.purchaseTitle, { color: colors.text }]}>{purchaseTrack?.title}</Text>
            <Text style={[styles.purchaseArtist, { color: colors.textMuted }]}>{purchaseTrack?.artist} · {purchaseTrack?.genre}</Text>
            <View style={styles.purchaseRule} />
            <View style={styles.purchaseRow}><Text style={[styles.purchaseLabel, { color: colors.textMuted }]}>One-time access</Text><Text style={[styles.purchaseValue, { color: colors.text }]}>{purchaseTrack?.price} ACoin</Text></View>
            <View style={styles.purchaseRow}><Text style={[styles.purchaseLabel, { color: colors.textMuted }]}>Offline listening</Text><Ionicons name="checkmark-circle" size={19} color={"#6C66D6"} /></View>
            {typeof acoinBalance === "number" ? (
              <View style={styles.balanceRow}>
                <Text style={[styles.purchaseLabel, { color: colors.textMuted }]}>Your balance</Text>
                <Text style={[styles.purchaseValue, { color: colors.text }, acoinBalance < (purchaseTrack?.price ?? 0) && styles.insufficientValue]}>{Math.floor(acoinBalance)} ACoin</Text>
              </View>
            ) : null}
            {typeof acoinBalance === "number" && acoinBalance < (purchaseTrack?.price ?? 0) ? (
              <Text style={styles.insufficientText}>Top up in AfuPay to unlock this track.</Text>
            ) : null}
            <Pressable
              onPress={confirmPurchase}
              disabled={purchasing || (typeof acoinBalance === "number" && acoinBalance < (purchaseTrack?.price ?? 0))}
              style={({ pressed }) => [
                styles.purchaseButton,
                (purchasing || (typeof acoinBalance === "number" && acoinBalance < (purchaseTrack?.price ?? 0))) && styles.purchaseButtonDisabled,
                pressed && styles.purchaseButtonPressed,
              ]}
            >
              {purchasing ? <ActivityIndicator color={PAPER} /> : <><Ionicons name="flash" size={16} color={PAPER} /><Text style={styles.purchaseButtonText}>Unlock for {purchaseTrack?.price} AC</Text></>}
            </Pressable>
            <Pressable onPress={() => setPurchaseTrack(null)} style={styles.cancelButton}><Text style={[styles.cancelText, { color: colors.text }]}>Not now</Text></Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={uploadOpen} animationType="slide" transparent onRequestClose={() => { if (!uploading) closeUpload(); }}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.modalBackdrop}>
          <View style={[styles.uploadSheet, { backgroundColor: colors.surface }]}>
            <ScrollView
              style={styles.uploadFormScroll}
              contentContainerStyle={styles.uploadFormContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
            <View style={styles.uploadHeader}><View><Text style={styles.purchaseKicker}>CREATOR STUDIO</Text><Text style={[styles.purchaseTitle, { color: colors.text }]}>{editingTrack ? "Edit track" : "Publish a track"}</Text></View><Pressable onPress={closeUpload} hitSlop={10} disabled={uploading} accessibilityLabel="Close track editor"><Ionicons name="close" size={23} color={colors.text} /></Pressable></View>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Track title</Text>
            <TextInput value={uploadTitle} onChangeText={setUploadTitle} editable={!uploading} placeholder="Give it a name" placeholderTextColor={colors.textMuted} style={[styles.formInput, { color: colors.text, backgroundColor: colors.inputBg, borderColor: colors.border }]} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Genre</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.formGenreRail}>
              {Array.from(new Set([...GENRES.slice(1), ...(editingTrack?.genre ? [editingTrack.genre] : [])])).map((item) => <Pressable key={item} disabled={uploading} onPress={() => setUploadGenre(item)} style={[styles.formGenreChip, uploadGenre === item && styles.formGenreChipActive]}><Text style={[styles.formGenreText, uploadGenre === item && styles.formGenreTextActive]}>{item}</Text></Pressable>)}
            </ScrollView>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Availability</Text>
            <View style={[styles.uploadModeRow, { borderColor: colors.border }]}>
              <Pressable disabled={uploading} onPress={() => setUploadMode("free")} style={[styles.uploadModeOption, uploadMode === "free" && { backgroundColor: accent }]}>
                <Text style={[styles.uploadModeTitle, { color: uploadMode === "free" ? PAPER : colors.text }]}>Free</Text>
                <Text style={[styles.uploadModeHint, { color: uploadMode === "free" ? PAPER : colors.textMuted }]}>Anyone can listen</Text>
              </Pressable>
              <Pressable disabled={uploading} onPress={() => setUploadMode("paid")} style={[styles.uploadModeOption, uploadMode === "paid" && { backgroundColor: accent }]}>
                <Text style={[styles.uploadModeTitle, { color: uploadMode === "paid" ? PAPER : colors.text }]}>Paid</Text>
                <Text style={[styles.uploadModeHint, { color: uploadMode === "paid" ? PAPER : colors.textMuted }]}>Unlock with ACoin</Text>
              </Pressable>
            </View>
            {uploadMode === "paid" ? <>
              <Text style={[styles.fieldLabel, { color: colors.text }]}>Price</Text>
              <View style={[styles.priceInput, { backgroundColor: colors.inputBg, borderColor: colors.border }]}><Ionicons name="flash" size={15} color={GOLD} /><TextInput value={uploadPrice} editable={!uploading} onChangeText={setUploadPrice} keyboardType="number-pad" keyboardAppearance={isDark ? "dark" : "light"} style={[styles.priceTextInput, { color: colors.text }]} /><Text style={[styles.acoinSuffix, { color: colors.textMuted }]}>ACoin</Text></View>
              {!canMonetize ? <Text style={[styles.uploadEligibility, { color: colors.textMuted }]}>Paid uploads require an active Standard or Pro plan, or a verified badge.</Text> : null}
            </> : null}
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Cover art</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={coverFile ? "Change selected cover art" : "Choose cover art"}
              disabled={uploading}
              onPress={() => void pickCover()}
              style={({ pressed }) => [styles.coverPicker, { backgroundColor: colors.inputBg, borderColor: colors.border }, pressed && styles.pressed]}
            >
              <View style={[styles.coverPreview, { backgroundColor: colors.background }]}>
                {coverFile?.uri || editingTrack?.coverUrl ? (
                  <Image source={{ uri: coverFile?.uri || editingTrack?.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <Ionicons name="image-outline" size={21} color={colors.textMuted} />
                )}
              </View>
              <View style={styles.filePickerCopy}>
                <Text style={[styles.filePickerTitle, { color: colors.text }]} numberOfLines={1}>
                  {coverAutoFilled ? "Cover art" : coverFile?.fileName || (editingTrack?.coverUrl ? "Current cover art" : "Add cover art")}
                </Text>
                <Text style={[styles.filePickerSub, { color: colors.textMuted }]}>
                  {coverAutoFilled ? "Artwork found in your audio · tap to change" : "Optional · square JPEG, PNG or WebP"}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
            </Pressable>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Audio file</Text>
            <Pressable disabled={uploading} onPress={() => void pickAudio()} style={({ pressed }) => [styles.filePicker, { backgroundColor: colors.inputBg, borderColor: colors.border }, pressed && styles.pressed]}>
              <Ionicons name={uploadFile ? "checkmark-circle" : "cloud-upload-outline"} size={22} color={uploadFile ? "#6C66D6" : CORAL} />
              <View style={styles.filePickerCopy}><Text style={[styles.filePickerTitle, { color: colors.text }]}>{uploadFile ? uploadFile.name : editingTrack ? "Replace audio (optional)" : "Choose an audio file"}</Text><Text style={[styles.filePickerSub, { color: colors.textMuted }]}>{uploadFile ? "New audio ready" : editingTrack ? "Current audio stays unless replaced" : "MP3, M4A, or WAV"}</Text></View>
              <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
            </Pressable>
            <Pressable onPress={() => void submitUpload()} disabled={uploading} style={({ pressed }) => [styles.publishButton, pressed && styles.purchaseButtonPressed]}>{uploading ? <ActivityIndicator color={PAPER} /> : <><Ionicons name={editingTrack ? "checkmark-circle-outline" : "arrow-up-circle-outline"} size={18} color={PAPER} /><Text style={styles.purchaseButtonText}>{editingTrack ? "Save changes" : `Publish ${uploadMode === "free" ? "free track" : "paid track"}`}</Text></>}</Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, width: "100%" },
  pageScroll: { flex: 1, width: "100%" },
  pageContent: { paddingBottom: 24, width: "100%", maxWidth: 1120, alignSelf: "center" },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 15, paddingBottom: 14 },
  topBarStart: { flexDirection: "row", alignItems: "center", gap: 8 },
  backButton: { minWidth: 66, height: 34, paddingHorizontal: 10, borderRadius: 17, borderWidth: 0.5, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  backLabel: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  coinBadge: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 4, marginTop: 2 },
  coinText: { color: INK, fontFamily: "Inter_700Bold", fontSize: 12 },
  searchWrap: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 20, height: 46, paddingHorizontal: 12, borderRadius: 4, backgroundColor: PAPER, borderWidth: 1, borderColor: "#E9DED2" },
  searchInput: { flex: 1, color: INK, fontFamily: "Inter_500Medium", fontSize: 13 },
  pressed: { opacity: 0.72 },
  loadingState: { alignItems: "center", justifyContent: "center", paddingVertical: 42, gap: 12 },
  loadingLabel: { fontFamily: "Inter_500Medium", fontSize: 12 },
  contentHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, marginTop: 24, marginBottom: 12 },
  sectionTitle: { color: INK, fontFamily: "Inter_700Bold", fontSize: 25, letterSpacing: -0.8 },
  studioSummary: { fontFamily: "Inter_500Medium", fontSize: 11, marginTop: 4 },
  featuredBlock: { marginTop: 20 },
  featuredHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingHorizontal: 20, marginBottom: 10 },
  featuredTitle: { color: INK, fontFamily: "Inter_700Bold", fontSize: 18, letterSpacing: -0.4 },
  featuredRail: { paddingHorizontal: 20, gap: 12 },
  featuredCard: { width: 124, paddingBottom: 8 },
  featuredCardTitle: { color: INK, fontFamily: "Inter_700Bold", fontSize: 11, marginTop: 8 },
  featuredCardArtist: { color: MUTED, fontFamily: "Inter_500Medium", fontSize: 10, marginTop: 3 },
  addButton: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: CORAL, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 12 },
  addButtonPressed: { backgroundColor: INK },
  addButtonText: { color: PAPER, fontFamily: "Inter_700Bold", fontSize: 11 },
  genreRail: { paddingHorizontal: 20, gap: 8, paddingBottom: 6 },
  genreChip: { borderWidth: 1, borderColor: "#E2D8CE", borderRadius: 4, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: PAPER },
  genreChipActive: { borderColor: INK, backgroundColor: INK },
  genreText: { color: MUTED, fontFamily: "Inter_700Bold", fontSize: 10 },
  genreTextActive: { color: PAPER },
  trackList: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 28 },
  trackRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 88, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#E8DED4" },
  trackRowPressed: { opacity: 0.7, transform: [{ translateX: 2 }] },
  trackArt: { overflow: "hidden", alignItems: "center", justifyContent: "center" },
  artInitials: { color: "#FFFFFF", fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  trackCopy: { flex: 1, minWidth: 0, gap: 3 },
  trackTitle: { color: INK, fontFamily: "Inter_700Bold", fontSize: 14 },
  trackArtist: { color: "#645C55", fontFamily: "Inter_500Medium", fontSize: 11 },
  trackMeta: { color: MUTED, fontFamily: "Inter_500Medium", fontSize: 10 },
  rowActions: { flexDirection: "row", alignItems: "center", gap: 9 },
  managedActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  removeTrackButton: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  miniPlay: { width: 27, height: 27, borderRadius: 14, backgroundColor: CORAL, alignItems: "center", justifyContent: "center" },
  miniPlayPressed: { backgroundColor: INK, transform: [{ scale: 0.9 }] },
  priceText: { color: "#6C66D6", fontFamily: "Inter_700Bold", fontSize: 10 },

  emptyState: { alignItems: "center", paddingHorizontal: 45, paddingTop: 55 },
  emptyIcon: { width: 55, height: 55, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: "#F5D8D0", marginBottom: 15 },
  emptyTitle: { color: INK, fontFamily: "Inter_700Bold", fontSize: 18, textAlign: "center" },
  emptyMessage: { color: MUTED, fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 7, maxWidth: 280 },
  outlineButton: { borderWidth: 1, borderColor: CORAL, borderRadius: 4, paddingHorizontal: 14, paddingVertical: 10, marginTop: 18 },
  outlineButtonText: { color: "#6C66D6", fontFamily: "Inter_700Bold", fontSize: 11 },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(25,23,47,0.42)" },
  purchaseSheet: { alignItems: "center", backgroundColor: CANVAS, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 23, paddingTop: 24, paddingBottom: 30 },
  purchaseKicker: { color: "#6C66D6", fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 1.45, marginTop: 15 },
  purchaseTitle: { color: INK, fontFamily: "Inter_700Bold", fontSize: 24, textAlign: "center", marginTop: 5, letterSpacing: -0.5 },
  purchaseArtist: { color: MUTED, fontFamily: "Inter_500Medium", fontSize: 12, marginTop: 4 },
  purchaseRule: { alignSelf: "stretch", height: 1, backgroundColor: "#E4D9CF", marginVertical: 19 },
  purchaseRow: { alignSelf: "stretch", flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  purchaseLabel: { color: "#645C55", fontFamily: "Inter_600SemiBold", fontSize: 12 },
  purchaseValue: { color: INK, fontFamily: "Inter_700Bold", fontSize: 13 },
  balanceRow: { alignSelf: "stretch", flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  insufficientValue: { color: "#6C66D6" },
  insufficientText: { alignSelf: "stretch", color: CORAL, fontFamily: "Inter_600SemiBold", fontSize: 11, marginBottom: 8 },
  purchaseButton: { height: 49, alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: COBALT, borderRadius: 15, marginTop: 7 },
  purchaseButtonDisabled: { backgroundColor: "#B9B2AA" },
  purchaseButtonPressed: { backgroundColor: INK, transform: [{ scale: 0.985 }] },
  purchaseButtonText: { color: PAPER, fontFamily: "Inter_700Bold", fontSize: 13 },
  cancelButton: { padding: 14 },
  cancelText: { color: MUTED, fontFamily: "Inter_600SemiBold", fontSize: 12 },
  playerSheet: { flex: 1, alignItems: "center", backgroundColor: CANVAS, paddingHorizontal: 22, paddingTop: 10 },
  sheetHeader: { width: "100%", flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 30 },
  sheetEyebrow: { color: CORAL, fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 1.5 },
  playerTitle: { color: INK, fontFamily: "Inter_700Bold", fontSize: 24, marginTop: 24, textAlign: "center" },
  playerArtist: { color: MUTED, fontFamily: "Inter_500Medium", fontSize: 12, marginTop: 5, marginBottom: 24 },
  playerUnavailable: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: INK, borderRadius: 22, paddingVertical: 14, paddingHorizontal: 18 },
  playerUnavailableText: { color: "#D0CADC", fontFamily: "Inter_500Medium", fontSize: 11, textAlign: "center", flex: 1 },
  playerNote: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 21 },
  playerNoteText: { color: MUTED, fontFamily: "Inter_600SemiBold", fontSize: 10 },
  uploadSheet: { backgroundColor: CANVAS, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 21, paddingTop: 24, paddingBottom: 27, maxHeight: "92%" },
  uploadFormScroll: { flexShrink: 1 },
  uploadFormContent: { paddingBottom: 4 },
  coverPicker: { flexDirection: "row", alignItems: "center", gap: 11, borderWidth: 1, borderStyle: "dashed", borderRadius: 15, padding: 10, marginTop: 2 },
  coverPreview: { width: 56, height: 56, borderRadius: 10, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  uploadHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 18 },
  fieldLabel: { color: INK, fontFamily: "Inter_700Bold", fontSize: 11, marginBottom: 7, marginTop: 10 },
  formInput: { height: 44, borderRadius: 13, borderWidth: 1, borderColor: "#E2D8CE", backgroundColor: PAPER, paddingHorizontal: 13, color: INK, fontFamily: "Inter_500Medium", fontSize: 13 },
  uploadModeRow: { flexDirection: "row", borderWidth: 1, borderRadius: 4, overflow: "hidden" },
  uploadModeOption: { flex: 1, paddingVertical: 10, paddingHorizontal: 12 },
  uploadModeTitle: { fontFamily: "Inter_700Bold", fontSize: 12 },
  uploadModeHint: { fontFamily: "Inter_500Medium", fontSize: 10, marginTop: 3 },
  uploadEligibility: { fontFamily: "Inter_500Medium", fontSize: 11, marginTop: 7 },
  formGenreRail: { gap: 7, paddingBottom: 3 },
  formGenreChip: { borderWidth: 1, borderColor: "#E2D8CE", backgroundColor: PAPER, borderRadius: 13, paddingHorizontal: 11, paddingVertical: 8 },
  formGenreChipActive: { borderColor: INK, backgroundColor: INK },
  formGenreText: { color: MUTED, fontFamily: "Inter_600SemiBold", fontSize: 10 },
  formGenreTextActive: { color: PAPER },
  priceInput: { flexDirection: "row", alignItems: "center", height: 44, borderRadius: 13, borderWidth: 1, borderColor: "#E2D8CE", backgroundColor: PAPER, paddingHorizontal: 13 },
  priceTextInput: { flex: 1, color: INK, fontFamily: "Inter_700Bold", fontSize: 13, marginLeft: 7 },
  acoinSuffix: { color: MUTED, fontFamily: "Inter_600SemiBold", fontSize: 11 },
  filePicker: { flexDirection: "row", alignItems: "center", gap: 11, borderWidth: 1, borderStyle: "dashed", borderColor: "#D6C7B9", borderRadius: 15, backgroundColor: PAPER, padding: 13, marginTop: 17 },
  filePickerCopy: { flex: 1 },
  filePickerTitle: { color: INK, fontFamily: "Inter_700Bold", fontSize: 12 },
  filePickerSub: { color: MUTED, fontFamily: "Inter_500Medium", fontSize: 10, marginTop: 3 },
  publishButton: { height: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: CORAL, borderRadius: 15, marginTop: 17 },
});