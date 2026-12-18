import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import AppPageShell, { getAppNav, normalizeAppNavKey } from "@/components/superapp/AppPageShell";
import { isFullAppId, type FullAppId } from "@/lib/superapp/appRouteIds";
import AfuPayApp from "@/modules/afupay";
import AfuMarketApp from "@/modules/afumarket";
import AfuBusinessApp from "@/modules/afubusiness";
import AfuFreelanceApp from "@/modules/afufreelance";
import FreelanceDetailScreen from "@/app/freelance/[id]";
import AfuCollectionsApp from "@/modules/afucollections";
import AfuEventsApp from "@/modules/afuevents";
import AfuUsernamesApp from "@/modules/afuusernames";
import QRScannerScreen from "@/app/qr-scanner";
import AfuSavedApp from "@/modules/afusaved";
import { SearchScreen } from "@/app/(tabs)/search";
import FileManagerScreen from "@/app/file-manager";
import GiftsScreen from "@/app/gifts";
import GiftMarketplaceScreen from "@/app/gifts/marketplace";
import MatchScreen from "@/app/match";
import MatchPreferencesScreen from "@/app/match/preferences";
import CartScreen from "@/app/shop/cart";
import MyOrdersScreen from "@/app/shop/my-orders";
import ShopManageScreen from "@/app/shop/manage";
import SellerApplyScreen from "@/app/shop/apply";
import StoreStorefrontScreen from "@/app/shop/[userId]";
import ProductDetailScreen from "@/app/shop/product/[id]";
import OrderDetailScreen from "@/app/shop/order/[id]";
import MatchConversationScreen from "@/app/match/[id]";
import MatchOnboardingScreen from "@/app/match/onboarding";
import MatchProfileScreen from "@/app/match/profile";
import MatchSettingsScreen from "@/app/match/settings";
import MatchViewProfileScreen from "@/app/match/view-profile";
import BillsScreen from "@/app/mini-programs/bills";
import AirtimeScreen from "@/app/mini-programs/airtime";
import DataBundlesScreen from "@/app/mini-programs/data-bundles";
import FeeDetailsScreen from "@/app/mini-programs/fee-details";
import HotelsScreen from "@/app/mini-programs/hotels";
import TicketsScreen from "@/app/mini-programs/tickets";
import TransferScreen from "@/app/mini-programs/transfer";
import MoneyRequestScreen from "@/app/wallet/request";
import AfuMusicApp from "@/modules/afumusic";
import { AfuFootballApp, FootballSearchScreen, FootballSettingsScreen } from "@/modules/afufootball";
import {
  cacheMusicTrackOffline,
  getMusicPlaybackUri,
  listCreatorMusicTracks,
  listMusicTracks,
  listOfflineMusicTracks,
  publishMusicTrack,
  purchaseMusicTrack,
  removeMusicTrack,
  removeMusicTrackOffline,
  searchMusicTracks,
  updateMusicTrack,
} from "@/lib/afuMusic";
import { useAuth } from "@/context/AuthContext";
import { isVerifiedCreator } from "@/lib/creatorEntitlements";
import { safeRouter } from "@/lib/navUtils";
import { showAlert } from "@/lib/alert";
import { loginRouteWithNext } from "@/lib/authRedirectTarget";

function AppContent({
  appId,
  section,
  params,
}: {
  appId: FullAppId;
  section?: string;
  params: Record<string, string>;
}) {
  switch (appId) {
    case "afupay":
      if (section === "bills") return <BillsScreen />;
      if (section === "airtime") return <AirtimeScreen />;
      if (section === "data-bundles") return <DataBundlesScreen />;
      if (section === "fee-details") return <FeeDetailsScreen />;
      if (section === "hotels") return <HotelsScreen />;
      if (section === "tickets") return <TicketsScreen />;
      if (section === "transfer") return <TransferScreen />;
      if (section === "request") return <MoneyRequestScreen />;
      return (
        <AfuPayApp
          initialView={section as any}
          initialRecipientId={params.initialRecipientId ?? params.recipientId}
          paymentReference={params.paymentReference}
        />
      );
    case "afumarket":
      if (section === "cart") return <CartScreen embedded />;
      if (section === "orders") return <MyOrdersScreen embedded />;
      if (section === "manage") return <ShopManageScreen />;
      if (section === "apply") return <SellerApplyScreen />;
      if (section === "storefront") return <StoreStorefrontScreen />;
      if (section === "product") return <ProductDetailScreen />;
      if (section === "order") return <OrderDetailScreen />;
      return <AfuMarketApp initialScreen={section as any} />;
    case "afubusiness":
      return <AfuBusinessApp initialScreen={section as any} />;
    case "afusearch":
      return <SearchScreen title="AfuSearch" initialTab={section as any} hasAppBottomNav={false} />;
    case "afufreelance":
      if (section === "detail") return <FreelanceDetailScreen />;
      return <AfuFreelanceApp initialScreen={section as any} />;
    case "afufiles":
      return <FileManagerScreen />;
    case "afugifts":
      if (section === "marketplace") return <GiftMarketplaceScreen embedded />;
      return <GiftsScreen />;
    case "afuevents":
      return <AfuEventsApp initialTab={section as any} />;
    case "afumatch":
      if (section === "preferences") return <MatchPreferencesScreen embedded />;
      if (section === "settings") return <MatchSettingsScreen embedded />;
      if (section === "profile") return <MatchProfileScreen />;
      if (section === "onboarding") return <MatchOnboardingScreen />;
      if (section === "view-profile") return <MatchViewProfileScreen />;
      if (section === "conversation") return <MatchConversationScreen />;
      return <MatchScreen initialTab={section as any} />;
    case "afucollections":
      return <AfuCollectionsApp />;
    case "afuusernames":
      return <AfuUsernamesApp initialTab={section as any} />;
    case "afuqr":
      // Keep the Apps-directory scanner in sync with the standalone scanner.
      // The canonical screen resolves AfuChat QR codes to native profile,
      // Send Money, and Request Money actions instead of opening the web URL.
      return <QRScannerScreen />;
    case "afusaved":
      return <AfuSavedApp />;
    case "afumusic":
      return <ConnectedAfuMusic initialSection={section} />;
    case "afufootball":
      if (section === "search") return <FootballSearchScreen embedded />;
      if (section === "settings") return <FootballSettingsScreen embedded />;
      return <AfuFootballApp initialSection={section} />;
  }
}

export default function FullAppRoute() {
  const params = useLocalSearchParams<{
    appId?: string;
    section?: string;
    initialRecipientId?: string;
    recipientId?: string;
    paymentReference?: string;
  }>();
  const rawId = Array.isArray(params.appId) ? params.appId[0] : params.appId;
  const section = Array.isArray(params.section) ? params.section[0] : params.section;
  const routeParams = Object.fromEntries(
    Object.entries(params).flatMap(([key, value]) => {
      const normalized = Array.isArray(value) ? value[0] : value;
      return normalized == null ? [] : [[key, normalized]];
    }),
  ) as Record<string, string>;
  if (!rawId || !isFullAppId(rawId)) return <Redirect href="/apps" />;
  return (
    <AppPageShell appId={rawId} activeKey={normalizeAppNavKey(rawId, section)} showNav={rawId !== "afupay"}>
      <AppSectionStack key={rawId} appId={rawId} section={section} params={routeParams} />
    </AppPageShell>
  );
}

/**
 * Apps whose bottom-nav destinations are separate screens (AfuMarket's Cart,
 * Orders and Sell, AfuGifts' Marketplace) keep every visited tab mounted, so a
 * tab change behaves like the main tab bar instead of opening a new page and
 * losing the scroll position of the screen you left.
 *
 * Apps that switch sections inside one module are not listed: they already keep
 * their instance, and mounting one per section would duplicate the module.
 */
const TAB_KEEP_ALIVE_APPS: ReadonlySet<string> = new Set(["afumarket", "afugifts"]);

const HOME_SECTION_KEY = "__home__";

function navSectionOf(href: string | undefined): string {
  const queryIndex = href ? href.indexOf("?") : -1;
  if (queryIndex < 0) return HOME_SECTION_KEY;
  return new URLSearchParams(href!.slice(queryIndex + 1)).get("section") ?? HOME_SECTION_KEY;
}

function AppSectionStack({
  appId,
  section,
  params,
}: {
  appId: FullAppId;
  section?: string;
  params: Record<string, string>;
}) {
  const keepAlive = TAB_KEEP_ALIVE_APPS.has(appId);
  const activeKey = section ?? HOME_SECTION_KEY;
  const navKeys = useMemo(() => new Set(getAppNav(appId).map((item) => navSectionOf(item.href))), [appId]);
  // Detail screens (a product, an order, a settings page) are never kept: they
  // belong to the tab they were opened from and close on the way back.
  const onTab = navKeys.has(activeKey);
  const [visited, setVisited] = useState<string[]>(() => (onTab ? [activeKey] : []));

  useEffect(() => {
    if (!keepAlive || !onTab) return;
    setVisited((prev) => (prev.includes(activeKey) ? prev : [...prev, activeKey]));
  }, [keepAlive, onTab, activeKey]);

  if (!keepAlive) return <AppContent appId={appId} section={section} params={params} />;

  return (
    <>
      {visited.map((key) => (
        <View
          key={key}
          style={{ flex: 1, display: onTab && key === activeKey ? "flex" : "none" }}
        >
          <AppContent
            appId={appId}
            section={key === HOME_SECTION_KEY ? undefined : key}
            params={params}
          />
        </View>
      ))}
      {!onTab && <AppContent appId={appId} section={section} params={params} />}
    </>
  );
}

function ConnectedAfuMusic({ initialSection }: { initialSection?: string }) {
  const { profile, subscription, refreshProfile, isAuthenticated } = useAuth();
  const canMonetize = isVerifiedCreator(profile?.is_verified, subscription);
  // Guests browse the public catalog; listening needs an account.
  const requireSignIn = useCallback(() => {
    showAlert("Sign in to listen", "Create a free account or sign in to play music on AfuMusic.", [
      { text: "Not now", style: "cancel" },
      { text: "Sign in", onPress: () => safeRouter.push(loginRouteWithNext("/app/afumusic")) },
    ]);
  }, []);
  return (
    <AfuMusicApp
      initialSection={(initialSection as any) || "discover"}
      onRequireSignIn={isAuthenticated ? undefined : requireSignIn}
      onBack={isAuthenticated ? undefined : () => safeRouter.replace("/welcome")}
      acoinBalance={profile?.acoin}
      onBrowse={listMusicTracks}
      onListStudio={listCreatorMusicTracks}
      onSearch={searchMusicTracks}
      onPurchase={async (track) => {
        const result = await purchaseMusicTrack(track.id);
        await refreshProfile();
        return { alreadyOwned: result.alreadyOwned };
      }}
      onCache={cacheMusicTrackOffline}
      onRemoveCache={removeMusicTrackOffline}
      onListOffline={listOfflineMusicTracks}
      onResolveAudio={getMusicPlaybackUri}
      onUpload={publishMusicTrack}
      onUpdateUpload={updateMusicTrack}
      onDeleteUpload={removeMusicTrack}
      onOpenWallet={() => safeRouter.push("/app/afupay")}
      onOpenPlans={() => safeRouter.push("/premium")}
      canMonetize={canMonetize}
    />
  );
}