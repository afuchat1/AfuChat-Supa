// ─── Onboarding completion state ──────────────────────────────────────────────
// One durable, per-account record of whether profile setup is finished.
//
// The server profile is the source of truth, but it only answers after a
// network round-trip. Every successful profile read — and the completion step
// itself — mirrors that answer here, so a cold start can decide instantly:
//   • a finished account is never sent back through onboarding
//   • an unfinished account can never slip into the chats
//
// Web: localStorage (via the MMKV wrapper) so a refresh keeps the answer.
// Native: MMKV, with an AsyncStorage backup for the memory-store fallback.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { storage } from "./storage/mmkv";

const KEY_PREFIX = "onboarding_completed_";
const memory = new Map<string, boolean>();

export type OnboardingGateStatus = "inactive" | "checking" | "pending" | "complete";

/**
 * What the app should do for the current gate state:
 *  • allow      — profile setup is finished, render app routes
 *  • wait       — bootstrap still deciding
 *  • onboarding — signed-in account with setup unfinished
 *  • login      — setup unfinished and no live session: the account must sign
 *                 in before setup can be saved, so send them to sign-in instead
 *                 of trapping them in a form that cannot submit
 */
export type OnboardingGateAction = "allow" | "wait" | "onboarding" | "login";

export function getOnboardingGateAction(
  status: OnboardingGateStatus,
  authenticated: boolean,
): OnboardingGateAction {
  if (status === "complete" || status === "inactive") return "allow";
  if (status === "checking") return "wait";
  return authenticated ? "onboarding" : "login";
}

const keyFor = (userId: string) => `${KEY_PREFIX}${userId}`;

/** Synchronous read (MMKV / localStorage / in-session mirror). null = unknown. */
export function readOnboardingCompleted(userId?: string | null): boolean | null {
  if (!userId) return null;
  const cached = memory.get(userId);
  if (cached !== undefined) return cached;
  try {
    const stored = storage.getBoolean(keyFor(userId));
    if (typeof stored === "boolean") {
      memory.set(userId, stored);
      return stored;
    }
  } catch {}
  return null;
}

/** Read with the AsyncStorage backup as a fallback. null = no record yet. */
export async function hydrateOnboardingCompleted(
  userId?: string | null,
): Promise<boolean | null> {
  const sync = readOnboardingCompleted(userId);
  if (sync !== null || !userId) return sync;
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    if (raw === "1" || raw === "0") {
      const completed = raw === "1";
      memory.set(userId, completed);
      try { storage.setBoolean(keyFor(userId), completed); } catch {}
      return completed;
    }
  } catch {}
  return null;
}

/** Persist the answer for this account on this device. */
export function setOnboardingCompleted(
  userId: string | null | undefined,
  completed: boolean,
): void {
  if (!userId) return;
  memory.set(userId, completed);
  try { storage.setBoolean(keyFor(userId), completed); } catch {}
  AsyncStorage.setItem(keyFor(userId), completed ? "1" : "0").catch(() => {});
}

/** Forget this account's record (sign-out / account switch). */
export function clearOnboardingCompleted(userId?: string | null): void {
  if (!userId) return;
  memory.delete(userId);
  try { storage.delete(keyFor(userId)); } catch {}
  AsyncStorage.removeItem(keyFor(userId)).catch(() => {});
}

/**
 * Combine the server profile with the device record.
 * A server answer always wins; the device record only fills a missing one.
 */
export function resolveOnboardingCompleted(
  userId: string | null | undefined,
  profileOnboardingCompleted: boolean | null | undefined,
): boolean | null {
  if (profileOnboardingCompleted === true) return true;
  if (profileOnboardingCompleted === false) return false;
  return readOnboardingCompleted(userId);
}

/**
 * Gate state for a signed-in user:
 *  • complete  — profile setup finished, app routes allowed
 *  • pending   — setup unfinished (or unknown), app routes must not render
 *  • checking  — auth/profile bootstrap still running
 *  • inactive  — nobody signed in
 */
export function getOnboardingGateStatus(
  userId: string | null | undefined,
  profileOnboardingCompleted: boolean | null | undefined,
  loading: boolean,
): OnboardingGateStatus {
  if (!userId) return "inactive";
  const resolved = resolveOnboardingCompleted(userId, profileOnboardingCompleted);
  if (resolved === true) return "complete";
  if (resolved === false) return "pending";
  // Neither the server nor this device knows yet. While bootstrap runs the
  // answer may still arrive; afterwards the account is treated as unfinished
  // so the chats can never be reached on a guess.
  return loading ? "checking" : "pending";
}
