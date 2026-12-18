import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Security2FABanner } from "@/components/ui/Security2FABanner";
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { isDesktopChatsCanvas } from "@/lib/desktopCanvas";
import { usePathname } from "expo-router";
import { safeRouter } from "@/lib/navUtils";
import type { RealtimeChannel, Session } from "@supabase/supabase-js";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/hooks/useTheme";
import { TabSwipeProvider } from "@/context/TabSwipeContext";
import { getLocalConversations } from "@/lib/storage/localConversations";
import {
  getOnboardingGateAction,
  getOnboardingGateStatus,
} from "@/lib/onboardingState";
import { supabase } from "@/lib/supabase";
import { getTotalUnread, subscribeUnread } from "@/lib/chatUnreadEvents";
import { Avatar } from "@/components/ui/Avatar";
import { useLanguage } from "@/context/LanguageContext";
import {
  FloatingGlassSurface,
  FloatingNavIndicator,
  FloatingNavSurface,
  floatingNavigationStyles,
} from "@/components/ui/FloatingNavSurface";
import { MUSIC_BAR_ROW_HEIGHT, MusicBarRow, useGlobalMusicPlayer } from "@/components/GlobalMusicPlayer";

// Visible bottom bar tabs — Chat · Feed · Shorts · Apps · Me
const BOTTOM_TABS = [
  { route: "/(tabs)/chats",    icon: "chatbubbles",        label: "navigation.chat"     },
  { route: "/(tabs)/discover", icon: "newspaper",          label: "Feed"                  },
  { route: "/(tabs)/shorts",   icon: "play-circle",        label: "navigation.shorts"   },
  { route: "/(tabs)/apps",     icon: "grid",               label: "navigation.apps"     },
  { route: "/(tabs)/me",       icon: "person-circle",      label: "navigation.me"       },
] as const;

export function normalizeTabPath(p: string): string {
  if (p === "/" || p === "/(tabs)" || p === "/(tabs)/index") return "/(tabs)/chats";
  if (p === "/chats"    || p === "/(tabs)/chats")    return "/(tabs)/chats";
  if (p === "/discover" || p === "/(tabs)/discover") return "/(tabs)/discover";
  if (p === "/shorts"   || p === "/(tabs)/shorts")   return "/(tabs)/shorts";
  if (p === "/apps"     || p === "/(tabs)/apps")     return "/(tabs)/apps";
  if (p === "/me"       || p === "/(tabs)/me")       return "/(tabs)/me";
  if (p === "/search"   || p === "/(tabs)/search")   return "/app/afusearch";
  return p;
}

function useTotalUnread(userId: string | undefined): number {
  const [total, setTotal] = useState(() => getTotalUnread());

  useEffect(() => {
    if (!userId) return;

    const unsubStore = subscribeUnread(setTotal);

    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const fallbackRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(async () => {
        refreshTimer = null;
        try {
          const convs = await getLocalConversations();
          if (!cancelled) {
            setTotal(convs.reduce((s, c) => s + (c.unread_count ?? 0), 0));
          }
        } catch {}
      }, 250);
    };
    const chName = `tab-bar-unread-${userId}`;
    const channelTopic = `realtime:${chName}`;
    let ch: RealtimeChannel | null = null;

    // Web Strict Mode and fast auth transitions can run this effect again
    // before the previous channel has finished unsubscribing. Realtime rejects
    // callbacks added to a channel after subscribe(), so remove every stale
    // same-topic channel before constructing and configuring the replacement.
    const setupChannel = async () => {
      const staleChannels = supabase
        .getChannels()
        .filter((existing) => existing.topic === channelTopic);
      await Promise.all(
        staleChannels.map((staleChannel) =>
          supabase.removeChannel(staleChannel).catch(() => "error"),
        ),
      );
      if (cancelled) return;

      ch = supabase
        .channel(chName)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "message_status",
            filter: `user_id=eq.${userId}`,
          },
          fallbackRefresh,
        )
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "message_status",
            filter: `user_id=eq.${userId}`,
          },
          fallbackRefresh,
        );

      if (cancelled) {
        await supabase.removeChannel(ch).catch(() => {});
        ch = null;
        return;
      }

      ch.subscribe((status) => {
        if (
          status === "CHANNEL_ERROR" &&
          !cancelled &&
          __DEV__
        ) {
          console.warn("[tab-bar-unread] Realtime channel error", {
            channel: chName,
            userId,
          });
        }
      });
    };
    void setupChannel();

    return () => {
      cancelled = true;
      if (refreshTimer) clearTimeout(refreshTimer);
      unsubStore();
      if (ch) {
        void supabase.removeChannel(ch).catch(() => {});
        ch = null;
      }
    };
  }, [userId]);

  return total;
}

// ── Floating pill tab bar ─────────────────────────────────────────────────────
export function CompactTabBar({
  userId,
  avatarUrl,
  displayName,
}: {
  userId: string | undefined;
  avatarUrl: string | null | undefined;
  displayName: string | null | undefined;
}) {
  const pathname           = usePathname();
  const insets             = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const totalUnread        = useTotalUnread(userId);
  const active             = normalizeTabPath(pathname);
  const [showCreateActions, setShowCreateActions] = useState(false);
  const [barWidth, setBarWidth] = useState(0);
  const activeIndex = Math.max(0, BOTTOM_TABS.findIndex((tab) => tab.route === active));
  const createFabScale = useRef(new Animated.Value(1)).current;
  const composeFabScale = useRef(new Animated.Value(1)).current;
  // Keep this binding distinct from older module-level brand constants. A
  // previous name collided in the transformed web bundle and caused a TDZ
  // crash while TabLayout was mounting.
  const accentColor = colors.accent;

  function animateFab(scale: Animated.Value, toValue: number) {
    Animated.spring(scale, {
      toValue,
      damping: 16,
      stiffness: 280,
      mass: 0.8,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }

  const CREATE_OPTIONS = [
    { icon: "camera",        label: "navigation.story",   route: "/stories/camera",        color: accentColor },
    { icon: "create",        label: "navigation.post",    route: "/moments/create",        color: accentColor },
    { icon: "videocam",      label: "navigation.video",   route: "/moments/create-video",  color: accentColor },
    { icon: "document-text", label: "navigation.article", route: "/moments/create-article", color: accentColor },
  ];

  const INACTIVE_ICON  = colors.navigationInactive;
  const ACTIVE_ICON    = colors.navigationActive;
  const PILL_BOTTOM    = Math.max(insets.bottom, 8) + 6;
  const PILL_H         = 56;
  // The music player is a row of this same card, not a second floating pill.
  const { activeMusic } = useGlobalMusicPlayer();
  const musicRowH      = activeMusic ? MUSIC_BAR_ROW_HEIGHT : 0;
  const BAR_TOP        = PILL_BOTTOM + PILL_H + musicRowH;

  function handleTabPress(route: string) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    safeRouter.navigate(route as any);
  }

  function handleCreateAction(route: string) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setShowCreateActions(false);
    safeRouter.push(route as any);
  }

  return (
    <>
      {/* ── Pill bar ──────────────────────────────────────────────────── */}
      <FloatingNavSurface
        bottomOffset={PILL_BOTTOM}
        height={PILL_H + musicRowH}
        cornerRadius={musicRowH > 0 ? 26 : undefined}
        contentStyle={floatingNavigationStyles.navStack}
        onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
      >
        <MusicBarRow />
        <View style={floatingNavigationStyles.navRow}>
        <FloatingNavIndicator
          itemCount={BOTTOM_TABS.length}
          selectedIndex={activeIndex}
          barWidth={barWidth}
        />
        {BOTTOM_TABS.map((tab) => {
          const focused   = active === tab.route;
          const iconColor = focused ? ACTIVE_ICON : INACTIVE_ICON;

          return (
            <TouchableOpacity
              key={tab.route}
              style={floatingNavigationStyles.item}
              onPress={() => handleTabPress(tab.route)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={tab.label.startsWith("navigation.") ? t(tab.label) : tab.label}
              accessibilityState={{ selected: focused }}
            >
              <View style={floatingNavigationStyles.iconWrap}>
                {tab.route === "/(tabs)/me" ? (
                  <Avatar
                    uri={avatarUrl}
                    name={displayName || t("navigation.me")}
                    size={24}
                    userId={userId}
                  />
                ) : (
                  <Ionicons name={tab.icon as any} size={22} color={iconColor} />
                )}
                {/* Unread badge on Chat */}
                {tab.route === "/(tabs)/chats" && totalUnread > 0 && (
                  <View style={[pill.badge, { backgroundColor: accentColor }]}>
                    <Text style={pill.badgeText} numberOfLines={1}>
                      {totalUnread > 99 ? "99+" : String(totalUnread)}
                    </Text>
                  </View>
                )}
              </View>
              <Text
                style={[
                  floatingNavigationStyles.label,
                  { color: focused ? ACTIVE_ICON : INACTIVE_ICON },
                ]}
                numberOfLines={1}
                allowFontScaling={false}
                maxFontSizeMultiplier={1}
              >
                {tab.label.startsWith("navigation.") ? t(tab.label) : tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
        </View>
      </FloatingNavSurface>

      {/* Create FAB and its expanded action FABs */}
      {active === "/(tabs)/discover" && (
        <>
          {showCreateActions && CREATE_OPTIONS.map((opt, index) => (
            <TouchableOpacity
              key={opt.route}
              onPress={() => handleCreateAction(opt.route)}
              style={[
                pill.actionFab,
                {
                  bottom: BAR_TOP + 72 + (CREATE_OPTIONS.length - index - 1) * 58,
                  right: 28,
                },
              ]}
              activeOpacity={0.8}
              accessibilityRole="button"
               accessibilityLabel={`${t("navigation.create")} ${t(opt.label)}`}
            >
              <FloatingGlassSurface
                pointerEvents="none"
                style={StyleSheet.absoluteFill}
              />
              <View style={pill.actionLabel}>
                <Text
                  style={[
                    pill.actionLabelText,
                    { color: accentColor, textAlign: "left" },
                  ]}
                >
                  {t(opt.label)}
                </Text>
              </View>
              <View style={[pill.actionIcon, { backgroundColor: accentColor }]}>
                <Ionicons name={opt.icon as any} size={20} color="#fff" />
              </View>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            onPressIn={() => animateFab(createFabScale, 0.91)}
            onPressOut={() => animateFab(createFabScale, 1)}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              setShowCreateActions((open) => !open);
            }}
            style={[
              pill.fab,
              {
                bottom: BAR_TOP + 12,
                right: 24,
                  backgroundColor: accentColor,
                transform: [{ scale: createFabScale }],
              },
            ]}
            activeOpacity={0.82}
            accessibilityRole="button"
             accessibilityLabel={showCreateActions ? t("navigation.close_create_options") : t("navigation.create")}
            accessibilityState={{ expanded: showCreateActions }}
          >
            <Ionicons name={showCreateActions ? "close" : "add"} size={28} color="#fff" />
          </TouchableOpacity>
        </>
      )}

      {/* FAB — Compose, right side, chats tab only */}
      {active === "/(tabs)/chats" && !!userId && (
        <TouchableOpacity
          onPressIn={() => animateFab(composeFabScale, 0.91)}
          onPressOut={() => animateFab(composeFabScale, 1)}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            safeRouter.push("/chat/new" as any);
          }}
          style={[
            pill.fab,
            {
              bottom: BAR_TOP + 12,
              right: 24,
              backgroundColor: accentColor,
              transform: [{ scale: composeFabScale }],
            },
          ]}
          activeOpacity={0.82}
        >
          <Ionicons name="create-outline" size={24} color="#fff" />
        </TouchableOpacity>
      )}

    </>
  );
}

const pill = StyleSheet.create({
  fab: {
    position: "absolute",
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    elevation: 5,
    shadowColor: "#000",
    shadowOpacity: 0.24,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 3 },
  },
  actionFab: {
    position: "absolute",
    width: 142,
    height: 44,
    borderRadius: 22,
    flexDirection: "row",
    paddingLeft: 14,
    paddingRight: 4,
    justifyContent: "space-between",
    alignItems: "center",
  },
  actionLabel: {
    flex: 1,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  actionLabelText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: 0,
    right: 0,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    zIndex: 10,
  },
  badgeText: {
    color: "#fff",
    fontSize: 9,
    fontFamily: "Inter_700Bold",
    lineHeight: 12,
  },
});

const TAB_BAR_BACKGROUND = () => null;

function ClassicTabLayout({ isLoggedIn }: { isLoggedIn: boolean }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const pathname = usePathname() || "/";
  const isCanvas = isDesktopChatsCanvas(pathname, width);
  // expo-router's web tab view keeps every visited scene mounted as a plain
  // View, so a transparent chats scene would let the route you just left show
  // through. Hide the inactive scenes while the chats canvas is on screen;
  // everywhere else they keep the opaque background that already covers them.
  const otherSceneStyle = isCanvas
    ? ({ display: "none" } as const)
    : { backgroundColor: colors.background };
  // The bar is hidden on every route; keeping these options referentially
  // stable stops the navigator from re-applying them to all five tabs on
  // every navigation.
  const screenOptions = useMemo<React.ComponentProps<typeof Tabs>["screenOptions"]>(
    () => ({
      headerShown: false,
      animation: "none",
      sceneStyle: { backgroundColor: isCanvas ? "transparent" : colors.background },
      tabBarStyle: {
        display: "none",
        backgroundColor: "transparent",
        elevation: 0,
        ...Platform.select({ web: {}, default: { shadowOpacity: 0 } }),
        borderTopWidth: 0,
      },
      tabBarBackground: TAB_BAR_BACKGROUND,
    }),
    [isCanvas, colors.background],
  );
  return (
    <Tabs
      screenOptions={screenOptions}
    >
      <Tabs.Screen name="index"         options={{ href: null }} />
      <Tabs.Screen name="chats"         options={{ href: isLoggedIn ? undefined : null }} />
      {/* Feed stays public: guests have no other tab, and the root back
          handler sends them here, so hiding it left the navigator empty. */}
      <Tabs.Screen name="discover"      options={{ lazy: true, sceneStyle: otherSceneStyle }} />
      <Tabs.Screen name="shorts"        options={{ href: isLoggedIn ? undefined : null, lazy: true, sceneStyle: otherSceneStyle }} />
      {/* Linkable (no href: null) so a /search navigation resolves while the
          user is inside the tabs; the screen only redirects to AfuSearch. The
          bar itself is hidden on every route, so it never adds a tab. */}
      <Tabs.Screen name="search"        options={{ sceneStyle: otherSceneStyle }} />
      {/* Registered (not href: null) so /contacts and /communities resolve.
          The native tab bar is hidden on every route, so neither tab shows. */}
      <Tabs.Screen name="contacts"      options={{ sceneStyle: otherSceneStyle }} />
      <Tabs.Screen name="communities"   options={{ sceneStyle: otherSceneStyle }} />
      <Tabs.Screen name="apps"          options={{ href: isLoggedIn ? undefined : null, lazy: true, sceneStyle: otherSceneStyle }} />
      <Tabs.Screen name="me"            options={{ href: isLoggedIn ? undefined : null, lazy: true, sceneStyle: otherSceneStyle }} />
    </Tabs>
  );
}

export default function TabLayout() {
  const { session, profile, loading, user, isAuthenticated, authSettled } = useAuth();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const pathname = usePathname() || "/";
  // Desktop chats paints the canvas itself; this wrapper must not cover it.
  const isCanvas = isDesktopChatsCanvas(pathname, width);
  const isLoggedIn     = !!session || !!user;
  const prevSessionRef = useRef<Session | null>(null);

  // Profile setup gate. A definite "unfinished" (server profile or the durable
  // device record) keeps every tab closed; an unknown account is treated as
  // unfinished rather than guessed into the chats. Without a live session the
  // account is sent to sign-in, since setup cannot be saved unauthenticated.
  const onboardingStatus = getOnboardingGateStatus(
    user?.id ?? session?.user?.id,
    profile?.onboarding_completed,
    loading,
  );
  const gateAction = getOnboardingGateAction(onboardingStatus, isAuthenticated);
  const gateBlocked = gateAction === "onboarding" || gateAction === "login";

  useEffect(() => {
    if (loading) return;
    const isFullySignedOut = session === null && user === null;
    if (prevSessionRef.current !== null && isFullySignedOut) {
      safeRouter.replace("/(auth)/login");
    }
    prevSessionRef.current = session;
  }, [session, user, loading]);

  useEffect(() => {
    if (loading || !authSettled) return;
    if (gateAction === "onboarding") {
      safeRouter.replace("/onboarding");
    } else if (gateAction === "login") {
      safeRouter.replace("/(auth)/login");
    }
  }, [gateAction, loading, authSettled]);

  const isRedirecting =
    (!loading && prevSessionRef.current !== null && !isLoggedIn) ||
    (!loading && isLoggedIn && gateBlocked);

  if (loading || isRedirecting) {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  return (
    <TabSwipeProvider>
      <View style={{ flex: 1, backgroundColor: isCanvas ? "transparent" : colors.background }}>
        {/* Keyed by login state so the navigator is rebuilt when the session
            arrives instead of mutating its route names in place, which made
            React Navigation warn about an unhandled ROUTE_NAMES_CHANGED. */}
        <ClassicTabLayout key={isLoggedIn ? "signed-in" : "signed-out"} isLoggedIn={isLoggedIn} />

        {isLoggedIn && (
          <Security2FABanner userId={user?.id} />
        )}
      </View>
    </TabSwipeProvider>
  );
}
