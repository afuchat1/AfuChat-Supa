import React, { useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { usePathname } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/hooks/useTheme";
import { useLanguage } from "@/context/LanguageContext";
import { safeRouter } from "@/lib/navUtils";
import { Avatar } from "@/components/ui/Avatar";
import AfuLogo from "@/components/ui/AfuLogo";
import { ChatsListPanel } from "@/app/(tabs)/index";
import ChatsCanvas from "@/components/web/ChatsCanvas";

export const DESKTOP_SHELL_BREAKPOINT = 980;

const NAV_ITEMS = [
  { route: "/(tabs)/chats", label: "Chat", icon: "chatbubbles" },
  { route: "/(tabs)/discover", label: "Discover", icon: "compass" },
  { route: "/(tabs)/shorts", label: "Shorts", icon: "play-circle" },
  { route: "/(tabs)/apps", label: "Apps", icon: "grid" },
  { route: "/settings", label: "Settings", icon: "settings" },
] as const;

// Routes that own the whole viewport (calls, stories, players, cameras) or are
// part of the signed-out flow. The shell never wraps these.
const IMMERSIVE_PREFIXES = [
  "/call/",
  "/stories/",
  "/video/",
  "/moments/",
  "/qr-scanner",
  "/payment-return",
];
const PUBLIC_PREFIXES = [
  "/login",
  "/register",
  "/reset-password",
  "/welcome",
  "/onboarding",
  "/privacy",
  "/terms",
  "/about",
  "/help",
  "/support",
  "/contact",
  "/company",
  "/article",
];

function normalizePath(pathname: string): string {
  if (pathname === "/" || pathname === "/(tabs)" || pathname === "/(tabs)/index") {
    return "/(tabs)/chats";
  }
  // Chat info opens where the conversation sits, so it keeps the chat rail.
  if (pathname === "/chats" || pathname.startsWith("/chat/") || pathname.startsWith("/chat-info/")) {
    return "/(tabs)/chats";
  }
  if (pathname === "/discover") return "/(tabs)/discover";
  if (pathname === "/shorts") return "/(tabs)/shorts";
  if (pathname === "/communities") return "/(tabs)/communities";
  if (pathname === "/apps") return "/(tabs)/apps";
  if (pathname === "/me") return "/(tabs)/me";
  if (pathname === "/search") return "/(tabs)/search";
  // Settings sub-pages keep the Settings entry active in the sidebar.
  if (pathname === "/settings" || pathname.startsWith("/settings/")) return "/settings";
  return pathname;
}

function routeTitle(pathname: string): string {
  if (pathname.startsWith("/chat/")) return "Chat";
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/search")) return "Search";
  if (pathname.startsWith("/app/")) return "App";
  if (pathname === "/me") return "Me";
  const active = NAV_ITEMS.find((item) => normalizePath(pathname) === item.route);
  return active?.label ?? "AfuChat";
}

function matchesPrefix(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(prefix));
}

export default function DesktopShell({ children }: { children: React.ReactNode }) {
  const { width } = useWindowDimensions();
  const pathname = usePathname() || "/";
  const { colors, isDark } = useTheme();
  const { user, session, profile } = useAuth();
  const { t } = useLanguage();
  const [isNavExpanded, setIsNavExpanded] = useState(true);

  const isDesktop = width >= DESKTOP_SHELL_BREAKPOINT;
  const isSignedIn = !!session?.user || !!user;
  const shouldShow =
    isDesktop &&
    isSignedIn &&
    !matchesPrefix(pathname, PUBLIC_PREFIXES) &&
    !matchesPrefix(pathname, IMMERSIVE_PREFIXES);

  const normalizedPath = normalizePath(pathname);
  const title = routeTitle(pathname);
  // The chats surfaces (list and conversation) render their own in-card header,
  // so the shell header is hidden there and the chat card spans the full height
  // of the menu card.
  const isChatsSurface = normalizedPath === "/(tabs)/chats";
  // The profile page also floats on the chats canvas as its own raised card.
  const isMeSurface = normalizedPath === "/(tabs)/me";
  const activeRoute = useMemo(
    () => NAV_ITEMS.find((item) => item.route === normalizedPath)?.route,
    [normalizedPath],
  );

  // The navigation guard owns history: leaving a page (a conversation, a
  // sub-page) replaces it, so the sidebar always navigates and never stacks a
  // route the guard would have erased.
  const goToRoute = (route: string) => {
    safeRouter.navigate(route as any);
  };

  if (!shouldShow) return <>{children}</>;

  return (
    <View style={[styles.shell, { backgroundColor: colors.background }]}>
      {/* Chats sits on the onboarding/auth canvas, spread across the full display. */}
      {isChatsSurface || isMeSurface ? <ChatsCanvas /> : null}
      <View
        style={[
          styles.sidebar,
          isNavExpanded ? styles.sidebarExpanded : styles.sidebarCollapsed,
          { backgroundColor: isDark ? colors.surface : colors.card },
        ]}
      >
        <View style={[styles.brandRow, !isNavExpanded && styles.brandRowCollapsed]}>
          {isNavExpanded && <View style={styles.brandSpacer} />}
          <View
            style={[
              styles.brandIdentity,
              isNavExpanded && styles.brandIdentityCentered,
              !isNavExpanded && styles.brandIdentityCollapsed,
            ]}
          >
            <View style={[styles.brandIconWrap, !isNavExpanded && styles.brandIconWrapCollapsed]}>
              <AfuLogo size={isNavExpanded ? 28 : 24} color={isDark ? "#fff" : colors.accent} />
            </View>
            {isNavExpanded && (
              <Text
                style={[styles.brandName, { color: colors.text }]}
                numberOfLines={1}
                ellipsizeMode="clip"
              >
                Afu<Text style={{ color: colors.accent }}>Chat</Text>
              </Text>
            )}
          </View>
          <Pressable
            onPress={() => setIsNavExpanded((expanded) => !expanded)}
            accessibilityRole="button"
            accessibilityLabel={isNavExpanded ? "Collapse navigation" : "Expand navigation"}
            accessibilityState={{ expanded: isNavExpanded }}
            style={({ pressed }) => [
              styles.collapseButton,
              !isNavExpanded && styles.collapseButtonCollapsed,
              { backgroundColor: colors.backgroundSecondary },
              pressed && { opacity: 0.7 },
            ]}
          >
            <Ionicons
              name={isNavExpanded ? "chevron-back-outline" : "chevron-forward-outline"}
              size={isNavExpanded ? 16 : 14}
              color={colors.textSecondary}
            />
          </Pressable>
        </View>

        <ScrollView
          style={styles.navScroll}
          contentContainerStyle={styles.navContent}
          showsVerticalScrollIndicator={false}
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeRoute === item.route;
            return (
              <Pressable
                key={item.route}
                onPress={() => goToRoute(item.route)}
                accessibilityRole="button"
                accessibilityLabel={t(item.label)}
                accessibilityState={{ selected: isActive }}
                style={({ pressed }) => [
                  styles.navItem,
                  !isNavExpanded && styles.navItemCollapsed,
                  isActive && { backgroundColor: colors.accent + "18" },
                  pressed && { opacity: 0.72 },
                ]}
              >
                <View
                  style={[
                    styles.navIconWrap,
                    isActive && { backgroundColor: colors.accent },
                  ]}
                >
                  <Ionicons
                    name={item.icon as any}
                    size={18}
                    color={isActive ? "#fff" : colors.text}
                  />
                </View>
                {isNavExpanded && (
                  <Text
                    style={[
                      styles.navLabel,
                      { color: isActive ? colors.accent : colors.text },
                    ]}
                    numberOfLines={1}
                  >
                    {t(item.label)}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </ScrollView>

        <View
          style={[
            styles.sidebarFooter,
            !isNavExpanded && styles.sidebarFooterCollapsed,
          ]}
        >
          <Pressable
            onPress={() => goToRoute("/(tabs)/me")}
            accessibilityRole="button"
            accessibilityLabel="Open profile"
            style={({ pressed }) => [
              styles.profileRow,
              pressed && { opacity: 0.72 },
            ]}
          >
            <Avatar
              uri={profile?.avatar_url}
              name={profile?.display_name || "Me"}
              size={34}
              userId={user?.id}
            />
            {isNavExpanded && (
              <>
                <View style={styles.profileCopy}>
                  <Text style={[styles.profileName, { color: colors.text }]} numberOfLines={1}>
                    {profile?.display_name || "Your profile"}
                  </Text>
                  <Text style={[styles.profileStatus, { color: colors.textMuted }]} numberOfLines={1}>
                    @{profile?.handle || "you"}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={15} color={colors.textMuted} />
              </>
            )}
          </Pressable>
        </View>
      </View>

      <View style={styles.workspace}>
        {!isChatsSurface && !isMeSurface && (
        <View style={styles.topBar}>
          <View style={styles.topBarCopy}>
            <Text style={[styles.topBarTitle, { color: colors.text }]} numberOfLines={1}>
              {t(title)}
            </Text>
          </View>
          <View style={styles.topBarActions}>
            <Pressable
              onPress={() => safeRouter.push("/search" as any)}
              accessibilityRole="button"
              accessibilityLabel="Search"
              style={({ pressed }) => [
                styles.topBarButton,
                { backgroundColor: colors.backgroundSecondary },
                pressed && { opacity: 0.7 },
              ]}
            >
              <Ionicons name="search-outline" size={18} color={colors.textSecondary} />
            </Pressable>
            <Pressable
              onPress={() => safeRouter.push("/settings" as any)}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              style={({ pressed }) => [
                styles.topBarButton,
                { backgroundColor: colors.backgroundSecondary },
                pressed && { opacity: 0.7 },
              ]}
            >
              <Ionicons name="settings-outline" size={18} color={colors.textSecondary} />
            </Pressable>
          </View>
        </View>
        )}

        <View style={styles.contentArea}>
          {isChatsSurface ? (
            <View style={styles.masterDetail}>
              <View style={[styles.chatRail, { backgroundColor: isDark ? colors.surface : colors.card }]}>
                <ChatsListPanel />
              </View>
              <View style={styles.detailPane}>{children}</View>
            </View>
          ) : isMeSurface ? (
            <View style={[styles.floatingCard, { backgroundColor: isDark ? colors.surface : colors.card }]}>
              {children}
            </View>
          ) : (
            <View style={styles.detailPane}>{children}</View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, minHeight: 0, flexDirection: "row" },
  sidebar: {
    flexShrink: 0,
    marginVertical: 12,
    marginLeft: 12,
    borderRadius: 18,
    paddingTop: 10,
    overflow: "hidden",
    ...({ transition: "width 180ms ease, background-color 180ms ease" } as any),
    ...({ boxShadow: "0 8px 24px rgba(56,45,29,0.10)" } as any),
  },
  sidebarExpanded: { width: 208 },
  sidebarCollapsed: { width: 92 },
  brandRow: {
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 11,
    gap: 6,
  },
  // Collapsed: the logo stays in the middle of the bar; the toggle is pinned
  // to the side so it neither shifts the logo nor sits on top of it.
  brandRowCollapsed: {
    justifyContent: "center",
    paddingHorizontal: 7,
  },
  brandIdentity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
    flex: 1,
  },
  brandIdentityCentered: { justifyContent: "center" },
  brandIdentityCollapsed: { justifyContent: "center" },
  // Balances the collapse button so the logo + name read as centered.
  brandSpacer: { width: 24, flexShrink: 0 },
  // The mark reads larger than the wordmark beside it.
  brandIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  brandIconWrapCollapsed: { width: 30, height: 30, borderRadius: 9 },
  brandName: {
    fontSize: 16,
    lineHeight: 21,
    fontFamily: "Inter_700Bold",
    flexShrink: 0,
    whiteSpace: "nowrap",
  } as any,
  collapseButton: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer" as any,
    flexShrink: 0,
  },
  collapseButtonCollapsed: {
    position: "absolute",
    right: 4,
    top: 11,
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  navScroll: { flex: 1, minHeight: 0, marginTop: 14 },
  navContent: { paddingHorizontal: 10, paddingBottom: 12 },
  navItem: {
    minHeight: 40,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    marginBottom: 2,
    gap: 10,
    cursor: "pointer" as any,
  },
  navItemCollapsed: {
    justifyContent: "center",
    paddingHorizontal: 0,
  },
  navIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  navLabel: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 17, fontFamily: "Inter_700Bold" },
  sidebarFooter: { paddingHorizontal: 10, paddingTop: 8, paddingBottom: 10 },
  sidebarFooterCollapsed: { paddingHorizontal: 7, alignItems: "center" },
  profileRow: {
    borderRadius: 10,
    padding: 5,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    cursor: "pointer" as any,
  },
  profileCopy: { flex: 1, minWidth: 0 },
  profileName: { fontSize: 12, lineHeight: 16, fontFamily: "Inter_600SemiBold" },
  profileStatus: { fontSize: 10, lineHeight: 13, marginTop: 1 },
  workspace: { flex: 1, minWidth: 0, minHeight: 0 },
  topBar: {
    minHeight: 64,
    paddingHorizontal: 24,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
  topBarCopy: { flex: 1, minWidth: 0 },
  topBarTitle: { fontSize: 19, lineHeight: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
  topBarActions: { flexDirection: "row", gap: 8 },
  topBarButton: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer" as any,
  },
  contentArea: { flex: 1, minHeight: 0 },
  masterDetail: { flex: 1, flexDirection: "row", minWidth: 0 },
  // The chat list sits on the same raised card as the sidebar, with a margin
  // so it reads as separate from the menu.
  chatRail: {
    width: 344,
    flexShrink: 0,
    marginVertical: 12,
    marginLeft: 12,
    borderRadius: 18,
    overflow: "hidden",
    ...({ boxShadow: "0 8px 24px rgba(56,45,29,0.10)" } as any),
  },
  // The profile page floats on the same canvas, with the same margins and
  // raised-card treatment as the chat list.
  floatingCard: {
    flex: 1,
    minHeight: 0,
    marginVertical: 12,
    marginLeft: 12,
    marginRight: 12,
    borderRadius: 18,
    overflow: "hidden",
    ...({ boxShadow: "0 8px 24px rgba(56,45,29,0.10)" } as any),
  },
  detailPane: { flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden" },
});
