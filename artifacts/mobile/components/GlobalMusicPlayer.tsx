import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import {
  ActivityIndicator,
  Animated,
  AppState,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { audioFocus } from "@/lib/audioFocus";
import { useTheme } from "@/hooks/useTheme";
import { showAlert } from "@/lib/alert";
import { FloatingGlassSurface } from "@/components/ui/FloatingNavSurface";
import { OptimizedImage as Image } from "@/components/ui/OptimizedImage";
import type { AfuMusicTrack } from "@/modules/afumusic";
import type { AudioStatus } from "expo-audio";

type AudioUriResolver = (track: AfuMusicTrack) => Promise<string | null>;
const AFUMUSIC_AUDIO_MODE = {
  allowsRecording: false,
  playsInSilentMode: true,
  interruptionMode: "doNotMix",
  shouldPlayInBackground: true,
} as const;
const AFUMUSIC_LOCK_SCREEN_OPTIONS = {
  showSeekBackward: true,
  showSeekForward: true,
} as const;

type ActiveMusic = {
  track: AfuMusicTrack;
  uri: string;
  queue: AfuMusicTrack[];
  queueIndex: number;
  resolveAudio?: AudioUriResolver;
};

type PlaybackState = {
  ready: boolean;
  playing: boolean;
  failed: boolean;
  position: number;
  duration: number;
};

const EMPTY_PLAYBACK: PlaybackState = {
  ready: false,
  playing: false,
  failed: false,
  position: 0,
  duration: 0,
};

type EngineControls = { toggle: () => void; seek: (milliseconds: number) => void };

type GlobalMusicContextValue = {
  activeMusic: ActiveMusic | null;
  playMusic: (track: AfuMusicTrack, uri: string, queue?: AfuMusicTrack[], resolveAudio?: AudioUriResolver) => void;
  stopMusic: () => void;
  expandPlayer: () => void;
};

type MusicPlaybackContextValue = {
  playback: PlaybackState;
  togglePlayback: () => void;
  seekTo: (milliseconds: number) => void;
};

const GlobalMusicContext = createContext<GlobalMusicContextValue | null>(null);
const MusicPlaybackContext = createContext<MusicPlaybackContextValue | null>(null);

export function useGlobalMusicPlayer() {
  const context = useContext(GlobalMusicContext);
  if (!context) throw new Error("useGlobalMusicPlayer must be used inside GlobalMusicPlayerProvider");
  return context;
}

function useMusicPlayback() {
  const context = useContext(MusicPlaybackContext);
  if (!context) throw new Error("useMusicPlayback must be used inside GlobalMusicPlayerProvider");
  return context;
}

function formatMusicTime(milliseconds: number) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, "0")}`;
}

function MusicCover({
  track,
  size,
  radius,
}: {
  track: AfuMusicTrack;
  size: number;
  radius: number;
}) {
  const { accent } = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: track.coverColor || "#19172F",
      }}
    >
      {track.coverUrl ? (
        <Image
          source={{ uri: track.coverUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={120}
        />
      ) : (
        <Ionicons
          name="musical-notes"
          size={Math.max(12, Math.round(size * 0.44))}
          color={track.accentColor || accent}
        />
      )}
    </View>
  );
}

type ExpoAudioModule = typeof import("expo-audio");

/**
 * expo-audio resolves its native ExpoAudio module at module evaluation time.
 * Load it only when music is actually played, so an unavailable audio module
 * in an older/incompatible Android binary cannot prevent the app from booting.
 */
function MusicAudioEngine({
  music,
  onNext,
  controlsRef,
  onPlayback,
}: {
  music: ActiveMusic;
  onNext: () => void;
  controlsRef: React.MutableRefObject<EngineControls>;
  onPlayback: React.Dispatch<React.SetStateAction<PlaybackState>>;
}) {
  const [audioModule, setAudioModule] = useState<ExpoAudioModule | null>(null);

  useEffect(() => {
    try {
      setAudioModule(require("expo-audio") as ExpoAudioModule);
    } catch (error) {
      onPlayback({ ...EMPTY_PLAYBACK, failed: true });
      if (__DEV__) console.warn("[AfuMusic] Audio module unavailable", error);
    }
  }, [onPlayback]);

  if (!audioModule) return null;

  return (
    <LoadedMusicEngine
      music={music}
      audioModule={audioModule}
      onNext={onNext}
      controlsRef={controlsRef}
      onPlayback={onPlayback}
    />
  );
}

function LoadedMusicEngine({
  music,
  audioModule,
  onNext,
  controlsRef,
  onPlayback,
}: {
  music: ActiveMusic;
  audioModule: ExpoAudioModule;
  onNext: () => void;
  controlsRef: React.MutableRefObject<EngineControls>;
  onPlayback: React.Dispatch<React.SetStateAction<PlaybackState>>;
}) {
  const audioPlayer = audioModule.useAudioPlayer(
    Platform.OS === "web" ? null : { uri: music.uri },
    { updateInterval: 250 },
  );
  const webAudioRef = useRef<HTMLAudioElement | null>(null);
  const mountedRef = useRef(true);
  const readyRef = useRef(false);
  const playingRef = useRef(false);
  const durationRef = useRef(0);
  // Set when another surface takes audio focus. Prevents a track that was
  // still loading from auto-starting after the microphone/video claimed it.
  const focusBlockedRef = useRef(false);

  const patch = useCallback((next: Partial<PlaybackState>) => {
    onPlayback((current) => ({ ...current, ...next }));
  }, [onPlayback]);

  useEffect(() => {
    let nativeSubscription: { remove: () => void } | null = null;
    mountedRef.current = true;
    readyRef.current = false;
    playingRef.current = false;
    durationRef.current = 0;
    // A new track is an explicit play request; focus is re-evaluated below.
    focusBlockedRef.current = false;
    onPlayback({ ...EMPTY_PLAYBACK });
    let webAudio: HTMLAudioElement | null = null;

    const onNativeStatus = (status: AudioStatus) => {
      if (!mountedRef.current) return;
      if (!status.isLoaded) {
        if (status.error) patch({ failed: true });
        return;
      }
      readyRef.current = true;
      playingRef.current = status.playing;
      durationRef.current = status.duration * 1000;
      patch({
        ready: true,
        playing: status.playing,
        position: status.currentTime * 1000,
        duration: status.duration * 1000,
      });
      if (status.didJustFinish) {
        playingRef.current = false;
        patch({ playing: false });
        onNext();
      }
    };

    const load = async () => {
      try {
        if (Platform.OS === "web") {
          webAudio = new window.Audio(music.uri);
          webAudio.preload = "auto";
          webAudioRef.current = webAudio;
          webAudio.onloadedmetadata = () => {
            if (!mountedRef.current || !webAudio) return;
            readyRef.current = true;
            durationRef.current = Number.isFinite(webAudio.duration) ? webAudio.duration * 1000 : 0;
            patch({ ready: true, duration: durationRef.current });
            if (focusBlockedRef.current) return;
            void webAudio.play().catch(() => patch({ playing: false }));
          };
          webAudio.ontimeupdate = () => {
            if (mountedRef.current && webAudio) patch({ position: webAudio.currentTime * 1000 });
          };
          webAudio.onplay = () => {
            if (!mountedRef.current) return;
            // A surface claimed audio focus while play() was settling.
            if (focusBlockedRef.current) {
              webAudio.pause();
              return;
            }
            playingRef.current = true;
            patch({ playing: true });
          };
          webAudio.onpause = () => {
            if (!mountedRef.current) return;
            playingRef.current = false;
            patch({ playing: false });
          };
          webAudio.onended = () => {
            if (!mountedRef.current || !webAudio) return;
            playingRef.current = false;
            patch({
              playing: false,
              position: Number.isFinite(webAudio.duration) ? webAudio.duration * 1000 : 0,
            });
            onNext();
          };
          webAudio.onerror = () => {
            if (mountedRef.current) patch({ failed: true });
          };
          webAudio.load();
          return;
        }

        await audioModule.setAudioModeAsync(AFUMUSIC_AUDIO_MODE);
        if (!mountedRef.current) return;
        nativeSubscription = audioPlayer.addListener("playbackStatusUpdate", onNativeStatus);
        if (focusBlockedRef.current) {
          patch({ playing: false });
          return;
        }
        audioPlayer.play();
        audioPlayer.setActiveForLockScreen(
          true,
          {
            title: music.track.title,
            artist: music.track.artist,
            albumTitle: "AfuMusic",
            artworkUrl: music.track.coverUrl,
          },
          AFUMUSIC_LOCK_SCREEN_OPTIONS,
        );
      } catch {
        if (mountedRef.current) patch({ failed: true });
      }
    };

    const appStateSubscription = Platform.OS === "web"
      ? null
      : AppState.addEventListener("change", (nextState) => {
          if (nextState === "background") {
            void audioModule.setAudioModeAsync(AFUMUSIC_AUDIO_MODE).catch(() => {});
          }
        });

    void load();
    const unsubscribeFocus = audioFocus.subscribe(() => {
      focusBlockedRef.current = true;
      webAudioRef.current?.pause();
      if (Platform.OS !== "web") audioPlayer.pause();
      playingRef.current = false;
      if (mountedRef.current) patch({ playing: false });
    });

    return () => {
      mountedRef.current = false;
      unsubscribeFocus();
      appStateSubscription?.remove();
      if (webAudio) {
        webAudio.pause();
        webAudio.removeAttribute("src");
        webAudio.load();
      }
      webAudioRef.current = null;
      nativeSubscription?.remove();
      if (Platform.OS !== "web") {
        audioPlayer.clearLockScreenControls();
        audioPlayer.pause();
      }
    };
  }, [
    audioModule,
    audioPlayer,
    music.track.artist,
    music.track.coverUrl,
    music.track.title,
    music.uri,
    onNext,
    onPlayback,
    patch,
  ]);

  const togglePlayback = useCallback(async () => {
    if (!readyRef.current) return;
    try {
      if (Platform.OS === "web") {
        const audio = webAudioRef.current;
        if (!audio) return;
        if (audio.ended || (audio.duration > 0 && audio.currentTime >= audio.duration)) audio.currentTime = 0;
        if (audio.paused) {
          focusBlockedRef.current = false;
          await audio.play();
        } else audio.pause();
        return;
      }
      if (!audioPlayer.isLoaded) return;
      if (audioPlayer.currentTime >= audioPlayer.duration && audioPlayer.duration > 0) {
        await audioPlayer.seekTo(0);
      }
      if (playingRef.current) audioPlayer.pause();
      else {
        focusBlockedRef.current = false;
        audioPlayer.play();
      }
    } catch {
      patch({ failed: true });
    }
  }, [audioPlayer, patch]);

  const seekTo = useCallback(async (milliseconds: number) => {
    const target = Math.max(0, Math.min(durationRef.current, milliseconds));
    try {
      if (Platform.OS === "web") {
        if (webAudioRef.current) webAudioRef.current.currentTime = target / 1000;
      } else {
        await audioPlayer.seekTo(target / 1000);
      }
      patch({ position: target });
    } catch {}
  }, [audioPlayer, patch]);

  useEffect(() => {
    controlsRef.current = {
      toggle: () => { void togglePlayback(); },
      seek: (milliseconds: number) => { void seekTo(milliseconds); },
    };
  }, [controlsRef, seekTo, togglePlayback]);

  return null;
}

/**
 * Compact music bar drawn as a floating glass card, so it can dock above the
 * app's bottom navigation, above a screen's own input bar, or at the bottom
 * edge of a screen that has neither.
 */
function MusicBarCard({ music, style }: { music: ActiveMusic; style?: StyleProp<ViewStyle> }) {
  const { colors, accent } = useTheme();
  const { playback, togglePlayback } = useMusicPlayback();
  const { expandPlayer, stopMusic } = useGlobalMusicPlayer();
  const progress = playback.duration > 0 ? Math.min(1, playback.position / playback.duration) : 0;

  return (
    <FloatingGlassSurface cornerRadius={16} style={[styles.musicBar, style]} contentStyle={styles.musicBarContent}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open music player for ${music.track.title}`}
        onPress={expandPlayer}
        style={({ pressed }) => [styles.musicBarMain, pressed && styles.musicBarPressed]}
      >
        <MusicCover track={music.track} size={32} radius={8} />
        <View style={styles.musicBarLabels}>
          <Text numberOfLines={1} style={[styles.musicBarTitle, { color: colors.text }]}>
            {music.track.title}
          </Text>
          <Text numberOfLines={1} style={[styles.musicBarArtist, { color: colors.textMuted }]}>
            {music.track.artist}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playback.playing ? "Pause music" : playback.failed ? "Playback unavailable" : "Play music"}
        onPress={() => togglePlayback()}
        disabled={!playback.ready}
        hitSlop={6}
        style={styles.musicPlay}
      >
        {playback.failed ? (
          <Ionicons name="alert-circle" size={17} color={colors.textMuted} />
        ) : !playback.ready ? (
          <ActivityIndicator size="small" color={accent} />
        ) : (
          <Ionicons name={playback.playing ? "pause" : "play"} size={18} color={accent} />
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close music player"
        onPress={stopMusic}
        hitSlop={8}
        style={styles.musicClose}
      >
        <Ionicons name="close" size={17} color={colors.textMuted} />
      </Pressable>
      {/* Real playback progress, drawn on the card's own bottom edge. */}
      <View pointerEvents="none" style={[styles.musicBarProgressTrack, { backgroundColor: colors.border }]}>
        <View style={[styles.musicBarProgressFill, { width: `${progress * 100}%`, backgroundColor: accent }]} />
      </View>
    </FloatingGlassSurface>
  );
}

/**
 * Inline music bar for screens that own a fixed bottom input bar (the chat
 * composer). Mount it inside that bar's container so it rides above the input.
 */
export function MusicMiniBar({ style }: { style?: StyleProp<ViewStyle> }) {
  const { activeMusic } = useGlobalMusicPlayer();

  if (!activeMusic) return null;

  return <MusicBarCard music={activeMusic} style={style} />;
}

/**
 * Music bar docked at the bottom of the app shell. `bottomOffset` comes from the
 * layout: just above the floating tab pill when that nav is on screen,
 * otherwise just above the bottom safe-area inset.
 */
export function GlobalMusicBar({ bottomOffset }: { bottomOffset: number }) {
  const { activeMusic } = useGlobalMusicPlayer();

  if (!activeMusic) return null;

  return (
    <View pointerEvents="box-none" style={[styles.musicDock, { bottom: bottomOffset }]}>
      <MusicBarCard music={activeMusic} />
    </View>
  );
}

export function GlobalMusicPlayerProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { colors, accent } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [activeMusic, setActiveMusic] = useState<ActiveMusic | null>(null);
  const activeMusicRef = useRef<ActiveMusic | null>(activeMusic);
  activeMusicRef.current = activeMusic;
  const advanceRequestRef = useRef(0);
  const advancingRef = useRef(false);
  const [advancing, setAdvancing] = useState(false);
  const [floatingPosition, setFloatingPosition] = useState({
    x: Math.max(8, windowWidth - 72),
    y: Math.max(insets.top + 12, windowHeight - insets.bottom - 190),
  });
  const floatingPositionRef = useRef(floatingPosition);
  floatingPositionRef.current = floatingPosition;
  const [floatingDrag] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const floatingPanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4,
    onPanResponderGrant: () => {
      floatingDrag.setOffset(floatingPositionRef.current);
      floatingDrag.setValue({ x: 0, y: 0 });
    },
    onPanResponderMove: Animated.event(
      [null, { dx: floatingDrag.x, dy: floatingDrag.y }],
      { useNativeDriver: false },
    ),
    onPanResponderRelease: (_event, gesture) => {
      floatingDrag.flattenOffset();
      const next = {
        x: Math.max(8, Math.min(windowWidth - 64, floatingPositionRef.current.x + gesture.dx)),
        y: Math.max(insets.top + 8, Math.min(windowHeight - insets.bottom - 64, floatingPositionRef.current.y + gesture.dy)),
      };
      floatingPositionRef.current = next;
      setFloatingPosition(next);
      floatingDrag.setValue(next);
    },
    onPanResponderTerminate: () => {
      floatingDrag.flattenOffset();
      const current = floatingPositionRef.current;
      floatingDrag.setValue(current);
    },
  }), [floatingDrag, insets.bottom, insets.top, windowHeight, windowWidth]);
  const [expanded, setExpanded] = useState(false);
  const [sheetAnim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(sheetAnim, {
      toValue: expanded ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [expanded, sheetAnim]);
  const [minimized, setMinimized] = useState(false);
  const [playback, setPlayback] = useState<PlaybackState>(EMPTY_PLAYBACK);
  const engineControls = useRef<EngineControls>({ toggle: () => {}, seek: () => {} });
  const seekWidth = useRef(1);

  const expandPlayer = useCallback(() => { setExpanded(true); setMinimized(false); }, []);
  const togglePlayback = useCallback(() => { engineControls.current.toggle(); }, []);
  const seekTo = useCallback((milliseconds: number) => { engineControls.current.seek(milliseconds); }, []);

  const playMusic = useCallback((
    track: AfuMusicTrack,
    uri: string,
    queueTracks?: AfuMusicTrack[],
    resolveAudio?: AudioUriResolver,
  ) => {
    const queue = queueTracks?.length ? [...queueTracks] : [track];
    let queueIndex = queue.findIndex((item) => item.id === track.id);
    if (queueIndex < 0) {
      queue.unshift(track);
      queueIndex = 0;
    }
    const next = { track, uri, queue, queueIndex, resolveAudio };
    advanceRequestRef.current += 1;
    advancingRef.current = false;
    activeMusicRef.current = next;
    setAdvancing(false);
    setPlayback({ ...EMPTY_PLAYBACK });
    setActiveMusic(next);
    setExpanded(false);
    setMinimized(false);
  }, []);

  const advanceMusic = useCallback(async (direction: -1 | 1) => {
    const current = activeMusicRef.current;
    if (!current?.resolveAudio || advancingRef.current) return;
    const queueIndex = current.queueIndex + direction;
    const track = current.queue[queueIndex];
    if (!track) return;

    const requestId = ++advanceRequestRef.current;
    advancingRef.current = true;
    setAdvancing(true);
    try {
      const uri = await current.resolveAudio(track);
      if (!uri) throw new Error("Audio is not available for this track yet.");
      if (requestId !== advanceRequestRef.current || activeMusicRef.current !== current) return;
      const next = { ...current, track, uri, queueIndex };
      activeMusicRef.current = next;
      setPlayback({ ...EMPTY_PLAYBACK });
      setActiveMusic(next);
    } catch (error) {
      if (requestId === advanceRequestRef.current) showAlert("Playback unavailable", error);
    } finally {
      if (requestId === advanceRequestRef.current) {
        advancingRef.current = false;
        setAdvancing(false);
      }
    }
  }, []);

  const playNext = useCallback(() => { void advanceMusic(1); }, [advanceMusic]);
  const playPrevious = useCallback(() => { void advanceMusic(-1); }, [advanceMusic]);
  const stopMusic = useCallback(() => {
    advanceRequestRef.current += 1;
    advancingRef.current = false;
    activeMusicRef.current = null;
    setAdvancing(false);
    setPlayback({ ...EMPTY_PLAYBACK });
    setActiveMusic(null);
    setExpanded(false);
    setMinimized(false);
  }, []);

  const value = useMemo(
    () => ({ activeMusic, playMusic, stopMusic, expandPlayer }),
    [activeMusic, playMusic, stopMusic, expandPlayer],
  );
  const playbackValue = useMemo(
    () => ({ playback, togglePlayback, seekTo }),
    [playback, togglePlayback, seekTo],
  );

  const hasNext = Boolean(activeMusic?.resolveAudio && activeMusic.queueIndex < activeMusic.queue.length - 1);
  const hasPrevious = Boolean(activeMusic?.resolveAudio && activeMusic.queueIndex > 0);
  const progress = playback.duration > 0 ? Math.min(1, playback.position / playback.duration) : 0;

  return (
    <GlobalMusicContext.Provider value={value}>
      <MusicPlaybackContext.Provider value={playbackValue}>
        {/* The banner is mounted by each screen's own tab header, so the app
            shell never adds a strip above the page or over its content. */}
        <View style={styles.appShell}>{children}</View>
        {activeMusic ? (
          <>
            {expanded ? (
              <View pointerEvents="box-none" style={styles.sheetLayer}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close music player"
                  onPress={() => setExpanded(false)}
                  style={styles.sheetBackdrop}
                />
                <Animated.View
                  style={[
                    styles.sheetHost,
                    {
                      opacity: sheetAnim,
                      transform: [{
                        translateY: sheetAnim.interpolate({ inputRange: [0, 1], outputRange: [320, 0] }),
                      }],
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.sheet,
                      {
                        backgroundColor: colors.surface,
                        paddingBottom: Math.max(insets.bottom, 10) + 16,
                      },
                    ]}
                  >
                    <View style={styles.sheetTop}>
                      <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
                      <View style={styles.sheetActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Minimize to floating player"
                          onPress={() => { setExpanded(false); setMinimized(true); }}
                          hitSlop={8}
                          style={styles.action}
                        >
                          <Ionicons name="contract-outline" size={18} color={colors.textMuted} />
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityLabel="Stop music" onPress={stopMusic} hitSlop={8} style={styles.action}>
                          <Ionicons name="close" size={20} color={colors.textMuted} />
                        </Pressable>
                      </View>
                    </View>
                    <View style={styles.songSheet}>
                      <View style={[styles.largeArtWrap, { backgroundColor: activeMusic.track.coverColor || "#19172F" }]}>
                        {activeMusic.track.coverUrl ? (
                          <Image
                            source={{ uri: activeMusic.track.coverUrl }}
                            style={StyleSheet.absoluteFill}
                            contentFit="cover"
                            transition={150}
                          />
                        ) : (
                          <Ionicons name="musical-notes" size={42} color={activeMusic.track.accentColor || accent} />
                        )}
                      </View>
                      <Text numberOfLines={2} style={[styles.sheetTitle, { color: colors.text }]}>{activeMusic.track.title}</Text>
                      <Text numberOfLines={1} style={[styles.sheetArtist, { color: colors.textMuted }]}>{activeMusic.track.artist}</Text>
                    </View>
                    <View style={styles.timeline}>
                      <Pressable
                        accessibilityRole="adjustable"
                        accessibilityLabel="Track position"
                        accessibilityValue={{ min: 0, max: playback.duration, now: playback.position }}
                        onLayout={(event) => { seekWidth.current = event.nativeEvent.layout.width || 1; }}
                        onPress={(event) => {
                          if (!playback.ready || !playback.duration) return;
                          seekTo((event.nativeEvent.locationX / seekWidth.current) * playback.duration);
                        }}
                        style={[styles.seekTrack, { backgroundColor: colors.border }]}
                      >
                        <View style={[styles.seekFill, { width: `${progress * 100}%`, backgroundColor: accent }]} />
                        <View style={[styles.seekThumb, { left: `${progress * 100}%`, backgroundColor: accent }]} />
                      </Pressable>
                      <View style={styles.timeRow}>
                        <Text style={[styles.timeText, { color: colors.textMuted }]}>{formatMusicTime(playback.position)}</Text>
                        <Text style={[styles.timeText, { color: colors.textMuted }]}>
                          {playback.duration ? formatMusicTime(playback.duration) : "--:--"}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.transportControls}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Play previous track"
                        onPress={playPrevious}
                        disabled={!hasPrevious || advancing}
                        style={[styles.skipButton, (!hasPrevious || advancing) && styles.disabledControl]}
                      >
                        <Ionicons name="play-skip-back" size={22} color={colors.textSecondary} />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={playback.playing ? "Pause music" : playback.failed ? "Playback unavailable" : "Play music"}
                        onPress={() => togglePlayback()}
                        disabled={!playback.ready}
                        style={[styles.mainPlayButton, { backgroundColor: accent }, !playback.ready && styles.disabledControl]}
                      >
                        {playback.failed ? <Ionicons name="alert-circle" size={22} color="#FFFFFF" /> :
                          !playback.ready ? <ActivityIndicator size="small" color="#FFFFFF" /> :
                          <Ionicons name={playback.playing ? "pause" : "play"} size={22} color="#FFFFFF" />}
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Play next track"
                        onPress={playNext}
                        disabled={!hasNext || advancing}
                        style={[styles.skipButton, (!hasNext || advancing) && styles.disabledControl]}
                      >
                        {advancing ? <ActivityIndicator size="small" color={colors.textSecondary} /> :
                          <Ionicons name="play-skip-forward" size={22} color={colors.textSecondary} />}
                      </Pressable>
                    </View>
                  </View>
                </Animated.View>
              </View>
            ) : null}
            {minimized ? (
              <Animated.View
                {...floatingPanResponder.panHandlers}
                pointerEvents="box-none"
                style={[styles.floatingPlayer, { transform: floatingDrag.getTranslateTransform() }]}
              >
                <FloatingGlassSurface
                  fill
                  style={styles.floatingSurface}
                  contentStyle={styles.floatingSurfaceContent}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Open current song: ${activeMusic.track.title}`}
                    onPress={() => { setExpanded(true); setMinimized(false); }}
                    style={styles.floatingButton}
                  >
                    <MusicCover track={activeMusic.track} size={40} radius={10} />
                    <View
                      style={[
                        styles.floatingIndicator,
                        { backgroundColor: accent, borderColor: colors.navigationSurface },
                      ]}
                    />
                  </Pressable>
                </FloatingGlassSurface>
              </Animated.View>
            ) : null}
            <MusicAudioEngine
              music={activeMusic}
              onNext={playNext}
              controlsRef={engineControls}
              onPlayback={setPlayback}
            />
          </>
        ) : null}
      </MusicPlaybackContext.Provider>
    </GlobalMusicContext.Provider>
  );
}

const styles = StyleSheet.create({
  floatingPlayer: {
    position: "absolute",
    left: 0,
    top: 0,
    zIndex: 1100,
    elevation: 16,
  },
  floatingSurface: {
    width: 56,
    height: 56,
  },
  floatingSurfaceContent: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  floatingButton: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  floatingIndicator: {
    position: "absolute",
    right: 7,
    bottom: 7,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.9)",
  },
  appShell: { flex: 1, minHeight: 0 },
  sheetLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
    elevation: 14,
  },
  sheetBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheetHost: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
  },
  sheet: {
    width: "100%",
    maxWidth: 560,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 6,
  },
  sheetTop: { minHeight: 26, alignItems: "center", justifyContent: "center" },
  sheetHandle: { width: 38, height: 4, borderRadius: 2 },
  sheetActions: { position: "absolute", right: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  action: { padding: 4 },
  musicDock: {
    position: "absolute",
    left: 20,
    right: 20,
    zIndex: 105,
  },
  musicBar: { width: "100%", height: 54 },
  musicBarContent: {
    flex: 1,
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
  },
  musicBarPressed: { opacity: 0.7 },
  musicBarMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 9 },
  musicBarLabels: { flex: 1, minWidth: 0 },
  musicPlay: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  musicBarTitle: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
  musicBarArtist: { fontSize: 10.5, marginTop: 1 },
  musicClose: { width: 26, height: 26, alignItems: "center", justifyContent: "center" },
  musicBarProgressTrack: { position: "absolute", left: 0, right: 0, bottom: 0, height: 2 },
  musicBarProgressFill: { height: 2 },
  transportControls: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 22, paddingBottom: 3 },
  mainPlayButton: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  disabledControl: { opacity: 0.68 },
  skipButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  timeline: { width: "100%", justifyContent: "center", gap: 6, paddingHorizontal: 8 },
  seekTrack: { height: 4, borderRadius: 2, justifyContent: "center" },
  seekFill: { position: "absolute", left: 0, height: 4, borderRadius: 2 },
  seekThumb: { position: "absolute", top: -3, width: 10, height: 10, borderRadius: 5, marginLeft: -5 },
  timeRow: { flexDirection: "row", justifyContent: "space-between" },
  timeText: { fontSize: 9, fontVariant: ["tabular-nums"] },
  songSheet: { alignItems: "center", paddingTop: 3, paddingBottom: 6 },
  largeArtWrap: { width: 210, height: 210, borderRadius: 14, alignItems: "center", justifyContent: "center", marginBottom: 16, overflow: "hidden" },
  sheetTitle: { fontSize: 17, fontWeight: "700", textAlign: "center", maxWidth: "95%" },
  sheetArtist: { fontSize: 13, marginTop: 5 },
});
