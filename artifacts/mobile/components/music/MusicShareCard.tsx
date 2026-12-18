import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { showAlert } from "@/lib/alert";
import { getMusicPlaybackUri, getMusicTracksByIds } from "@/lib/afuMusic";
import { useGlobalMusicPlayer, useMusicPlayback } from "@/components/GlobalMusicPlayer";
import { OptimizedImage as Image } from "@/components/ui/OptimizedImage";
import type { AfuMusicTrack } from "@/modules/afumusic";

// Shared references (chat bubbles, feed cards, profile cards) point at a track
// id. One in-memory cache keeps a feed full of the same song from re-fetching.
const trackCache = new Map<string, AfuMusicTrack>();

export function cacheMusicTrackRef(track: AfuMusicTrack) {
  if (track?.id) trackCache.set(track.id, track);
}

export function useMusicTrackRef(trackId?: string | null) {
  const [track, setTrack] = useState<AfuMusicTrack | null>(() => (trackId ? trackCache.get(trackId) ?? null : null));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (!trackId) {
      setTrack(null);
      return;
    }
    const cached = trackCache.get(trackId);
    if (cached) {
      setTrack(cached);
      return;
    }
    setLoading(true);
    getMusicTracksByIds([trackId])
      .then(([found]) => {
        if (found) trackCache.set(found.id, found);
        if (active) setTrack(found ?? null);
      })
      .catch(() => {
        if (active) setTrack(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trackId]);

  return { track, loading };
}

function formatPlays(value?: number) {
  const plays = Math.max(0, Math.floor(value ?? 0));
  if (plays >= 1_000_000) return `${(plays / 1_000_000).toFixed(plays >= 10_000_000 ? 0 : 1)}M plays`;
  if (plays >= 1_000) return `${(plays / 1_000).toFixed(plays >= 10_000 ? 0 : 1)}k plays`;
  return `${plays} ${plays === 1 ? "play" : "plays"}`;
}

type Props = {
  trackId?: string | null;
  /** Overrides the fetched track (used by the profile favorite card). */
  track?: AfuMusicTrack | null;
  label?: string;
  compact?: boolean;
  tone?: "surface" | "incoming" | "outgoing" | "plain";
  onOpen?: () => void;
};

/**
 * The one card used wherever a track is referenced: chat messages, feed posts,
 * post detail and the profile favorite. It plays through the global player and
 * keeps its own play/pause state in sync with it.
 */
export function MusicShareCard({ trackId, track: provided, label, compact = false, tone = "surface", onOpen }: Props) {
  const { colors, accent } = useTheme();
  const { playMusic, activeMusic } = useGlobalMusicPlayer();
  const { playback, togglePlayback } = useMusicPlayback();
  const fetched = useMusicTrackRef(provided ? undefined : trackId);
  const track = provided ?? fetched.track;
  const loading = provided ? false : fetched.loading;
  const [starting, setStarting] = useState(false);

  const isActive = Boolean(track && activeMusic?.track.id === track.id);
  const isPlaying = isActive && playback.playing;

  const onPlay = useCallback(async () => {
    if (!track) return;
    if (isActive) {
      togglePlayback();
      return;
    }
    setStarting(true);
    try {
      const uri = await getMusicPlaybackUri(track);
      if (!uri) throw new Error("This track is not available for playback yet.");
      cacheMusicTrackRef(track);
      playMusic(track, uri, [track], getMusicPlaybackUri);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.toLowerCase().includes("purchase")) {
        showAlert("Buy this song", "The artist sells this track. Unlock it in AfuMusic to listen.");
      } else {
        showAlert("Playback unavailable", error);
      }
    } finally {
      setStarting(false);
    }
  }, [isActive, playMusic, togglePlayback, track]);

  const background = tone === "outgoing"
    ? "rgba(255,255,255,0.16)"
    : tone === "incoming"
      ? colors.backgroundTertiary
      : tone === "plain"
        ? "transparent"
        : colors.inputBg;

  if (!trackId && !provided) return null;

  return (
    // A View (not a Pressable) so the play control below is never a nested
    // button on web; the open action lives on its own sibling area.
    <View style={[styles.card, { backgroundColor: background }, compact && styles.cardCompact]}>
      <Pressable
        onPress={onOpen}
        disabled={!onOpen}
        accessibilityRole={onOpen ? "button" : undefined}
        style={[styles.openArea, compact && styles.openAreaCompact]}
      >
        <View style={[styles.artWrap, { backgroundColor: track?.coverColor || accent }]}>
          {track?.coverUrl ? (
            <Image source={{ uri: track.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
          ) : (
            <Ionicons name="musical-notes" size={compact ? 16 : 20} color={track?.accentColor || "#FFFFFF"} />
          )}
        </View>

        <View style={styles.copy}>
          {label ? (
            <Text numberOfLines={1} style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
          ) : null}
          {loading && !track ? (
            <ActivityIndicator size="small" color={accent} style={styles.loader} />
          ) : (
            <>
              <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>
                {track?.title ?? "Song unavailable"}
              </Text>
              <Text numberOfLines={1} style={[styles.meta, { color: colors.textMuted }]}>
                {track ? `${track.artist}${compact ? "" : ` · ${formatPlays(track.plays)}`}` : "This song was removed"}
              </Text>
            </>
          )}
        </View>
      </Pressable>

      {track ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          onPress={() => {
            void onPlay();
          }}
          hitSlop={8}
          style={({ pressed }) => [styles.playButton, { backgroundColor: accent }, pressed && styles.pressed]}
        >
          {starting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name={isPlaying ? "pause" : "play"} size={compact ? 14 : 16} color="#FFFFFF" />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 9,
    minWidth: 220,
  },
  cardCompact: {
    minWidth: 0,
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 8,
    gap: 9,
  },
  openArea: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  openAreaCompact: { gap: 9 },
  artWrap: {
    width: 44,
    height: 44,
    borderRadius: 8,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, minWidth: 0 },
  label: { fontSize: 10, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase", marginBottom: 1 },
  loader: { alignSelf: "flex-start" },
  title: { fontSize: 13.5, fontWeight: "700" },
  meta: { fontSize: 11.5, marginTop: 1 },
  playButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.85 },
});
