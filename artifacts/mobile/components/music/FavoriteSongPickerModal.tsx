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
  const { colors, accent, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [tracks, setTracks] = useState<AfuMusicTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

  const hairline = isDark ? "rgba(255,255,255,0.10)" : "rgba(28,22,12,0.10)";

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
      <View style={styles.root}>
        <Pressable
          style={[styles.backdrop, { backgroundColor: isDark ? "rgba(0,0,0,0.72)" : "rgba(14,11,7,0.55)" }]}
          onPress={onClose}
          accessibilityLabel="Close favorite picker"
        />

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: hairline,
              paddingBottom: Math.max(insets.bottom, 12) + 10,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.backgroundTertiary }]} />

          <View style={styles.headingRow}>
            <View style={styles.headingCopy}>
              <Text style={[styles.heading, { color: colors.text }]}>Favorite song</Text>
              <Text style={[styles.subheading, { color: colors.textMuted }]}>
                Your profile shows this track to everyone, and they can listen straight from it.
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [
                styles.closeBtn,
                { backgroundColor: colors.backgroundSecondary },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="close" size={18} color={colors.text} />
            </Pressable>
          </View>

          <View style={[styles.search, { backgroundColor: colors.inputBg, borderColor: hairline }]}>
            <Ionicons name="search" size={17} color={colors.textMuted} />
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
              style={({ pressed }) => [
                styles.removeRow,
                { backgroundColor: colors.inputBg, borderColor: hairline },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="heart-dislike-outline" size={17} color={colors.textMuted} />
              <Text style={[styles.removeText, { color: colors.textMuted }]}>Remove favorite song</Text>
              {savingId === "none" ? (
                <ActivityIndicator size="small" color={accent} />
              ) : (
                <Ionicons name="chevron-forward" size={15} color={colors.textMuted} />
              )}
            </Pressable>
          ) : null}

          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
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
                  style={({ pressed }) => [
                    styles.row,
                    {
                      backgroundColor: selected ? `${accent}14` : colors.inputBg,
                      borderColor: selected ? `${accent}45` : "transparent",
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={[styles.art, { backgroundColor: track.coverColor || accent }]}>
                    {track.coverUrl ? (
                      <Image source={{ uri: track.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
                    ) : (
                      <Ionicons name="musical-notes" size={17} color={track.accentColor || "#FFFFFF"} />
                    )}
                  </View>
                  <View style={styles.rowCopy}>
                    <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>{track.title}</Text>
                    <Text numberOfLines={1} style={[styles.artist, { color: colors.textMuted }]}>{track.artist}</Text>
                  </View>
                  {savingId === track.id ? (
                    <ActivityIndicator size="small" color={accent} />
                  ) : selected ? (
                    <View style={[styles.check, { backgroundColor: accent }]}>
                      <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                    </View>
                  ) : (
                    <Ionicons name="heart-outline" size={19} color={colors.textMuted} />
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 8,
    maxHeight: "88%",
    shadowColor: "#000000",
    shadowOpacity: 0.22,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -10 },
    elevation: 24,
  },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 14 },
  headingRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  headingCopy: { flex: 1, minWidth: 0 },
  heading: { fontSize: 19, fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  subheading: { fontSize: 13, lineHeight: 19, marginTop: 4 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", marginTop: 1 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    height: 46,
    marginTop: 14,
  },
  searchInput: { flex: 1, fontSize: 14.5, fontFamily: "Inter_400Regular" },
  removeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    paddingVertical: 13,
    marginTop: 10,
  },
  removeText: { flex: 1, fontSize: 13.5, fontFamily: "Inter_600SemiBold" },
  list: { marginTop: 10, flexGrow: 0 },
  listContent: { gap: 8, paddingBottom: 4 },
  loader: { marginVertical: 28 },
  empty: { fontSize: 13, paddingVertical: 22, textAlign: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  art: { width: 44, height: 44, borderRadius: 10, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  rowCopy: { flex: 1, minWidth: 0 },
  title: { fontSize: 14.5, fontFamily: "Inter_600SemiBold" },
  artist: { fontSize: 12.5, marginTop: 2, fontFamily: "Inter_400Regular" },
  check: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.82 },
});
