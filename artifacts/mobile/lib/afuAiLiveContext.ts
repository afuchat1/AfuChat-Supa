/**
 * AfuAI live platform context.
 *
 * Gives AfuAI what it could not see before:
 *  - what is trending on AfuChat right now (searches, hashtags, popular public
 *    posts, most-played tracks)
 *  - AfuFootball: the exact live scores and upcoming fixtures, plus the teams
 *    and competitions the user follows
 *  - the user's own interest signals, mapped to the AfuChat features that
 *    serve them, so AfuAI can bring those features closer
 *  - the most-followed accounts on AfuChat and the signed-in user's own
 *    follower rank, so "who has the most followers?" and "where do I rank?"
 *    are answered from real data
 *  - today's public engagement leaderboard, so "who is trending today?" and
 *    "top creators" are answered from the platform's own counters
 *
 * Only public content and the signed-in user's own activity are read. Private
 * accounts, private chats, wallets and other users' account data never enter
 * this context. Every section fails soft: a source that is unavailable is
 * reported as unavailable, never guessed.
 */

import { supabase } from "@/lib/supabase";
import { AFUAI_BOT_ID } from "@/lib/afuAiBot";
import { getFootballData, listFootballFollows } from "@/lib/afuFootball";
import { listMusicTracks } from "@/lib/afuMusic";
import { getRankedSearchSuggestions } from "@/lib/searchEngine";
import { getActivityInterests } from "@/lib/personalization";
import { getRecentEvents } from "@/lib/activityTracker";
import { postPath } from "@/lib/postSlug";

type FootballRecord = Record<string, any>;

/** Trending and fixtures move slowly; one snapshot per minute is plenty. */
const CACHE_TTL_MS = 60_000;

const HASHTAG_RE = /#(\w{2,30})/g;
const LIVE_STATUSES = new Set(["1H", "2H", "HT", "ET", "P", "LIVE", "INT"]);
const UPCOMING_STATUSES = new Set(["NS", "TBD"]);

/** The AfuChat feature that serves each interest category. */
const INTEREST_FEATURES: Record<string, { label: string; route: string }> = {
  music:       { label: "AfuMusic",     route: "/app/afumusic" },
  sports:      { label: "AfuFootball",  route: "/app/afufootball" },
  business:    { label: "AfuBusiness",  route: "/app/afubusiness" },
  crypto:      { label: "AfuPay",       route: "/app/afupay" },
  fashion:     { label: "AfuMarket",    route: "/app/afumarket" },
  food:        { label: "AfuMarket",    route: "/app/afumarket" },
  travel:      { label: "AfuEvents",    route: "/app/afuevents" },
  education:   { label: "AfuFreelance", route: "/app/afufreelance" },
  gaming:      { label: "Discover",     route: "/discover" },
  movies:      { label: "Discover",     route: "/discover" },
  technology:  { label: "Discover",     route: "/discover" },
  reading:     { label: "Discover",     route: "/discover" },
  fitness:     { label: "Discover",     route: "/discover" },
  nature:      { label: "Discover",     route: "/discover" },
  politics:    { label: "Discover",     route: "/discover" },
  science:     { label: "Discover",     route: "/discover" },
  photography: { label: "Moments",      route: "/moments" },
  art:         { label: "Moments",      route: "/moments" },
};

const ACTION_LABELS: Record<string, string> = {
  view_post:     "reading posts",
  view_video:    "watching videos",
  view_profile:  "viewing profiles",
  like_post:     "liking posts",
  comment_post:  "commenting on posts",
  share_post:    "sharing posts",
  follow_user:   "following people",
  bookmark_post: "saving posts",
  search:        "searching",
};

let cache: { at: number; text: string } | null = null;

function clean(value: unknown, limit = 180): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function localTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

function kickoffTime(iso?: string): string {
  if (!iso) return "time TBC";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "time TBC";
  return date.toLocaleString([], {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fixtureStatus(item: FootballRecord): string {
  const status = item?.fixture?.status;
  if (!status) return "scheduled";
  if (status.short === "HT") return "half-time";
  if (status.elapsed != null) return `${status.elapsed}'`;
  return clean(status.long || status.short || "scheduled", 40);
}

/** One readable line per fixture, with the id the match screen needs. */
function formatFixture(item: FootballRecord, followedIds: Set<string>): string {
  const home = clean(item?.teams?.home?.name, 60) || "Home";
  const away = clean(item?.teams?.away?.name, 60) || "Away";
  const league = clean(item?.league?.name, 60);
  const id = item?.fixture?.id;
  const short = item?.fixture?.status?.short;
  const live = LIVE_STATUSES.has(short);
  const score = live || item?.goals?.home != null
    ? `${item?.goals?.home ?? 0}-${item?.goals?.away ?? 0}`
    : null;
  const followed = [item?.teams?.home?.id, item?.teams?.away?.id]
    .some((teamId) => teamId != null && followedIds.has(String(teamId)));

  const details = [
    league,
    live ? `LIVE ${fixtureStatus(item)}` : `kickoff ${kickoffTime(item?.fixture?.date)}`,
    score ? `score ${score}` : "",
    followed ? "followed team" : "",
    id ? `match id ${id}` : "",
  ].filter(Boolean);

  return `[${live ? "Live match" : "Upcoming match"}] ${home} vs ${away} — ${details.join(" · ")}`;
}

// ─── Trending ────────────────────────────────────────────────────────────────

async function trendingSection(): Promise<string> {
  const lines: string[] = [];

  const [terms, postsResult, tracks] = await Promise.all([
    getRankedSearchSuggestions("", 6).catch(() => []),
    supabase
      .from("posts")
      .select("id, content, article_title, post_type, view_count, public_number, slug, author_id, created_at")
      .eq("visibility", "public")
      .or("is_blocked.is.null,is_blocked.eq.false")
      .order("created_at", { ascending: false })
      .limit(60),
    listMusicTracks(12).catch(() => []),
  ]);

  if (terms.length) {
    lines.push(`Trending searches: ${terms.map((term) => term.term).join(", ")}`);
  }

  const posts = (postsResult.data ?? []) as any[];
  if (posts.length) {
    const scores: Record<string, number> = {};
    for (const post of posts) {
      const content = String(post.content ?? "");
      if (!content) continue;
      HASHTAG_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = HASHTAG_RE.exec(content))) {
        const tag = match[1].toLowerCase();
        scores[tag] = (scores[tag] || 0) + 1 + Math.log1p(post.view_count || 0) * 0.15;
      }
    }
    const tags = Object.entries(scores)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag]) => `#${tag}`);
    if (tags.length) lines.push(`Trending hashtags: ${tags.join(", ")}`);

    const popular = [...posts]
      .filter((post) => post.post_type !== "video" && (post.content || post.article_title))
      .sort((a, b) => (b.view_count || 0) - (a.view_count || 0))
      .slice(0, 4);
    const authorIds = [...new Set(popular.map((post) => post.author_id).filter(Boolean))];
    const { data: authors } = authorIds.length
      ? await supabase.from("profiles").select("id, handle").in("id", authorIds)
      : { data: [] as any[] };
    const handleById = new Map((authors ?? []).map((row: any) => [row.id, row.handle]));
    for (const post of popular) {
      const summary = clean(post.article_title || post.content, 140);
      if (!summary) continue;
      const handle = handleById.get(post.author_id);
      lines.push(
        `[Popular public post] ${summary}${handle ? ` — @${clean(handle, 40)}` : ""} (link ${postPath(post)}, ${post.view_count || 0} views)`,
      );
    }
  }

  const topTracks = [...(tracks ?? [])]
    .sort((a: any, b: any) => (b.plays || 0) - (a.plays || 0))
    .slice(0, 3)
    .filter((track: any) => track?.title);
  if (topTracks.length) {
    lines.push(
      `Most-played tracks: ${topTracks.map((track: any) => `${clean(track.title, 60)} by ${clean(track.artist, 50)}`).join("; ")}`,
    );
  }

  return lines.join("\n");
}

// ─── AfuFootball ─────────────────────────────────────────────────────────────

async function footballSection(): Promise<string> {
  const followed = await listFootballFollows().catch(() => []);
  const followedIds = new Set(
    (followed ?? [])
      .filter((row) => row.entity_type === "team")
      .map((row) => String(row.entity_id)),
  );
  const followedNames = (followed ?? []).map((row) => `${row.entity_name} (${row.entity_type})`);

  const timezone = localTimeZone();
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const [liveResult, todayResult] = await Promise.all([
    getFootballData<FootballRecord>("live", { timezone }).catch(() => null),
    getFootballData<FootballRecord>("fixtures", {
      date: localDateKey(now),
      timezone,
    }).catch(() => null),
  ]);

  const liveMatches = (liveResult?.response ?? [])
    .filter((item: FootballRecord) => LIVE_STATUSES.has(item?.fixture?.status?.short))
    .slice(0, 5);
  const upcoming = (todayResult?.response ?? [])
    .filter((item: FootballRecord) => UPCOMING_STATUSES.has(item?.fixture?.status?.short))
    .sort((a: FootballRecord, b: FootballRecord) =>
      String(a?.fixture?.date ?? "").localeCompare(String(b?.fixture?.date ?? "")))
    .slice(0, 5);

  // Only reach for tomorrow when today has little left to show.
  let nextDay: FootballRecord[] = [];
  if (upcoming.length < 5) {
    const tomorrowResult = await getFootballData<FootballRecord>("fixtures", {
      date: localDateKey(tomorrow),
      timezone,
    }).catch(() => null);
    nextDay = (tomorrowResult?.response ?? [])
      .filter((item: FootballRecord) => UPCOMING_STATUSES.has(item?.fixture?.status?.short))
      .sort((a: FootballRecord, b: FootballRecord) =>
        String(a?.fixture?.date ?? "").localeCompare(String(b?.fixture?.date ?? "")))
      .slice(0, 5 - upcoming.length);
  }

  if (!liveResult && !todayResult) {
    return "AfuFootball data is unavailable right now. Do not name any match, score or kickoff time.";
  }

  const lines: string[] = [];
  if (followedNames.length) lines.push(`Following: ${followedNames.slice(0, 8).join(", ")}`);
  if (liveMatches.length) {
    lines.push("Live now:");
    for (const item of liveMatches) lines.push(`  ${formatFixture(item, followedIds)}`);
  } else {
    lines.push("Live now: no matches are in play.");
  }
  const upcomingAll = [...upcoming, ...nextDay];
  if (upcomingAll.length) {
    lines.push("Upcoming:");
    for (const item of upcomingAll) lines.push(`  ${formatFixture(item, followedIds)}`);
  } else {
    lines.push("Upcoming: no fixtures listed for today or tomorrow.");
  }
  return lines.join("\n");
}

// ─── User interests ──────────────────────────────────────────────────────────

async function interestSection(profileInterests: string[]): Promise<string> {
  const [derived, events] = await Promise.all([
    getActivityInterests(6).catch(() => [] as string[]),
    getRecentEvents(undefined, 200).catch(() => []),
  ]);

  const declared = profileInterests
    .map((interest) => String(interest || "").trim().toLowerCase())
    .filter(Boolean);
  const interests = [...new Set([...declared, ...derived])].slice(0, 6);

  const counts: Record<string, number> = {};
  for (const event of events) counts[event.type] = (counts[event.type] || 0) + 1;
  const actions = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([type, count]) => `${ACTION_LABELS[type] || type} (${count})`);

  if (!interests.length && !actions.length) return "";

  const lines: string[] = [];
  if (declared.length) lines.push(`Declared interests: ${declared.join(", ")}`);
  if (derived.length) lines.push(`Learned interests from activity: ${derived.join(", ")}`);
  if (actions.length) lines.push(`Most frequent actions: ${actions.join(", ")}`);

  const features: { label: string; route: string }[] = [];
  for (const interest of interests) {
    const feature = INTEREST_FEATURES[interest];
    if (!feature) continue;
    if (features.some((entry) => entry.route === feature.route)) continue;
    features.push(feature);
    if (features.length >= 4) break;
  }
  if (features.length) {
    lines.push("Features that match this user:");
    for (const feature of features) lines.push(`  ${feature.label} (${feature.route})`);
  }
  return lines.join("\n");
}

// ─── Most-followed accounts ──────────────────────────────────────────────────

/**
 * Follower leaderboard.
 *
 * AfuAI is asked "who has the most followers?", "who is the most followed
 * user?" and "where do I rank by followers?". Search results cannot answer
 * that, so the ranking is read from the platform's own follower counters.
 * This block is prepended to every AI turn, so it is kept to about ten lines
 * and trimmed to a hard character budget.
 */
const FOLLOWER_RANK_LIMIT = 10;
const FOLLOWER_RANK_MAX_CHARS = 800;
const FOLLOWING_RANK_LIMIT = 3;

type RankedAccount = {
  handle: string | null;
  display_name: string | null;
  follower_count: number | null;
  following_count: number | null;
};

/** 12345 → "12,345" without depending on Intl support in every runtime. */
function groupedNumber(value: unknown): string {
  const number = Math.max(0, Math.round(Number(value) || 0));
  return String(number).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Public accounts only: the same visibility rules the public search RPC and the
 * user-discovery query already apply (private, hidden-from-search, deleted and
 * banned accounts excluded), and never the AfuAI bot account, which is not a
 * person users follow. One `or` group only — PostgREST accepts a single
 * top-level logic tree per request.
 */
function publicAccounts(columns: string, count?: { count: "exact"; head: true }) {
  return supabase
    .from("profiles")
    .select(columns, count)
    .neq("id", AFUAI_BOT_ID)
    .eq("is_private", false)
    .eq("is_banned", false)
    .eq("account_deleted", false)
    .or("hide_from_search.is.null,hide_from_search.eq.false")
    .not("handle", "is", null);
}

function rankedAccountLine(row: RankedAccount, index: number): string {
  const handle = clean(row?.handle, 30);
  if (!handle) return "";
  const name = clean(row?.display_name, 20);
  return `${index + 1}. @${handle}${name ? ` — ${name}` : ""} — ${groupedNumber(row?.follower_count)} followers`;
}

async function followersSection(): Promise<string> {
  const authResult = await supabase.auth.getUser().catch(() => null);
  const userId = authResult?.data?.user?.id ?? null;

  const [topResult, followingResult, ownResult] = await Promise.all([
    publicAccounts("handle, display_name, follower_count")
      .gt("follower_count", 0)
      .order("follower_count", { ascending: false })
      .limit(FOLLOWER_RANK_LIMIT),
    publicAccounts("handle, following_count")
      .gt("following_count", 0)
      .order("following_count", { ascending: false })
      .limit(FOLLOWING_RANK_LIMIT),
    userId
      ? supabase
        .from("profiles")
        .select("handle, display_name, follower_count, following_count")
        .eq("id", userId)
        .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (topResult.error) {
    console.warn("[AfuAI/live] Follower ranking failed", topResult.error.message);
    return "The follower ranking could not be loaded. Do not state or guess who has the most followers or following.";
  }

  const ranked = ((topResult.data ?? []) as unknown as RankedAccount[])
    .filter((row) => row?.handle);
  if (!ranked.length) {
    return "No follower ranking is available right now. Do not state or guess who has the most followers or following.";
  }

  const own = (ownResult?.data ?? null) as unknown as RankedAccount | null;
  const ownFollowers = Math.max(0, Math.round(Number(own?.follower_count) || 0));
  let ownRank: number | null = null;
  if (own) {
    try {
      const { count } = await publicAccounts("id", { count: "exact", head: true })
        .gt("follower_count", ownFollowers);
      ownRank = typeof count === "number" ? count + 1 : null;
    } catch (rankError) {
      console.warn("[AfuAI/live] Follower rank lookup failed", rankError);
    }
  }

  const lead = 'Authoritative for "most followers"/"most followed"/"most following" — never guess; an account not listed is not in the top list:';
  const rankedLines = ranked
    .map((row, index) => rankedAccountLine(row, index))
    .filter(Boolean);

  const followingRows = ((followingResult?.data ?? []) as unknown as RankedAccount[])
    .filter((row) => row?.handle);
  if (followingResult?.error) {
    console.warn("[AfuAI/live] Following ranking failed", followingResult.error.message);
  }
  const followingLine = followingRows.length
    ? `Most following (accounts they follow, not their followers): ${followingRows
      .map((row) => `@${clean(row.handle, 30)} — ${groupedNumber(row.following_count)}`)
      .join(" · ")}`
    : "";

  const ownLine = own
    ? `This user (@${clean(own.handle, 30) || "no handle"}) — ${groupedNumber(ownFollowers)} followers${ownRank ? ` — rank #${groupedNumber(ownRank)} among public accounts` : ""}`
    : "";

  // Keep the block inside its budget by dropping ranked rows from the end; the
  // guidance and the user's own rank are never trimmed.
  const tail = [followingLine, ownLine].filter(Boolean).join("\n");
  const budget = FOLLOWER_RANK_MAX_CHARS - lead.length - tail.length - 2;
  const lines = [lead];
  let used = 0;
  for (const line of rankedLines) {
    if (used + line.length + 1 > budget) break;
    lines.push(line);
    used += line.length + 1;
  }
  lines.push(tail);
  return lines.filter(Boolean).join("\n");
}

// ─── Top creators today ─────────────────────────────────────────────────────

/**
 * Today's public engagement leaderboard.
 *
 * `get_daily_engagement_leaderboard()` ranks public authors by the views,
 * likes and replies their posts collected in the current Uganda-time daily
 * window, and already honours each author's "hide me from leaderboards"
 * preference. It answers "who is trending today?", "top creators" and "who is
 * getting the most engagement?" from the platform's own counters instead of
 * from a guess. Kept to a hard character budget because it rides in the prompt.
 */
const CREATOR_RANK_LIMIT = 5;
const CREATOR_RANK_MAX_CHARS = 700;

type EngagementRow = {
  handle: string | null;
  display_name: string | null;
  views_count: number | null;
  likes_count: number | null;
  replies_count: number | null;
  engagement_score: number | null;
  hide_on_leaderboard: boolean | null;
};

async function creatorsSection(): Promise<string> {
  const { data, error } = await supabase.rpc("get_daily_engagement_leaderboard");
  if (error) {
    console.warn("[AfuAI/live] Engagement leaderboard failed", error.message);
    return "";
  }
  const rows = ((data ?? []) as unknown as EngagementRow[])
    .filter((row) => row && row.handle && row.hide_on_leaderboard !== true)
    .slice(0, CREATOR_RANK_LIMIT);
  if (!rows.length) return "";

  const lines = rows.map((row, index) => {
    const name = clean(row.display_name, 24);
    return `${index + 1}. @${clean(row.handle, 30)}${name ? ` — ${name}` : ""} — ${groupedNumber(row.engagement_score)} engagement today (${groupedNumber(row.views_count)} views · ${groupedNumber(row.likes_count)} likes · ${groupedNumber(row.replies_count)} replies)`;
  });
  const text = `Top creators today by public engagement (views + 2×likes + 3×replies), current Uganda-time daily window — authoritative; an account not listed is not in today's top:\n${lines.join("\n")}`;
  return text.length > CREATOR_RANK_MAX_CHARS
    ? `${text.slice(0, CREATOR_RANK_MAX_CHARS - 1).trimEnd()}…`
    : text;
}

// ─── Platform facts ─────────────────────────────────────────────────────────

/**
 * Public platform totals plus the biggest public channels and the most-liked
 * public posts.
 *
 * These are questions users actually ask ("how many people are on AfuChat?",
 * "what is the biggest channel?", "what is the most liked post?"). Everything
 * read here is public: private accounts, private chats and wallets never enter
 * this block. Kept to a hard character budget because it rides in the prompt.
 */
const PLATFORM_FACTS_MAX_CHARS = 1000;

type ChannelRow = { handle: string | null; name: string | null; subscriber_count: number | null };
type LikedPostRow = {
  id: string;
  content: string | null;
  article_title: string | null;
  like_count: number | null;
  author_id: string | null;
};

function countFrom(result: { count?: number | null } | null | undefined): number | null {
  const count = result?.count;
  return typeof count === "number" ? count : null;
}

async function platformSection(): Promise<string> {
  const [accounts, verified, posts, channels, groups] = await Promise.all([
    publicAccounts("id", { count: "exact", head: true }),
    publicAccounts("id", { count: "exact", head: true }).eq("is_verified", true),
    supabase
      .from("posts")
      .select("id", { count: "exact", head: true })
      .eq("visibility", "public")
      .or("is_blocked.is.null,is_blocked.eq.false"),
    supabase.from("channels").select("id", { count: "exact", head: true }).eq("is_public", true),
    supabase
      .from("chats")
      .select("id", { count: "exact", head: true })
      .eq("is_group", true)
      .eq("is_private", false)
      .or("is_channel.is.null,is_channel.eq.false"),
  ]);

  const totals = [
    countFrom(accounts) !== null ? `${groupedNumber(countFrom(accounts))} public accounts` : "",
    countFrom(verified) !== null ? `${groupedNumber(countFrom(verified))} verified` : "",
    countFrom(posts) !== null ? `${groupedNumber(countFrom(posts))} public posts` : "",
    countFrom(channels) !== null ? `${groupedNumber(countFrom(channels))} public channels` : "",
    countFrom(groups) !== null ? `${groupedNumber(countFrom(groups))} public groups` : "",
  ].filter(Boolean);

  const [channelResult, postResult] = await Promise.all([
    supabase
      .from("channels")
      .select("name, handle, subscriber_count")
      .eq("is_public", true)
      .gt("subscriber_count", 0)
      .order("subscriber_count", { ascending: false })
      .limit(5),
    supabase
      .from("posts")
      .select("id, content, article_title, like_count, author_id")
      .eq("visibility", "public")
      .or("is_blocked.is.null,is_blocked.eq.false")
      .gt("like_count", 0)
      .order("like_count", { ascending: false })
      .limit(5),
  ]);

  if (channelResult.error) console.warn("[AfuAI/live] Channel ranking failed", channelResult.error.message);
  if (postResult.error) console.warn("[AfuAI/live] Post ranking failed", postResult.error.message);

  const channelLines = ((channelResult.data ?? []) as unknown as ChannelRow[])
    .filter((row) => row?.handle || row?.name)
    .map((row) => `${row.handle ? `@${clean(row.handle, 40)}` : clean(row.name, 60)} — ${groupedNumber(row.subscriber_count)} subscribers`);

  const postRows = (postResult.data ?? []) as unknown as LikedPostRow[];
  const authorIds = [...new Set(postRows.map((row) => row.author_id).filter(Boolean))] as string[];
  let handles = new Map<string, string>();
  if (authorIds.length) {
    const { data: authorRows, error: authorError } = await supabase
      .from("profiles")
      .select("id, handle")
      .in("id", authorIds);
    if (authorError) console.warn("[AfuAI/live] Post author lookup failed", authorError.message);
    handles = new Map(
      ((authorRows ?? []) as { id: string; handle: string | null }[])
        .filter((row) => row?.id && row.handle)
        .map((row) => [row.id, row.handle as string]),
    );
  }
  const postLines = postRows
    .map((row) => {
      const text = clean(row.article_title || row.content, 90);
      if (!text) return "";
      const author = row.author_id ? handles.get(row.author_id) : null;
      return `"${text}"${author ? ` — @${author}` : ""} — ${groupedNumber(row.like_count)} likes`;
    })
    .filter(Boolean);

  const lines = [
    totals.length ? `Platform size: ${totals.join(" · ")}` : "",
    channelLines.length ? `Biggest public channels (by subscribers): ${channelLines.join(" · ")}` : "",
    postLines.length ? `Most-liked public posts: ${postLines.join(" · ")}` : "",
  ].filter(Boolean);

  const text = lines.join("\n");
  return text.length > PLATFORM_FACTS_MAX_CHARS
    ? `${text.slice(0, PLATFORM_FACTS_MAX_CHARS - 1).trimEnd()}…`
    : text;
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Builds the live snapshot injected into AfuAI's system prompt.
 *
 * @param profileInterests interests the user declared on their profile
 * @param force rebuild even when a fresh snapshot is cached
 */
export async function getAfuAiLiveContext(
  profileInterests: string[] = [],
  force = false,
): Promise<string> {
  if (!force && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.text;

  const [trending, followers, creators, platform, football, interests] = await Promise.all([
    trendingSection().catch((error) => {
      console.warn("[AfuAI/live] Trending snapshot failed", error?.message || error);
      return "";
    }),
    followersSection().catch((error) => {
      console.warn("[AfuAI/live] Follower ranking failed", error?.message || error);
      return "The follower ranking could not be loaded. Do not state or guess who has the most followers or following.";
    }),
    creatorsSection().catch((error) => {
      console.warn("[AfuAI/live] Engagement leaderboard failed", error?.message || error);
      return "";
    }),
    platformSection().catch((error) => {
      console.warn("[AfuAI/live] Platform facts failed", error?.message || error);
      return "";
    }),
    footballSection().catch((error) => {
      console.warn("[AfuAI/live] Football snapshot failed", error?.message || error);
      return "AfuFootball data is unavailable right now. Do not name any match, score or kickoff time.";
    }),
    interestSection(profileInterests).catch((error) => {
      console.warn("[AfuAI/live] Interest snapshot failed", error?.message || error);
      return "";
    }),
  ]);

  const text = [
    trending ? `### TRENDING ON AFUCHAT NOW\n${trending}` : "",
    followers ? `### MOST-FOLLOWED ACCOUNTS (authoritative follower ranking)\n${followers}` : "",
    creators ? `### TOP CREATORS TODAY (public engagement ranking)\n${creators}` : "",
    platform ? `### PLATFORM FACTS (public, live)\n${platform}` : "",
    football ? `### AFUFOOTBALL\n${football}` : "",
    interests ? `### THIS USER'S INTERESTS\n${interests}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  cache = { at: Date.now(), text };
  return text;
}

/**
 * The public-data half of the snapshot, without the per-user sections.
 *
 * The search overview answers questions about the platform itself ("who is the
 * most followed user?", "how big is AfuChat?") with the same authoritative
 * data the assistant chat uses, so both places agree.
 */
let platformSnapshotCache: { at: number; text: string } | null = null;

export async function getAfuAiPlatformSnapshot(force = false): Promise<string> {
  if (!force && platformSnapshotCache && Date.now() - platformSnapshotCache.at < CACHE_TTL_MS) {
    return platformSnapshotCache.text;
  }
  const [followers, creators, platform] = await Promise.all([
    followersSection().catch((error) => {
      console.warn("[AfuAI/live] Follower ranking failed", error?.message || error);
      return "";
    }),
    creatorsSection().catch((error) => {
      console.warn("[AfuAI/live] Engagement leaderboard failed", error?.message || error);
      return "";
    }),
    platformSection().catch((error) => {
      console.warn("[AfuAI/live] Platform facts failed", error?.message || error);
      return "";
    }),
  ]);
  const text = [
    followers ? `MOST-FOLLOWED ACCOUNTS (authoritative follower ranking)\n${followers}` : "",
    creators ? `TOP CREATORS TODAY (public engagement ranking)\n${creators}` : "",
    platform ? `PLATFORM FACTS (public, live)\n${platform}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  platformSnapshotCache = { at: Date.now(), text };
  return text;
}
