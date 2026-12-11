/**
 * Keeps `storyAvailabilityStore` in sync with the server: which users have a
 * live story and how many of those stories this viewer already opened.
 *
 * Headless — it renders nothing. Avatars and their press handlers read the
 * module store directly, so they stay correct on every screen without each one
 * querying stories itself.
 */
import { useCallback, useEffect, useLayoutEffect } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { getViewedUserIds, hydrateViewedUsers, subscribeStoryViewed } from "@/lib/storyViewedStore";
import {
  markUserStoriesSeen,
  setStoryAvailability,
  setStoryViewerId,
  type StoryAvailability,
} from "@/lib/storyAvailabilityStore";

/** Safety net in case a realtime event is missed while the app was asleep. */
const REFRESH_INTERVAL_MS = 120_000;

export function StoryAvailabilityProvider() {
  const { user } = useAuth();
  const viewerId = user?.id ?? null;

  const load = useCallback(async () => {
    await hydrateViewedUsers();
    try {
      const { data, error } = await supabase
        .from("stories")
        .select("id, user_id, privacy")
        .gt("expires_at", new Date().toISOString())
        .limit(500);
      if (error) throw error;

      const rows = ((data ?? []) as any[]).filter(
        (story) => story.user_id === viewerId || story.privacy === "everyone",
      );
      const storyIds = rows.map((story) => story.id).filter(Boolean);

      let viewedIds = new Set<string>();
      if (viewerId && storyIds.length) {
        const { data: views } = await supabase
          .from("story_views")
          .select("story_id")
          .eq("viewer_id", viewerId)
          .in("story_id", storyIds);
        viewedIds = new Set(((views ?? []) as any[]).map((view) => view.story_id));
      }

      // Server-side views decide what is seen; a new story from someone the
      // viewer finished earlier must light their ring up again, so the local
      // "finished this user" marker is only used when there is no session.
      const locallyViewed = getViewedUserIds();
      const next = new Map<string, StoryAvailability>();
      for (const row of rows) {
        const entry = next.get(row.user_id) ?? { storyCount: 0, seenCount: 0 };
        entry.storyCount += 1;
        const seen = viewedIds.has(row.id) || (!viewerId && locallyViewed.has(row.user_id));
        if (seen) entry.seenCount += 1;
        next.set(row.user_id, entry);
      }
      setStoryAvailability(next);
    } catch {
      // Offline or blocked: keep the last known rings instead of clearing them.
    }
  }, [viewerId]);

  // Own avatars stay ring-free (Me tab, own profile, own posts). Layout effect
  // so the viewer's own ring never paints for a frame on first mount.
  useLayoutEffect(() => {
    setStoryViewerId(viewerId);
  }, [viewerId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A new story from someone already viewed must light their ring up again.
  useEffect(() => {
    const stale = supabase.getChannels().find((ch) => ch.topic === "realtime:story-availability");
    if (stale) supabase.removeChannel(stale);

    const channel = supabase
      .channel("story-availability")
      .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, () => {
        void load();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  // Opening the viewer marks a user as seen — update every ring immediately.
  useEffect(() => subscribeStoryViewed(() => markUserStoriesSeen(getViewedUserIds())), []);

  useEffect(() => {
    const timer = setInterval(() => {
      void load();
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [load]);

  return null;
}
