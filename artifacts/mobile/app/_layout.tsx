import { markStartupPhase, setCrashReporterUserId, setCrashNotificationHandler, formatCrashErrorDetails, redactCrashText } from "@/lib/crashReporter";
import "react-native-gesture-handler";
import "@/lib/navigationGuard";
import * as SplashScreen from "expo-splash-screen";

// Keep the native splash visible until we explicitly hide it
SplashScreen.preventAutoHideAsync().catch(() => {});
import { showAlert } from "@/lib/alert";
markStartupPhase("primary");

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { AppState, BackHandler, I18nManager, Image, Linking, LogBox, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { runAfterIdle } from "@/lib/runAfterIdle";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardProvider } from "@/components/KeyboardControllerCompat";
import { router, Stack, useGlobalSearchParams, usePathname, useRootNavigationState } from "expo-router";
import { setCurrentPage, resolvePageInfo } from "@/lib/pageTracker";
import { StatusBar, setStatusBarHidden, setStatusBarStyle } from "expo-status-bar";
import * as Font from "expo-font";
import { useTheme } from "@/hooks/useTheme";
import { refreshAllPermissions } from "@/lib/permissionsManager";

import { handleIncomingUrl } from "@/lib/deepLinkHandler";
import { verifyDeepLinks } from "@/lib/deepLinkVerifier";
import { incomingLinkEventKey, RecentEventGate } from "@/lib/navigationDedupe";
import { updateCurrentRoute } from "@/lib/navigationGuard";
import { BASE44_PREVIEW_MODE } from "@/lib/env";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from "@expo-google-fonts/inter";

// Use the same bundled Inter family on every platform. Font loading is
// non-blocking for the web UI; native keeps the branded splash visible briefly
// so the complete app switches to Inter together rather than rendering pages
// with a mixture of loaded and fallback font faces.
const APP_FONTS = {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} as Parameters<typeof Font.useFonts>[0];

import { AuthProvider, useAuth } from "@/context/AuthContext";
import { CallProvider } from "@/context/CallContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { AppAccentProvider } from "@/context/AppAccentContext";
import { LanguageProvider } from "@/context/LanguageContext";
import { AdvancedFeaturesProvider } from "@/context/AdvancedFeaturesContext";
import { ChatPreferencesProvider } from "@/context/ChatPreferencesContext";
import { DataModeProvider } from "@/context/DataModeContext";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ToastContainer } from "@/components/ui/ToastContainer";
import AlertModal from "@/components/ui/AlertModal";
import { GlobalInboxListener } from "@/components/GlobalInboxListener";
import { IncomingCallModal } from "@/components/IncomingCallModal";
import PushNotificationManager from "@/components/PushNotificationManager";
import PlayStoreUpdateManager from "@/components/PlayStoreUpdateManager";
import { initActivityTracker } from "@/lib/activityTracker";
import { MiniAppRuntimeProvider } from "@/lib/superapp/MiniAppRuntime";
import { GlobalMusicBar, GlobalMusicPlayerProvider } from "@/components/GlobalMusicPlayer";
import { getAppNav } from "@/components/superapp/AppPageShell";
import { CompactTabBar, normalizeTabPath } from "./(tabs)/_tabLayout";
import { AnimationGuardInit } from "@/components/AnimationGuardInit";
import NativeShareShortcutSync from "@/components/NativeShareShortcutSync";
import { safeRouter } from "@/lib/navUtils";
import { ShareIntentProvider, useShareIntentContext } from "expo-share-intent";
import { getNativeShareChatId } from "@/lib/nativeShareShortcuts";

// NOTE: react-native-mmkv has been downgraded to v3 (stable JSI bridge) and
// react-native-nitro-modules has been removed.  v4/Nitro caused an unrecoverable
// native crash on Android standalone builds because the Nitro C++ library had a
// JNI load-order race that no JS try/catch could intercept.  v3 uses the
// traditional synchronous JSI bridge and does not have this problem.
// Conversations pre-warm remains in the useEffect below (not at module-eval time)
// so MMKV is only accessed after the full native runtime is ready.

// Keep Android text line boxes consistent across screens while allowing the
// operating system's accessibility font-size setting to scale app content.
(Text as any).defaultProps = {
  ...((Text as any).defaultProps ?? {}),
  // Android reserves extra top/bottom font space by default. That space is
  // useful for some native text editing scenarios, but it makes icon/text
  // rows appear to have gaps behind their visible glyphs throughout the app.
  includeFontPadding: false,
};
(TextInput as any).defaultProps = {
  ...((TextInput as any).defaultProps ?? {}),
  includeFontPadding: false,
};

// AfuChat uses one consistent left-to-right interface. The selected language
// changes translated copy only; Arabic must not mirror navigation, spacing, or
// the placement of controls across the app.
I18nManager.allowRTL(false);
I18nManager.forceRTL(false);

function ActivityTrackerSync() {
  const { user, isAuthenticated } = useAuth();
  useEffect(() => {
    initActivityTracker(isAuthenticated ? user?.id ?? null : null);
  }, [isAuthenticated, user?.id]);
  return null;
}

function CrashReporterUserSync() {
  const { user, isAuthenticated } = useAuth();
  useEffect(() => {
    setCrashReporterUserId(isAuthenticated ? user?.id ?? null : null);
  }, [isAuthenticated, user?.id]);
  return null;
}

/**
 * Registers the crash notification handler so that whenever a crash is
 * captured the user immediately gets the option to report it — either by
 * email or via an in-app support ticket with the error pre-filled as the
 * subject.
 */
function CrashSupportHandler() {
  const { user } = useAuth();

  useEffect(() => {
    setCrashNotificationHandler((errorMessage: string) => {
      // Display label is capped so it fits in the alert body.
      // The full message is still sent to the support ticket.
      const displayMsg = errorMessage.length > 140
        ? errorMessage.slice(0, 137) + "…"
        : errorMessage;

      const encodedSubject = encodeURIComponent(`[AfuChat Bug] ${displayMsg}`);
      const encodedBody = encodeURIComponent(
        `Error details:\n${errorMessage}\n\nSteps to reproduce:\n\nDevice info:\n`,
      );

      showAlert(
        "Unexpected Error",
        `Something went wrong in the app.\n\n"${displayMsg}"\n\nWould you like to send a report so we can fix it?`,
        [
          {
            text: "Open Support Ticket",
            onPress: () => {
              // Small delay so the alert dismisses cleanly before navigation.
              setTimeout(() => {
                safeRouter.push({
                  pathname: "/support" as any,
                  params: {
                    // Pass the full (untruncated) error as the ticket subject.
                    errorSubject: errorMessage,
                    errorCategory: "technical",
                    errorPriority: "high",
                  },
                });
              }, 300);
            },
          },
          {
            text: "Send Email",
            onPress: () => {
              Linking.openURL(
                `mailto:support@afuchat.com?subject=${encodedSubject}&body=${encodedBody}`,
              ).catch(() => {});
            },
          },
          { text: "Dismiss", style: "cancel" },
        ],
      );
    });

    return () => { setCrashNotificationHandler(null); };
  }, [user?.id]);

  return null;
}

function PageWatcher() {
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const paramsKey = JSON.stringify(params);
  useEffect(() => {
    updateCurrentRoute(pathname, params as Record<string, unknown>);
    setCurrentPage(resolvePageInfo(pathname));
  }, [pathname, paramsKey]);
  return null;
}

/**
 * Make Android Back follow the real navigation stack.
 *
 * The listener stays mounted while the route changes so there is no gap
 * during a transition. Returning false when there is no stack entry is
 * intentional: Android may close the activity only after the user has backed
 * through every page they actually entered.
 */
function HardwareBackGuard() {
  const { session, user } = useAuth();
  const pathname = usePathname();
  const isLoggedIn = Boolean(session?.user?.id || user?.id);

  useEffect(() => {
    if (Platform.OS === "web") return;

    const fallbackRoute = isLoggedIn ? "/(tabs)/chats" : "/(tabs)/discover";
    const isAlreadyAtFallback =
      pathname === fallbackRoute ||
      (isLoggedIn && pathname === "/chats") ||
      (!isLoggedIn && pathname === "/discover");

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      // Preserve real navigation history first. Only use the role-appropriate
      // home route when the user has reached the end of the stack.
      if (router.canGoBack()) {
        router.back();
        return true;
      }

      // If already on the fallback destination, allow Android to exit normally.
      if (isAlreadyAtFallback) return false;

      // Public/guest navigation falls back to Feed; authenticated navigation
      // falls back to Chats. No extra navigation button is added to the UI.
      safeRouter.replace(fallbackRoute as any);
      return true;
    });

    return () => subscription.remove();
  }, [isLoggedIn, pathname]);

  return null;
}

// ─── AppNavigationStack ───────────────────────────────────────────────────────
// Reads the theme background so every screen card uses the real background
// colour instead of "transparent" (which causes a white flash on push/pop).
// Use a consistent directional transition globally so every pushed page
// enters from the right and every popped page reverses smoothly.
function AppNavigationStack() {
  const { colors } = useTheme();
  const bg = colors.background;
  const stack = (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: "slide_from_right",
        gestureEnabled: true,
        contentStyle: { backgroundColor: bg },
      }}
    >
      <Stack.Screen name="index"      options={{ animation: "slide_from_right", contentStyle: { backgroundColor: bg } }} />
      <Stack.Screen name="welcome"    options={{ animation: "slide_from_right", gestureEnabled: false }} />
      <Stack.Screen name="(auth)"     options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="(tabs)"     options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="payment-return" options={{ animation: "slide_from_right", gestureEnabled: true }} />
      <Stack.Screen name="apps"       options={{ animation: "slide_from_right" }} />
      {/* Mini-app sections share one route shell, so section changes should not
          transition as independent full-screen pages. */}
      <Stack.Screen
        name="app/[appId]"
        options={{
          presentation: "card",
          animation: "none",
          gestureEnabled: true,
          contentStyle: { backgroundColor: bg },
        }}
      />
      <Stack.Screen name="+not-found" />
    </Stack>
  );
  return stack;
}

// ─── Global bottom navigation ─────────────────────────────────────────────────
// Rendered at the root so the floating tab bar survives refreshes and direct
// visits to the five bottom-nav routes. Individual apps live under /app/<appId>
// and own their own routes, so the bar never follows them.
const BOTTOM_NAV_ROUTES = [
  "/(tabs)/chats",
  "/(tabs)/discover",
  "/(tabs)/shorts",
  "/(tabs)/apps",
  "/(tabs)/me",
];

function GlobalBottomNav() {
  const { session, user, profile } = useAuth();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === "web" && width >= 980;
  const onBottomNavRoute = BOTTOM_NAV_ROUTES.includes(normalizeTabPath(pathname));

  if (!(session || user) || isDesktop || !onBottomNavRoute) return null;

  return (
    <CompactTabBar
      userId={user?.id}
      avatarUrl={profile?.avatar_url}
      displayName={profile?.display_name}
    />
  );
}

// ─── Global music bar ─────────────────────────────────────────────────────────
// The player is part of the bottom chrome, never a second floating card: the
// floating tab pill and the mini-app nav render its row inside their own glass
// card. Chat screens mount the same row above their composer, and AfuSearch
// mounts it under its search field, so the shell never overlays those surfaces.
// Only routes with no bottom bar at all get the standalone card.

function GlobalMusicDock() {
  const { session, user } = useAuth();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === "web" && width >= 980;
  const appId = /^\/app\/([^/?#]+)/.exec(pathname)?.[1];
  const appNavItems = appId ? getAppNav(appId as never) : null;
  // Mini apps that define destinations render the same floating pill. AfuPay
  // hides its pill, so the player falls back to the standalone card there.
  const appNavVisible =
    Array.isArray(appNavItems) && appNavItems.length > 1 && appId !== "afupay";
  const navVisible =
    Boolean(session || user) && !isDesktop &&
    (BOTTOM_NAV_ROUTES.includes(normalizeTabPath(pathname)) ||
      appNavVisible ||
      pathname.startsWith("/file-manager"));

  // The chat composer renders the bar inside its own input container, AfuSearch
  // renders it under its search field, and full-screen surfaces (video feed,
  // story viewer/camera, calls) own the whole screen, so the shell never
  // overlays them.
  const ownsMusicBar =
    ["/chat/", "/video/", "/stories/", "/call/"].some((prefix) => pathname.startsWith(prefix)) ||
    pathname.startsWith("/app/afusearch");
  if (ownsMusicBar) return null;

  // The floating pill owns the player row on routes that show it, so the shell
  // only docks a standalone card where the page has no bottom bar.
  if (navVisible) return null;

  return <GlobalMusicBar bottomOffset={Math.max(insets.bottom, 8)} />;
}

function ThemedStatusBar() {
  const { isDark } = useTheme();
  const pathname = usePathname();
  const statusBarStyle = isDark ? "light" : "dark";
  const isProfileRoute =
    pathname === "/me" ||
    pathname === "/(tabs)/me" ||
    pathname === "/profile-private" ||
    pathname.startsWith("/contact/");
  // The camera composer is intentionally immersive. Every other route owns a
  // visible status bar. Profile screens set their own bar style because their
  // cover image, rather than the app theme, determines the readable contrast.
  const isImmersiveRoute = pathname === "/moments/create-video";

  useEffect(() => {
    if (Platform.OS === "web") return;
    if (!isProfileRoute) setStatusBarStyle(statusBarStyle, false);
    setStatusBarHidden(isImmersiveRoute, "none");
  }, [isImmersiveRoute, isProfileRoute, statusBarStyle]);

  if (isProfileRoute) return null;
  return (
    <StatusBar
      style={statusBarStyle}
      hidden={isImmersiveRoute}
      hideTransitionAnimation="none"
      animated
    />
  );
}

function ThemedRoot({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: colors.background }}>
      {children}
    </View>
  );
}

function WebGlobalStyles() {
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const styleId = "afuchat-web-global-layout";
    if (document.getElementById(styleId)) return;

    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      html, body, #root {
        width: 100%;
        height: 100%;
        margin: 0;
      }
      /* Keep every React Native Web text style on the same bundled
         Inter family, with a consistent sans-serif fallback while it loads. */
      @font-face {
        font-family: "Inter_400Regular";
        src: local("Inter"), local("Roboto"), local("Arial");
        font-style: normal;
        font-weight: 400;
        font-display: swap;
      }
      @font-face {
        font-family: "Inter_500Medium";
        src: local("Inter Medium"), local("Roboto Medium"), local("Arial");
        font-style: normal;
        font-weight: 500;
        font-display: swap;
      }
      @font-face {
        font-family: "Inter_600SemiBold";
        src: local("Inter Semi Bold"), local("Roboto Medium"), local("Arial");
        font-style: normal;
        font-weight: 600;
        font-display: swap;
      }
      @font-face {
        font-family: "Inter_700Bold";
        src: local("Inter Bold"), local("Roboto Bold"), local("Arial");
        font-style: normal;
        font-weight: 700;
        font-display: swap;
      }
      body {
        overflow: hidden;
        font-family: "Inter_400Regular", sans-serif;
        direction: ltr;
        text-align: left;
      }
      *, *::before, *::after {
        box-sizing: border-box;
        direction: ltr;
      }
      /* AfuChat is a left-to-right interface only. React Native Web writes a
         direction class on the root when I18nManager reports RTL, and a class
         outranks the plain wildcard rule above, so text-align: start can resolve to
         the right edge and push labels off-centre across every screen. Pin the
         direction with enough weight that no direction class, browser locale or
         inherited dir attribute can flip it. */
      html, body, #root, #root * {
        direction: ltr !important;
      }
      button, input, textarea, select {
        font-family: inherit;
      }
      button, input, textarea, select,
      [role="button"], [role="radio"], [role="tab"], [role="link"], [role="textbox"] {
        border: 0 !important;
        box-shadow: none !important;
      }
      button::-moz-focus-inner, input::-moz-focus-inner {
        border: 0;
        padding: 0;
      }
    `;
    document.head.appendChild(style);
    return () => style.remove();
  }, []);

  return null;
}

function LanguageDirectionShell({ children }: { children: React.ReactNode }) {
  return <View style={styles.directionShell}>{children}</View>;
}

function IncomingShareGate({ navigationReady }: { navigationReady: boolean }) {
  const { hasShareIntent, isReady, shareIntent } = useShareIntentContext();
  const pathname = usePathname();
  const routedShareRef = useRef("");

  useEffect(() => {
    if (!hasShareIntent) {
      routedShareRef.current = "";
      return;
    }
    if (!isReady || !navigationReady || routedShareRef.current || pathname === "/share") return;

    let cancelled = false;
    void (async () => {
      const signature = [
        shareIntent.type ?? "",
        shareIntent.text ?? "",
        shareIntent.webUrl ?? "",
        ...(shareIntent.files ?? []).map((file) => file.path),
      ].join("|");
      if (!signature || cancelled) return;

      // Android Direct Share carries the selected conversation in the
      // shortcut intent. Read it before routing so the share screen can send
      // to that exact chat without asking the user to pick it again.
      const chatId = await getNativeShareChatId();
      if (cancelled) return;
      routedShareRef.current = signature;
      safeRouter.push(
        chatId
          ? { pathname: "/share", params: { chatId } } as any
          : "/share" as any,
      );
    })();

    return () => { cancelled = true; };
  }, [hasShareIntent, isReady, navigationReady, pathname, shareIntent]);

  return null;
}

/**
 * Keep launcher/widget destinations alive until auth restoration has finished.
 * A cold start can otherwise let app/index.tsx replace a valid chat target
 * with the chats tab before the deep-link event is delivered.
 */
function DeepLinkGate({ navigationReady }: { navigationReady: boolean }) {
  const { session, loading, user } = useAuth();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const pendingActionRef = useRef<any>(null);
  const handledLinksRef = useRef(new RecentEventGate(5_000, 64));
  const [pendingVersion, setPendingVersion] = useState(0);
  const authRef = useRef({ loading, signedIn: Boolean(session?.user?.id || user?.id) });
  authRef.current = { loading, signedIn: Boolean(session?.user?.id || user?.id) };

  const routeAction = useCallback((action: any) => {
    if (action?.type === "join_group") {
      const destination = { pathname: "/join/[code]", params: { code: action.code } } as any;
      if (pathnameRef.current === "/" || pathnameRef.current === "/index") safeRouter.replace(destination);
      else safeRouter.navigate(destination);
      return;
    }
    if (action?.type === "navigate") {
      // External destinations may arrive through both Expo Router's native
      // linking integration and this custom URL parser. Navigate reuses an
      // existing matching destination instead of stacking the same page.
      // Replace the root handoff (or the current chat shortcut) so index.tsx
      // cannot remain underneath the linked destination.
      const route =
        pathnameRef.current === "/" ||
        pathnameRef.current === "/index" ||
        action.path === "/chat/[id]"
          ? safeRouter.replace
          : safeRouter.navigate;
      if (action.params) {
        route({ pathname: action.path as any, params: action.params });
      } else {
        route(action.path as any);
      }
    }
  }, []);

  useEffect(() => {
    if (!navigationReady) return;
    let cancelled = false;

    const processUrl = async (url: string | null | undefined) => {
      const eventKey = incomingLinkEventKey(url);
      if (!handledLinksRef.current.claim(eventKey)) return;
      const action = await handleIncomingUrl(url ?? null);
      if (cancelled || !action) return;

      const isChatDestination = action.type === "navigate" && action.path === "/chat/[id]";
      if (isChatDestination && (authRef.current.loading || !authRef.current.signedIn)) {
        pendingActionRef.current = action;
        setPendingVersion((version) => version + 1);
        return;
      }
      routeAction(action);
    };

    // Read the launch URL once. Re-running getInitialURL whenever auth changes
    // can replay a shortcut after the normal root redirect has already fired.
    Linking.getInitialURL().then(processUrl).catch(() => {});
    const subscription = Linking.addEventListener("url", ({ url }) => {
      processUrl(url).catch(() => {});
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [navigationReady, routeAction]);

  useEffect(() => {
    const action = pendingActionRef.current;
    if (!action || loading || (!session?.user?.id && !user?.id)) return;
    pendingActionRef.current = null;
    routeAction(action);
  }, [loading, pendingVersion, routeAction, session?.user?.id, user?.id]);

  return null;
}


const GOOGLE_PLAY_LOGO = require("@/assets/images/Google_Play_logo.png");
const GOOGLE_PLAY_URL = "https://play.google.com/store/apps/details?id=com.afuchat.mobile";

function DesktopAccessBlocked() {
  const openGooglePlay = () => {
    Linking.openURL(GOOGLE_PLAY_URL).catch(() => {});
  };

  return (
    <View style={{ flex: 1, minHeight: "100vh" as any, alignItems: "center", justifyContent: "center", paddingHorizontal: 28, paddingVertical: 32, backgroundColor: "#E8E1D5" }}>
      <View style={{ width: "100%", maxWidth: 560, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: "#202226", fontSize: 36, lineHeight: 43, fontWeight: "800", textAlign: "center", letterSpacing: -0.8 }}>
          AfuChat is made for mobile
        </Text>
        <Text style={{ marginTop: 16, color: "#35383D", fontSize: 19, lineHeight: 29, fontWeight: "600", textAlign: "center", maxWidth: 480 }}>
          To use AfuChat, open it on your phone or tablet app. The desktop experience is not available yet.
        </Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Download AfuChat on Google Play"
          onPress={openGooglePlay}
          style={({ pressed }) => ({
            marginTop: 28,
            padding: 0,
            backgroundColor: "transparent",
            opacity: pressed ? 0.72 : 1,
            transform: [{ scale: pressed ? 0.96 : 1 }],
          })}
        >
          <Image source={GOOGLE_PLAY_LOGO} resizeMode="contain" style={{ width: 132, height: 132 }} />
        </Pressable>
        <Text style={{ marginTop: 24, color: "#35383D", fontSize: 17, lineHeight: 26, fontWeight: "600", textAlign: "center" }}>
          Desktop support is planned for a future update.
        </Text>
      </View>
    </View>
  );
}

function isDesktopOrTabletWebClient(): boolean {
  if (Platform.OS !== "web" || typeof navigator === "undefined") return false;

  const agent = navigator.userAgent || "";
  const platform = (navigator as any).userAgentData?.platform || navigator.platform || "";
  const touchPoints = (navigator as any).maxTouchPoints || 0;

  // iPads (including iPadOS desktop-mode, which reports itself as a Mac),
  // Android tablets, and other tablet browsers must never enter the web app.
  const ipad = /iPad/i.test(agent) || (/Macintosh|MacIntel/i.test(platform) && touchPoints > 1);
  const androidTablet = /Android/i.test(agent) && !/Mobile/i.test(agent);
  const tabletAgent = /Tablet|PlayBook|Silk/i.test(agent) || ipad || androidTablet;

  // Desktop-class operating systems are blocked even when their browser
  // spoofs a narrow viewport or a mobile user-agent string.
  const desktopPlatform = /Windows|Macintosh|MacIntel|Linux x86_64|X11|CrOS/i.test(platform);
  const desktopAgent = /Windows NT|Macintosh|X11|CrOS/i.test(agent);

  return tabletAgent || desktopPlatform || desktopAgent;
}

export default function RootLayout() {
  const { width: viewportWidth } = useWindowDimensions();
  const rootNavigationState = useRootNavigationState();
  // Preview-only bypass: the Base44 sandbox browser reports a desktop user
  // agent, so the mobile gate would hide the whole app there. Never active
  // outside the sandbox (EXPO_PUBLIC_BASE44_PREVIEW_MODE is unset in builds).
  const desktopBlocked =
    Platform.OS === "web" &&
    !BASE44_PREVIEW_MODE &&
    (viewportWidth >= 768 || isDesktopOrTabletWebClient());
  // Register the same bundled font family globally, but never make route
  // visibility depend on font loading. Until Inter is ready, every route uses
  // the platform sans-serif fallback; once ready, all routes switch together.
  Font.useFonts(APP_FONTS);

  useEffect(() => {
    if (!rootNavigationState?.key) return;
    markStartupPhase("operational");
    if (Platform.OS !== "web") {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [rootNavigationState?.key]);

  // The visual splash overlay is intentionally native-only. Explicitly hide
  // the platform splash on web as well; otherwise preventAutoHideAsync() above
  // can leave the web preview looking like a blank screen forever.
  useEffect(() => {
    if (Platform.OS === "web") {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, []);

  // Safety valve for a broken navigation bootstrap. In normal operation the
  // splash is dismissed as soon as the root navigator is ready, independently
  // of font or network activity.
  useEffect(() => {
    if (Platform.OS === "web") return;
    const timeout = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 5000);
    return () => clearTimeout(timeout);
  }, []);

  // Run deep-link route verification once in dev mode to catch any routes
  // that might accidentally fall through to [handle].tsx.
  useEffect(() => {
    if (!__DEV__) return;
    verifyDeepLinks().catch(() => {});
  }, []);

  // Refresh OS permission statuses whenever the app comes back to foreground.
  // The user may have changed a permission (camera, mic, etc.)
  // in iOS/Android Settings while the app was backgrounded.  We re-query and
  // update the MMKV cache so every screen that reads getPermissionStatus() /
  // isPermissionGranted() always sees the current state without a native
  // round-trip at call time.
  useEffect(() => {
    if (Platform.OS === "web") return;
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        refreshAllPermissions().catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);

  // Drop decoded bitmap cache after the app has been backgrounded for a short
  // time. Keep the disk cache intact so returning to the app can reuse files
  // without holding the image memory cache while Android may reclaim the app.
  useEffect(() => {
    if (Platform.OS === "web") return;
    let trimTimer: ReturnType<typeof setTimeout> | null = null;
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        if (trimTimer) clearTimeout(trimTimer);
        trimTimer = null;
        return;
      }
      if (nextState !== "background") return;
      if (trimTimer) clearTimeout(trimTimer);
      trimTimer = setTimeout(() => {
        trimTimer = null;
        void import("expo-image")
          .then(({ Image }) => Image.clearMemoryCache())
          .catch(() => {});
      }, 3_000);
    });
    return () => {
      if (trimTimer) clearTimeout(trimTimer);
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (!rootNavigationState?.key) return;
    // Do not compete with the first route for the JS/native bridge. Auth starts
    // sync only after identity restoration, while storage maintenance is delayed
    // until the first screen has had time to settle.
    let storageTimer: ReturnType<typeof setTimeout> | null = null;
    const idleTask = runAfterIdle(() => {
      // Keep maintenance out of the first route's data and interaction window.
      storageTimer = setTimeout(() => {
        if (AppState.currentState !== "active") return;
        // Keep maintenance modules out of the critical startup bundle. These
        // imports are intentionally lazy because storage/index re-exports many
        // SQLite/cache modules.
        import("@/lib/storage")
          .then(({ initDeviceStorage }) => initDeviceStorage())
          .catch(() => undefined);
      }, 4500);
    });

    return () => {
      idleTask.cancel();
      if (storageTimer) clearTimeout(storageTimer);
    };
  }, [rootNavigationState?.key]);


  if (desktopBlocked) return <DesktopAccessBlocked />;

  return (
    <ErrorBoundary FallbackComponent={BootstrapErrorFallback}>
      <ShareIntentProvider options={{ scheme: "afuchat" }}>
        <ErrorBoundary>
        <GestureHandlerRootView style={styles.root}>
          <KeyboardProvider>
          <SafeAreaProvider>
            <DataModeProvider>
              <AuthProvider>
                <ThemeProvider>
                  <ChatPreferencesProvider>
                    <AppAccentProvider>
                      <ThemedRoot>
                        <WebGlobalStyles />
                        <ThemedStatusBar />
                        {/* OOM guard: cancels all animations on app-background / memory-pressure */}
                        <AnimationGuardInit />
                        <CallProvider>
                          <ActivityTrackerSync />
                          <CrashReporterUserSync />
                          <CrashSupportHandler />
                          <PageWatcher />
                          <HardwareBackGuard />
                          <GlobalInboxListener />
                          <PushNotificationManager />
                          <PlayStoreUpdateManager />
                          <LanguageProvider>
                            <LanguageDirectionShell>
                              <AdvancedFeaturesProvider>
                                <MiniAppRuntimeProvider>
                                  <GlobalMusicPlayerProvider>
                                    <DeepLinkGate navigationReady={!!rootNavigationState?.key} />
                                    <IncomingShareGate navigationReady={!!rootNavigationState?.key} />
                                    <NativeShareShortcutSync />
                                    <AppNavigationStack />
                                    <GlobalBottomNav />
                                    <GlobalMusicDock />
                                    <IncomingCallModal />
                                    <ToastContainer />
                                    <AlertModal />
                                  </GlobalMusicPlayerProvider>
                                </MiniAppRuntimeProvider>
                              </AdvancedFeaturesProvider>
                            </LanguageDirectionShell>
                          </LanguageProvider>
                      </CallProvider>
                      </ThemedRoot>
                    </AppAccentProvider>
                  </ChatPreferencesProvider>
                </ThemeProvider>
              </AuthProvider>
            </DataModeProvider>
          </SafeAreaProvider>
          </KeyboardProvider>
        </GestureHandlerRootView>
        </ErrorBoundary>
      </ShareIntentProvider>
    </ErrorBoundary>
  );
}

function BootstrapErrorFallback({
  error,
  resetError,
  componentStack,
}: {
  error: Error;
  resetError: () => void;
  componentStack?: string;
}) {
  return (
    <View
      style={{
        flex: 1,
        justifyContent: "center",
        padding: 24,
        backgroundColor: "#F5F0E8",
      }}
    >
      <Text style={{ color: "#171717", fontSize: 20, fontWeight: "700" }}>
        AfuChat couldn’t finish starting
      </Text>
      <Text selectable style={{ color: "#9B1C1C", marginTop: 10, fontWeight: "600" }}>
        {formatCrashErrorDetails(error)}
      </Text>
      <ScrollView
        style={{ maxHeight: 320, marginTop: 14, padding: 12, backgroundColor: "#ECE7DF", borderRadius: 12 }}
        contentContainerStyle={{ gap: 8 }}
      >
        <Text style={{ color: "#333", fontWeight: "700" }}>JavaScript stack trace</Text>
        <Text selectable style={{ color: "#333", fontFamily: "monospace", fontSize: 11, lineHeight: 16 }}>
          {error.stack ? redactCrashText(error.stack).slice(0, 8000) : "No JavaScript stack trace was provided."}
        </Text>
        {componentStack ? (
          <>
            <Text style={{ color: "#333", fontWeight: "700" }}>React component stack</Text>
            <Text selectable style={{ color: "#333", fontFamily: "monospace", fontSize: 11, lineHeight: 16 }}>
              {redactCrashText(componentStack).slice(0, 4000)}
            </Text>
          </>
        ) : null}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        testID="bootstrap-retry"
        onPress={resetError}
        style={{
          alignSelf: "flex-start",
          marginTop: 20,
          paddingHorizontal: 18,
          paddingVertical: 12,
          borderRadius: 12,
          backgroundColor: "#258FE5",
        }}
      >
        <Text style={{ color: "#fff", fontWeight: "600" }}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  directionShell: { flex: 1, minHeight: 0 },
});
