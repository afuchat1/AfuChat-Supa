import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const cache = new Map<string, boolean>();
const pending = new Map<string, Promise<void>>();
const listeners = new Map<string, Set<() => void>>();

function notify(userId: string) {
  listeners.get(userId)?.forEach((listener) => listener());
}

function fetchPlatinumStatus(userId: string): Promise<void> {
  if (cache.has(userId)) return Promise.resolve();
  if (pending.has(userId)) return pending.get(userId)!;

  const request = Promise.resolve(
    supabase
      .from("user_subscriptions")
      .select("subscription_plans(tier)")
      .eq("user_id", userId)
      .eq("is_active", true)
      .then(
        ({ data }) => (data ?? []).some((subscription: any) => subscription.subscription_plans?.tier === "platinum"),
        () => false,
      ),
  )
    .then((isPlatinum) => {
      cache.set(userId, isPlatinum);
      pending.delete(userId);
      notify(userId);
    })
    .catch(() => {
      cache.set(userId, false);
      pending.delete(userId);
      notify(userId);
    });

  pending.set(userId, request);
  return request;
}

export function usePlatinumStatus(userId: string | null | undefined): boolean {
  const [isPlatinum, setIsPlatinum] = useState(() =>
    userId ? cache.get(userId) ?? false : false
  );

  useEffect(() => {
    if (!userId) {
      setIsPlatinum(false);
      return;
    }

    if (cache.has(userId)) {
      setIsPlatinum(cache.get(userId)!);
      return;
    }

    setIsPlatinum(false);
    let mounted = true;
    const listener = () => {
      if (mounted) setIsPlatinum(cache.get(userId) ?? false);
    };

    if (!listeners.has(userId)) listeners.set(userId, new Set());
    listeners.get(userId)!.add(listener);
    void fetchPlatinumStatus(userId);

    return () => {
      listeners.get(userId)?.delete(listener);
      mounted = false;
    };
  }, [userId]);

  return isPlatinum;
}
