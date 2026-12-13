import { useEffect, useRef, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { Linking } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "@/context/AuthContext";
import { getCachedProfileSync, getCachedUserId } from "@/lib/offlineStore";
import { resolveOnboardingCompleted } from "@/lib/onboardingState";
import { storage, KEYS } from "@/lib/storage/mmkv";
import { safeRouter } from "@/lib/navUtils";
import { handleIncomingUrl, isAfuChatDeepLink } from "@/lib/deepLinkHandler";
import { LANGUAGE_PREFERENCE_KEY } from "@/context/LanguageContext";
import { getGoogleAuthDestination } from "@/lib/googleOAuth";

export default function IndexScreen() {
  const { session, profile, loading, user, isAuthenticated, authSettled } = useAuth();
  const redirected = useRef(false);
  const knownIdentityRef = useRef(false);
  knownIdentityRef.current = Boolean(getCachedUserId() || user?.id || session?.user?.id);
  const [initialUrlChecked, setInitialUrlChecked] = useState(false);
  const [initialDeepLinkPending, setInitialDeepLinkPending] = useState(false);
  const [languageChecked, setLanguageChecked] = useState(false);
  const [languageSelected, setLanguageSelected] = useState(false);
  const { handle, googleAuth, error, error_description } = useLocalSearchParams<{
    handle?: string;
    googleAuth?: string;
    error?: string;
    error_description?: string;
  }>();
  const isGoogleOAuthReturn = googleAuth === "1";
  const googleOAuthError = error_description || error;
  const hasKnownIdentity = Boolean(getCachedUserId() || user?.id || session?.user?.id);

  // Durable device answer, used whenever the server profile has not arrived.
  const cachedProfile = getCachedProfileSync() as
    | { id?: string; onboarding_completed?: boolean }
    | null;
  const activeUserId = session?.user?.id ?? user?.id ?? getCachedUserId() ?? null;
  const onboardingCompleted = resolveOnboardingCompleted(
    activeUserId,
    profile?.onboarding_completed ?? cachedProfile?.onboarding_completed,
  );

  // Cached returning users go straight to the chat shell instead of waiting
  // for language and initial-URL checks. The root deep-link gate still handles
  // any incoming AfuChat action after navigation is ready.
  useEffect(() => {
    if (!hasKnownIdentity || handle || isGoogleOAuthReturn || redirected.current) return;
    // A finished account can go straight home; anything else must wait for the
    // session answer so setup/sign-in is decided with the real auth state.
    if (!authSettled && onboardingCompleted !== true) return;
    redirected.current = true;
    safeRouter.replace(
      onboardingCompleted === false
        ? isAuthenticated ? "/onboarding" : "/(auth)/login"
        : "/(tabs)/chats",
    );
  }, [hasKnownIdentity, handle, isGoogleOAuthReturn, onboardingCompleted, authSettled, isAuthenticated]);

  // Browser OAuth returns to the app root. Keep the callback marker out of the
  // ordinary cached-user redirect so new Google users reach profile setup.
  useEffect(() => {
    if (!isGoogleOAuthReturn || loading || redirected.current) return;
    if (googleOAuthError) {
      redirected.current = true;
      safeRouter.replace("/(auth)/login");
      return;
    }
    const authenticatedUserId = session?.user?.id;
    if (!authenticatedUserId) return;

    let active = true;
    void getGoogleAuthDestination(authenticatedUserId)
      .then((destination) => {
        if (!active || redirected.current) return;
        redirected.current = true;
        safeRouter.replace(destination as any);
      })
      .catch(() => {
        if (!active || redirected.current) return;
        redirected.current = true;
        safeRouter.replace("/onboarding");
      });
    return () => {
      active = false;
    };
  }, [isGoogleOAuthReturn, googleOAuthError, loading, session?.user?.id]);

  useEffect(() => {
    let mounted = true;
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const finish = (deepLinkPending: boolean) => {
      if (!mounted || settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      setInitialDeepLinkPending(deepLinkPending);
      setInitialUrlChecked(true);
    };
    // A native Linking bridge can stall during Android startup. The root
    // deep-link gate still owns navigation; this bound only prevents the
    // ordinary index route from remaining blank indefinitely.
    timeout = setTimeout(() => finish(false), 2500);
    Linking.getInitialURL().then(async (url) => {
      if (!mounted || settled) return;
      let deepLinkPending = false;
      if (isAfuChatDeepLink(url)) {
        // Resolve the action only to stop the ordinary boot redirect from
        // racing the root deep-link gate, which owns actual navigation.
        deepLinkPending = !!(await handleIncomingUrl(url, { persistJoin: false }));
      }
      finish(deepLinkPending);
    }).catch(() => finish(false));
    return () => {
      mounted = false;
      if (timeout) clearTimeout(timeout);
    };
  }, []);

  // Language is the first-run gate. It runs before auth and onboarding
  // routing so a new user can understand the welcome experience.
  useEffect(() => {
    let mounted = true;
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const finish = (selected: boolean) => {
      if (!mounted || settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      setLanguageSelected(selected);
      setLanguageChecked(true);
    };
    // If durable preference storage is slow, let returning users reach their
    // cached app shell and send first-run users through the language gate.
    timeout = setTimeout(() => finish(knownIdentityRef.current), 2500);
    AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)
      .then((stored) => {
        finish(!!stored && stored !== "none");
      })
      .catch(() => finish(knownIdentityRef.current));
    return () => {
      mounted = false;
      if (timeout) clearTimeout(timeout);
    };
  }, []);

  function doRedirect(
    hasSession: boolean,
    profileReady: boolean,
    profileOnboarded: boolean | undefined,
  ) {
    if (redirected.current) return;
    const cachedId  = getCachedUserId();
    // Profile setup gate: the live profile wins, the durable device record
    // answers when the profile has not loaded yet. Only a definite "finished"
    // reaches the app shell.
    const onboardingDone = resolveOnboardingCompleted(
      session?.user?.id ?? user?.id ?? cachedId ?? null,
      profileReady ? profileOnboarded : cachedProfile?.onboarding_completed,
    );
    // Never decide setup vs sign-in before Supabase has answered: the
    // cached-identity fast path can release the UI while a real session is
    // still restoring. A finished account may route home immediately.
    if (!authSettled && onboardingDone !== true) return;

    // Unfinished setup needs a live session to save; without one, sign in
    // instead of showing a form that cannot submit.
    const destination =
      onboardingDone === false
        ? isAuthenticated ? "/onboarding" : "/(auth)/login"
        : "/(tabs)/chats";
    // Three signals for "user is logged in" — any one is sufficient:
    //  1. hasSession   — Supabase returned a live session this boot
    //  2. cachedId     — MMKV (or its AsyncStorage backup) has a user ID
    //  3. user?.id     — AuthContext already set a synthetic user from SecureStore
    //     (happens when MMKV fell back to memory store but SecureStore still had tokens)
    const isLoggedIn = hasSession || Boolean(cachedId) || Boolean(user?.id);

    // Not logged in — show welcome onboarding first, then login
    if (!isLoggedIn) {
      redirected.current = true;
      const welcomeSeen = (() => { try { return storage.getBoolean(KEYS.ONBOARDING_DONE); } catch { return false; } })();
      safeRouter.replace(welcomeSeen ? "/(auth)/login" : "/welcome");
      return;
    }

    // Known returning user — go home INSTANTLY.
    // Use cachedId OR user?.id so SecureStore-restored sessions also skip the wait.
    if (cachedId || user?.id) {
      redirected.current = true;
      safeRouter.replace(destination);
      return;
    }

    // Brand-new sign-in (no cached ID yet): wait for profile before routing
    if (hasSession && !profileReady) return;

    redirected.current = true;
    safeRouter.replace(destination);
  }

  // Handle ?handle= query param for web profile deep links
  useEffect(() => {
    if (!languageChecked || !initialUrlChecked || !handle || redirected.current || loading) return;
    if (!languageSelected) {
      redirected.current = true;
      safeRouter.replace("/welcome");
      return;
    }
    redirected.current = true;
    safeRouter.replace(`/${handle}` as any);
  }, [handle, loading, initialUrlChecked, languageChecked, languageSelected]);

  // Main routing — fires whenever auth state resolves
  useEffect(() => {
    if (!languageChecked || !initialUrlChecked || loading) return;
    if (handle || isGoogleOAuthReturn || initialDeepLinkPending) return;
    if (!languageSelected) {
      if (!redirected.current) {
        redirected.current = true;
        safeRouter.replace("/welcome");
      }
      return;
    }
    doRedirect(
      !!session,
      !!profile,
      profile?.onboarding_completed,
    );
  }, [session, profile, loading, handle, isGoogleOAuthReturn, user?.id, initialUrlChecked, initialDeepLinkPending, languageChecked, languageSelected, authSettled, isAuthenticated]);

  // Safety net: if auth takes too long, route based on cached/in-memory state.
  //
  // Extended to 2 500 ms (was 600 ms) so the slow-path (getSession → AsyncStorage
  // backup → SecureStore refresh) has time to complete before we make a routing
  // decision. On a cold start with no MMKV data but a valid SecureStore token the
  // getSession + setSession + TOKEN_REFRESHED round-trip can easily take 1–2 s on
  // a slow network or right after a device reboot.
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (!languageChecked || !initialUrlChecked) return;
      // If auth already resolved, the main effect owns navigation. The old
      // timer could still redirect just after a slow Android auth restore and
      // replace a valid destination with Welcome/Chats.
      if (redirected.current || !loading || !authSettled || isGoogleOAuthReturn || initialDeepLinkPending) return;
      if (!languageSelected) {
        redirected.current = true;
        safeRouter.replace("/welcome");
      } else if (handle) {
        redirected.current = true;
        safeRouter.replace(`/${handle}` as any);
      } else if (getCachedUserId() || user?.id) {
        redirected.current = true;
        safeRouter.replace(
          resolveOnboardingCompleted(
            user?.id ?? getCachedUserId() ?? null,
            profile?.onboarding_completed ?? cachedProfile?.onboarding_completed,
          ) === false
            ? "/onboarding"
            : "/(tabs)/chats",
        );
      } else {
        redirected.current = true;
        const onboardingDone = (() => { try { return storage.getBoolean(KEYS.ONBOARDING_DONE); } catch { return false; } })();
        safeRouter.replace(onboardingDone ? "/(auth)/login" : "/welcome");
      }
    }, 2500);

    return () => clearTimeout(timeout);
  }, [handle, loading, isGoogleOAuthReturn, user?.id, initialUrlChecked, initialDeepLinkPending, languageChecked, languageSelected]);

  // This route is only a navigation handoff. Keep it visually empty while
  // the redirect effects resolve; never show a branded loader or block the
  // destination with a separate loading screen.
  return null;
}
