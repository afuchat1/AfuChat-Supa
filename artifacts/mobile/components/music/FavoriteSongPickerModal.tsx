import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/hooks/useTheme";
import { showAlert, showToast } from "@/lib/alert";
import {
  listCreatorMusicTracks,
  listMusicTracks,
  setFavoriteMusicTrack,
} from "@/lib/afuMusic";
import { OptimizedImage as Image } from "@/components/ui/OptimizedImage";
import type { AfuMusicTrack } from "@/modules/afumusic";

type Props = {
  visible: boolean;
  currentTrackId?: string | null;
  onClose: () => void;
  onSaved: (track: AfuMusicTrack | null) => void;
};

/**
 * Picks the track shown as the profile's favorite song. Only music the owner
 * can play is offered (free tracks, their own uploads, and purchases).
 */
export function FavoriteSongPickerModal({ visible, currentTrackId, onClose, onSaved }: Props) {
  const { colors, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const [tracks, setTracks] = useState<AfuMusicTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true);
    Promise.all([listMusicTracks(60), listCreatorMusicTracks().catch(() => [] as AfuMusicTrack[])])
      .then(([discover, own]) => {
        if (!active) return;
        const merged = new Map<string, AfuMusicTrack>();
        [...own, ...discover].forEach((track) => {
          if (!merged.has(track.id)) merged.set(track.id, track);
        });
        setTracks([...merged.values()].filter((track) => track.isOwned || track.price === 0));
      })
      .catch((error) => {
        if (active) showAlert("Could not load your music", error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [visible]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return tracks;
    return tracks.filter((track) =>
      `${track.title} ${track.artist} ${track.genre}`.toLowerCase().includes(normalized),
    );
  }, [query, tracks]);

  const choose = useCallback(async (track: AfuMusicTrack | null) => {
    setSavingId(track?.id ?? "none");
    try {
      await setFavoriteMusicTrack(track?.id ?? null);
      onSaved(track);
      showToast(track ? "Favorite song updated" : "Favorite song removed");
      onClose();
    } catch (error) {
      showAlert("Could not update your favorite song", error);
    } finally {
      setSavingId(null);
    }
  }, [onClose, onSaved]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close favorite picker" />
      <View style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
        <View style={styles.headingRow}>
          <Text style={[styles.heading, { color: colors.text }]}>Favorite song</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
        </View>
        <Text style={[styles.subheading, { color: colors.textMuted }]}>
          Your profile shows this track to everyone, and they can listen straight from it.
        </Text>

        <View style={[styles.search, { backgroundColor: colors.inputBg }]}>
          <Ionicons name="search" size={16} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search your music"
            placeholderTextColor={colors.textMuted}
            style={[styles.searchInput, { color: colors.text }]}
          />
        </View>

        {currentTrackId ? (
          <Pressable
            onPress={() => void choose(null)}
            disabled={!!savingId}
            style={({ pressed }) => [styles.removeRow, pressed && styles.pressed]}
          >
            <Ionicons name="heart-dislike-outline" size={17} color={colors.textMuted} />
            <Text style={[styles.removeText, { color: colors.textMuted }]}>Remove favorite song</Text>
            {savingId === "none" ? <ActivityIndicator size="small" color={accent} /> : null}
          </Pressable>
        ) : null}

        <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
          {loading ? (
            <ActivityIndicator color={accent} style={styles.loader} />
          ) : filtered.length === 0 ? (
            <Text style={[styles.empty, { color: colors.textMuted }]}>No playable tracks found.</Text>
          ) : filtered.map((track) => {
            const selected = track.id === currentTrackId;
            return (
              <Pressable
                key={track.id}
                onPress={() => void choose(track)}
                disabled={!!savingId}
                accessibilityRole="button"
                accessibilityLabel={`Set ${track.title} as favorite song`}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <View style={[styles.art, { backgroundColor: track.coverColor || accent }]}>
                  {track.coverUrl ? (
                    <Image source={{ uri: track.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <Ionicons name="musical-notes" size={16} color={track.accentColor || "#FFFFFF"} />
                  )}
                </View>
                <View style={styles.rowCopy}>
                  <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>{track.title}</Text>
                  <Text numberOfLines={1} style={[styles.artist, { color: colors.textMuted }]}>{track.artist}</Text>
                </View>
                {savingId === track.id ? (
                  <ActivityIndicator size="small" color={accent} />
                ) : (
                  <Ionicons
                    name={selected ? "heart" : "heart-outline"}
                    size={19}
                    color={selected ? accent : colors.textMuted}
                  />
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 14, maxHeight: "85%" },
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heading: { fontSize: 17, fontWeight: "700" },
  subheading: { fontSize: 12.5, lineHeight: 18, marginTop: 4, marginBottom: 12 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, paddingHorizontal: 11, height: 40 },
  searchInput: { flex: 1, fontSize: 14 },
  removeRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12 },
  removeText: { flex: 1, fontSize: 13.5, fontWeight: "600" },
  list: { marginTop: 4 },
  loader: { marginVertical: 24 },
  empty: { fontSize: 13, paddingVertical: 18, textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 9 },
  art: { width: 42, height: 42, borderRadius: 8, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  rowCopy: { flex: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: "600" },
  artist: { fontSize: 12, marginTop: 1 },
  pressed: { opacity: 0.8 },
});
