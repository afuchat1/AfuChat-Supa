/**
 * AfuFootball data layer.
 *
 * Thin wrappers over the shared query cache so every football screen renders
 * from cache instantly and shares one in-flight request per key. All requests
 * go through the `football-data` edge function; the screens only ask for the
 * actions the current provider plan actually serves.
 */
import { useCallback, useState } from "react";
import {
  getFootballData,
  isFootballSessionError,
  listFootballFollows,
  toggleFootballFollow,
  type FootballAction,
  type FootballData,
  type FootballFollow,
} from "@/lib/afuFootball";
import { useQueryCache } from "@/lib/hooks/useQueryCache";
import { queryCacheInvalidate } from "@/lib/storage/queryCache";

export type FootballRecord = Record<string, any>;
export type FootballQueryState<T> = {
  result: FootballData<T> | null;
  error: string | null;
  /** The stored session was refused; the screen asks the user to sign in. */
  sessionExpired?: boolean;
};

export const COMPETITIONS_KEY = "football:competitions";
export const FOLLOWS_KEY = "football:follows";

export function useFootballQuery<T = FootballRecord>(
  key: string,
  action: FootballAction,
  params: Record<string, string | number | boolean | undefined> = {},
  enabled = true,
) {
  const query = useQueryCache<FootballQueryState<T>>(
    key,
    async () => {
      try {
        return { result: await getFootballData<T>(action, params), error: null };
      } catch (error) {
        return {
          result: null,
          error: error instanceof Error ? error.message : "Football data is unavailable.",
          sessionExpired: isFootballSessionError(error),
        };
      }
    },
    { enabled, ttlMs: 90_000 },
  );

  const refresh = useCallback(async () => {
    queryCacheInvalidate(key);
    await query.refresh();
  }, [key, query.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    ...query,
    result: query.data?.result ?? null,
    error: query.data?.error ?? null,
    sessionExpired: query.data?.sessionExpired ?? false,
    refresh,
  };
}

export function useFollows() {
  const query = useQueryCache<{ items: FootballFollow[]; error: string | null }>(
    FOLLOWS_KEY,
    async () => {
      try {
        return { items: await listFootballFollows(), error: null };
      } catch (error) {
        return {
          items: [],
          error: error instanceof Error ? error.message : "Could not load followed teams.",
        };
      }
    },
    { ttlMs: 60_000 },
  );

  const refresh = useCallback(async () => {
    queryCacheInvalidate(FOLLOWS_KEY);
    await query.refresh();
  }, [query.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    ...query,
    items: query.data?.items ?? [],
    error: query.data?.error ?? null,
    refresh,
  };
}

/** Follow / unfollow one team or competition, shared by every row that shows it. */
export function useFollowToggle() {
  const [busyId, setBusyId] = useState<string | null>(null);

  const toggle = useCallback(
    async (
      entity: { id?: string | number; name?: string; logo?: string | null },
      entityType: "team" | "league",
      isFollowing: boolean,
    ) => {
      if (!entity?.id) return;
      const entityId = String(entity.id);
      setBusyId(entityId);
      try {
        await toggleFootballFollow(
          {
            entity_type: entityType,
            entity_id: entityId,
            entity_name: entity.name ?? entityType,
            entity_logo: entity.logo ?? null,
          },
          isFollowing,
        );
        queryCacheInvalidate(FOLLOWS_KEY);
      } finally {
        setBusyId(null);
      }
    },
    [],
  );

  return { busyId, toggle };
}

// ── Formatting ────────────────────────────────────────────────────────────────

const LIVE_CODES = ["1H", "2H", "HT", "ET", "P", "LIVE", "INT"];
const FINISHED_CODES = ["FT", "AET", "PEN"];

export function isLive(item: FootballRecord) {
  return LIVE_CODES.includes(item?.fixture?.status?.short);
}

export function isFinished(item: FootballRecord) {
  return FINISHED_CODES.includes(item?.fixture?.status?.short);
}

export function kickoffTime(iso?: string) {
  if (!iso) return "TBC";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "TBC";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Short right-hand status: live minute, full-time, or kick-off time. */
export function statusLabel(item: FootballRecord) {
  const status = item?.fixture?.status;
  if (isLive(item)) {
    if (status?.short === "HT") return "HT";
    if (status?.elapsed != null) return `${status.elapsed}'`;
    return "LIVE";
  }
  if (isFinished(item)) return "FT";
  return kickoffTime(item?.fixture?.date);
}

export function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

export function weekdayLabel(date: Date) {
  return date.toLocaleDateString([], { weekday: "short" });
}

export function dayNumber(date: Date) {
  return String(date.getDate());
}

export function longDateLabel(date: Date) {
  return date.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
}

export function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export function shareLink(path: string) {
  return `afuchat://${path.replace(/^\/+/, "")}`;
}

export function fixtureRows(response: FootballRecord[] | undefined) {
  return (response ?? []).filter((row) => row?.fixture?.id != null);
}

/** One card per competition, in the order the provider returned them. */
export function groupFixtures(items: FootballRecord[]) {
  const groups = new Map<string, { key: string; league: FootballRecord; items: FootballRecord[] }>();
  for (const item of items) {
    const league = item.league ?? {};
    const key = String(league.id ?? league.name ?? "other");
    const existing = groups.get(key);
    if (existing) existing.items.push(item);
    else groups.set(key, { key, league, items: [item] });
  }
  return [...groups.values()];
}
