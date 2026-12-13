import { useEffect } from "react";
import { usePathname } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { safeRouter } from "@/lib/navUtils";
import {
  getOnboardingGateAction,
  getOnboardingGateStatus,
} from "@/lib/onboardingState";

const ONBOARDING_ROUTE = "/onboarding";
const LOGIN_ROUTE = "/(auth)/login";

// The only places a signed-in user may stand while profile setup is unfinished:
// the setup flow itself, plus the signed-out surfaces so they can leave.
const ALLOWED_WHILE_PENDING = [
  ONBOARDING_ROUTE,
  "/welcome",
  "/language-select",
  "/login",
  "/register",
  "/auth",
  "/reset-password",
  "/forgot-password",
  "/callback",
  "/oauth",
];

function isAllowedWhilePending(pathname: string): boolean {
  if (!pathname) return true;
  // The root handoff owns boot routing; index.tsx applies the same gate.
  if (pathname === "/" || pathname === "/index") return true;
  return ALLOWED_WHILE_PENDING.some(
    (allowed) => pathname === allowed || pathname.startsWith(`${allowed}/`),
  );
}

function isAuthRoute(pathname: string): boolean {
  if (!pathname) return true;
  return ALLOWED_WHILE_PENDING.some(
    (allowed) =>
      allowed !== ONBOARDING_ROUTE &&
      (pathname === allowed || pathname.startsWith(`${allowed}/`)),
  );
}

/**
 * Account-level route gate. Mounted once in the root layout so every entry
 * point — tabs, direct URLs, deep links, notifications — passes through it.
 *
 * While a signed-in account has not finished profile setup, any app route is
 * replaced with /onboarding. Without a live session the same account is sent
 * to sign-in, because setup cannot be saved unauthenticated — that is what
 * turned a stale local profile into an endless onboarding loop.
 *
 * The server profile is mirrored into durable device storage by AuthContext,
 * so the decision also survives a cold start without waiting for the network.
 */
export function OnboardingRouteGuard() {
  const { user, profile, loading, isAuthenticated, authSettled } = useAuth();
  const pathname = usePathname();
  const userId = user?.id ?? null;
  const status = getOnboardingGateStatus(
    userId,
    profile?.onboarding_completed,
    loading,
  );
  const action = getOnboardingGateAction(status, isAuthenticated);

  useEffect(() => {
    if (loading || !authSettled || !userId) return;
    if (action === "wait" || action === "allow") return;

    if (action === "onboarding") {
      if (isAllowedWhilePending(pathname)) return;
      safeRouter.replace(ONBOARDING_ROUTE);
      return;
    }

    if (isAuthRoute(pathname)) return;
    safeRouter.replace(LOGIN_ROUTE);
  }, [loading, authSettled, userId, action, pathname]);

  return null;
}
