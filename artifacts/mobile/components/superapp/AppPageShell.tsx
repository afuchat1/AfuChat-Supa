import React from "react";
import { BackHandler, Platform, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/hooks/useTheme";
import { useGlobalMusicPlayer } from "@/components/GlobalMusicPlayer";
import AppBottomNav, { appNavReservedSpace, type AppNavItem } from "./AppBottomNav";
import type { FullAppId } from "@/lib/superapp/appRouteIds";
import { normalizeAppNavKey as normalizeRouteNavKey } from "@/lib/superapp/appNavigation";
import { activateApp, appHasEarlierScreen, appRouteHref, backWithinApp, deactivateApp, recordAppRoute } from "@/lib/superapp/appHistory";
import { armAppBackHistory, armAppBackSentinel, releaseAppBackHistory } from "@/lib/superapp/appBackHistory";
import { setAppBackHandler } from "@/lib/backNavigation";

export type { FullAppId } from "@/lib/superapp/appRouteIds";

const NAV: Record<FullAppId, AppNavItem[]> = {
  afupay: [
    { key: "home", label: "Overview", icon: "wallet-outline", href: "/app/afupay" },
    { key: "history", label: "Activity", icon: "receipt-outline", href: "/app/afupay?section=history" },
    { key: "topup", label: "Top up", icon: "add-circle-outline", href: "/app/afupay?section=topup" },
    { key: "requests", label: "Requests", icon: "arrow-down-circle-outline", href: "/app/afupay?section=requests" },
  ],
  afumarket: [
    { key: "browse", label: "Browse", icon: "storefront-outline", href: "/app/afumarket" },
    { key: "cart", label: "Cart", icon: "cart-outline", href: "/app/afumarket?section=cart" },
    { key: "orders", label: "Orders", icon: "receipt-outline", href: "/app/afumarket?section=orders" },
    { key: "sell", label: "Sell", icon: "pricetag-outline", href: "/app/afumarket?section=apply-seller" },
  ],
  afubusiness: [
    { key: "home", label: "Overview", icon: "home-outline", href: "/app/afubusiness" },
    { key: "analytics", label: "Analytics", icon: "bar-chart-outline", href: "/app/afubusiness?section=analytics" },
    { key: "products", label: "Products", icon: "pricetag-outline", href: "/app/afubusiness?section=products" },
    { key: "orders", label: "Orders", icon: "receipt-outline", href: "/app/afubusiness?section=orders" },
  ],
  afusearch: [],
  afufreelance: [
    { key: "browse", label: "Browse", icon: "search-outline", href: "/app/afufreelance" },
    { key: "post-gig", label: "Post a gig", icon: "add-circle-outline", href: "/app/afufreelance?section=post-gig" },
  ],
  afufiles: [
    { key: "library", label: "Library", icon: "folder-outline", href: "/app/afufiles" },
  ],
  afugifts: [
    { key: "gifts", label: "My gifts", icon: "gift-outline", href: "/app/afugifts" },
    { key: "marketplace", label: "Marketplace", icon: "storefront-outline", href: "/app/afugifts?section=marketplace" },
  ],
  afuevents: [
    { key: "upcoming", label: "Upcoming", icon: "calendar-outline", href: "/app/afuevents" },
    { key: "online", label: "Online", icon: "globe-outline", href: "/app/afuevents?section=online" },
    { key: "free", label: "Free", icon: "ticket-outline", href: "/app/afuevents?section=free" },
  ],
  afumatch: [
    { key: "discover", label: "Discover", icon: "heart-outline", href: "/app/afumatch" },
    { key: "matches", label: "My matches", icon: "people-outline", href: "/app/afumatch?section=matches" },
    { key: "preferences", label: "Preferences", icon: "options-outline", href: "/app/afumatch?section=preferences" },
  ],
  afucollections: [
    { key: "collections", label: "Collections", icon: "albums-outline", href: "/app/afucollections" },
  ],
  afuusernames: [
    { key: "market", label: "Market", icon: "storefront-outline", href: "/app/afuusernames" },
    { key: "owned", label: "Owned", icon: "at-outline", href: "/app/afuusernames?section=owned" },
    { key: "mine", label: "My listings", icon: "pricetag-outline", href: "/app/afuusernames?section=mine" },
  ],
  afuqr: [
    { key: "scan", label: "Scan", icon: "qr-code-outline", href: "/app/afuqr" },
  ],
  afusaved: [
    { key: "saved", label: "Saved", icon: "bookmark-outline", href: "/app/afusaved" },
  ],
  afumusic: [
    { key: "discover", label: "Explore", icon: "compass-outline", activeIcon: "compass", href: "/app/afumusic" },
    { key: "library", label: "My Music", icon: "albums-outline", activeIcon: "albums", href: "/app/afumusic?section=library" },
    { key: "offline", label: "Downloads", icon: "cloud-download-outline", activeIcon: "cloud-download", href: "/app/afumusic?section=offline" },
    { key: "studio", label: "Studio", icon: "musical-notes-outline", activeIcon: "musical-notes", href: "/app/afumusic?section=studio" },
  ],
  afufootball: [
    { key: "live", label: "Matchday", icon: "football-outline", activeIcon: "football", href: "/app/afufootball" },
    { key: "competitions", label: "Leagues", icon: "trophy-outline", activeIcon: "trophy", href: "/app/afufootball?section=competitions" },
    { key: "followed", label: "Following", icon: "bookmark-outline", activeIcon: "bookmark", href: "/app/afufootball?section=followed" },
    { key: "search", label: "Search", icon: "search-outline", activeIcon: "search", href: "/app/afufootball?section=search" },
  ],
};

// App modules own their in-flow header and back control. The shell places the
// shared floating navigation over pages that define app destinations.

export function getAppNav(appId: FullAppId) {
  const items = NAV[appId];
  // Offline music caching uses the native file cache and is not available in browsers.
  return appId === "afumusic" && Platform.OS === "web"
    ? items.filter((item) => item.key !== "offline")
    : items;
}

export function normalizeAppNavKey(appId: FullAppId, section?: string) {
  return normalizeRouteNavKey(appId, section, Platform.OS === "web" ? "web" : "native");
}

type Props = {
  appId: FullAppId;
  activeKey?: string;
  showNav?: boolean;
  children: React.ReactNode;
};

export default function AppPageShell({ appId, activeKey, showNav = true, children }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { activeMusic } = useGlobalMusicPlayer();
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const section = Array.isArray(params.section) ? params.section[0] : params.section;
  const items = getAppNav(appId);
  const shouldShowNav = showNav && items.length > 1;
  // The pill floats above the screen, so its height is reserved for the app's
  // content. Without this the last rows of every list scroll under the bar.
  const navSpace = shouldShowNav
    ? appNavReservedSpace(insets.bottom, Boolean(activeMusic))
    : 0;

  // Record the app's own screens so its back controls can return through them
  // instead of closing the app on the first press.
  React.useEffect(() => {
    activateApp(appId, (href) => router.replace(href as any));
    setAppBackHandler(backWithinApp);
    return () => {
      setAppBackHandler(null);
      deactivateApp(appId);
    };
  }, [appId]);

  React.useEffect(() => {
    recordAppRoute(appId, appRouteHref(appId, section));
    // Once there is a screen behind this one, a browser back press belongs to
    // the app instead of leaving it.
    if (appHasEarlierScreen()) armAppBackSentinel();
  }, [appId, section]);

  // System back returns through the app's own screens first: the hardware
  // button on Android, the browser's own back control on the web.
  React.useEffect(() => {
    if (Platform.OS === "web") {
      armAppBackHistory();
      return () => releaseAppBackHistory();
    }
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => backWithinApp());
    return () => subscription.remove();
  }, [appId]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ flex: 1, minHeight: 0, position: "relative", paddingBottom: navSpace }}>
        {children}
      </View>
      {shouldShowNav && <AppBottomNav appId={appId} items={items} activeKey={activeKey} />}
    </View>
  );
}