/**
 * Direct answers to public-platform-data questions.
 *
 * AfuAI's model is given the live public snapshot, but questions about
 * rankings and totals ("who is the most followed user?", "how many channels
 * are there?") are answered here straight from the same public data. That
 * makes the answer exact and instant, never a guess, and costs no AI action.
 *
 * Everything read here is public: private, banned and deleted accounts and
 * hidden-from-search profiles are excluded, exactly like the public ranking
 * block in afuAiLiveContext. Any question that is not one of these shapes
 * returns null and is left to the assistant.
 */

import { supabase } from "@/lib/supabase";
import { AFUAI_BOT_ID } from "@/lib/afuAiBot";

const CACHE_TTL_MS = 60_000;

type RankedAccount = { handle: string; name: string | null; count: number };

type PlatformTotals = {
  accounts: number | null;
  posts: number | null;
  channels: number | null;
  groups: number | null;
};

type RankedChannel = { label: string; subscribers: number };
type RankedPost = { excerpt: string; author: string | null; likes: number };
type RankedCreator = { handle: string; name: string | null; score: number; views: number; likes: number; replies: number };

type PublicData = {
  at: number;
  followed: RankedAccount[];
  following: RankedAccount[];
  totals: PlatformTotals;
  channels: RankedChannel[];
  posts: RankedPost[];
  creators: RankedCreator[];
};

let cache: PublicData | null = null;

/** 12345 → "12,345" without depending on Intl support in every runtime. */
function grouped(value: unknown): string {
  const number = Math.max(0, Math.round(Number(value) || 0));
  return String(number).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function clean(value: unknown, max = 120): string {
  if (typeof value !== "string") return "";
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Public profiles only — the same visibility rules the ranking block uses. */
function publicProfiles(columns: string, count?: { count: "exact"; head: true }) {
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

function countFrom(result: { count?: number | null } | null | undefined): number | null {
  const count = result?.count;
  return typeof count === "number" ? count : null;
}

async function loadPublicData(): Promise<PublicData> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache;

  const [followed, following, accounts, posts, channels, groups, channelRows, postRows, engagement] = await Promise.all([
    publicProfiles("handle, display_name, follower_count")
      .gt("follower_count", 0)
      .order("follower_count", { ascending: false })
      .limit(10),
    publicProfiles("handle, following_count")
      .gt("following_count", 0)
      .order("following_count", { ascending: false })
      .limit(3),
    publicProfiles("id", { count: "exact", head: true }),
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
    supabase
      .from("channels")
      .select("name, handle, subscriber_count")
      .eq("is_public", true)
      .gt("subscriber_count", 0)
      .order("subscriber_count", { ascending: false })
      .limit(5),
    supabase
      .from("posts")
      .select("content, article_title, like_count, author_id")
      .eq("visibility", "public")
      .or("is_blocked.is.null,is_blocked.eq.false")
      .gt("like_count", 0)
      .order("like_count", { ascending: false })
      .limit(5),
    // Today's public engagement leaderboard — the platform's own ranking of
    // public authors by views, likes and replies in the current daily window.
    supabase.rpc("get_daily_engagement_leaderboard"),
  ]);

  const followedRows = ((followed.data ?? []) as any[])
    .filter((row) => row?.handle)
    .map((row) => ({
      handle: clean(row.handle, 40),
      name: clean(row.display_name, 60) || null,
      count: Math.max(0, Math.round(Number(row.follower_count) || 0)),
    }));

  const followingRows = ((following.data ?? []) as any[])
    .filter((row) => row?.handle)
    .map((row) => ({
      handle: clean(row.handle, 40),
      name: clean(row.display_name, 60) || null,
      count: Math.max(0, Math.round(Number(row.following_count) || 0)),
    }));

  const channelList = ((channelRows.data ?? []) as any[])
    .map((row) => ({
      label: row?.handle ? `@${clean(row.handle, 40)}` : clean(row?.name, 60),
      subscribers: Math.max(0, Math.round(Number(row?.subscriber_count) || 0)),
    }))
    .filter((row) => row.label && row.subscribers > 0);

  const likedRows = (postRows.data ?? []) as any[];
  const authorIds = [...new Set(likedRows.map((row) => row.author_id).filter(Boolean))] as string[];
  let handles = new Map<string, string>();
  if (authorIds.length) {
    const { data: authorRows } = await supabase.from("profiles").select("id, handle").in("id", authorIds);
    handles = new Map(
      ((authorRows ?? []) as any[])
        .filter((row) => row?.id && row.handle)
        .map((row) => [row.id as string, clean(row.handle, 40)]),
    );
  }
  const postList = likedRows
    .map((row) => ({
      excerpt: clean(row.article_title || row.content, 90),
      author: row.author_id ? handles.get(row.author_id) ?? null : null,
      likes: Math.max(0, Math.round(Number(row.like_count) || 0)),
    }))
    .filter((row) => row.excerpt);

  const creatorRows = ((engagement?.data ?? []) as any[])
    .filter((row) => row?.handle && row.hide_on_leaderboard !== true)
    .map((row) => ({
      handle: clean(row.handle, 40),
      name: clean(row.display_name, 60) || null,
      score: Math.max(0, Math.round(Number(row.engagement_score) || 0)),
      views: Math.max(0, Math.round(Number(row.views_count) || 0)),
      likes: Math.max(0, Math.round(Number(row.likes_count) || 0)),
      replies: Math.max(0, Math.round(Number(row.replies_count) || 0)),
    }))
    .filter((row) => row.handle)
    .slice(0, 5);

  const value: PublicData = {
    at: Date.now(),
    followed: followedRows,
    following: followingRows,
    totals: {
      accounts: countFrom(accounts),
      posts: countFrom(posts),
      channels: countFrom(channels),
      groups: countFrom(groups),
    },
    channels: channelList,
    posts: postList,
    creators: creatorRows,
  };
  cache = value;
  return value;
}

const MOST_FOLLOWED_RE =
  /\b(most followed|most followers|highest followers|top followed|top followers|follower leaderboard|who has the most followers|who'?s the most followed|who is the most followed|most popular (user|account|person|creator))\b/;
const MOST_FOLLOWING_RE = /\b(most following|follows the most people|who follows the most|most followed people)\b/;
const SIZE_RE = /\bhow many (public )?(users|people|accounts|members|posts|channels|groups)\b/;
const BIGGEST_CHANNEL_RE = /\b(biggest|largest|most subscribed|top|best) (public )?channels?\b/;
const MOST_LIKED_RE = /\b(most liked|most-liked|top) (public )?posts?\b/;
const TOP_CREATOR_RE =
  /\b(top creators?|trending creators?|most engaging|most engaged|most active|engagement leaderboard|who is trending|who'?s trending|top accounts? today)\b/;

function rankedLines(rows: RankedAccount[], noun: string): string {
  return rows
    .map((row, index) => `${index + 1}. @${row.handle}${row.name ? ` — ${row.name}` : ""} — ${grouped(row.count)} ${noun}`)
    .join("\n");
}

/**
 * Returns the exact answer for a public-platform-data question, or null when
 * the question is something else.
 */
export async function answerPlatformDataQuestion(question: string): Promise<string | null> {
  const text = question.toLowerCase();
  const wantsFollowed = MOST_FOLLOWED_RE.test(text);
  const wantsFollowing = MOST_FOLLOWING_RE.test(text);
  // A totals question has to be about the platform, not about the user's own
  // activity ("how many posts have I liked?" stays with the assistant).
  const aboutPlatform =
    /\b(afuchat|afu chat|platform|app)\b/.test(text) || /\bpublic (users|people|accounts|posts|channels|groups)\b/.test(text);
  const aboutSelf = /\b(my|mine|me|i've|i have)\b/.test(text);
  const wantsSize = SIZE_RE.test(text) && aboutPlatform && !aboutSelf;
  const wantsChannels = BIGGEST_CHANNEL_RE.test(text);
  const wantsPosts = MOST_LIKED_RE.test(text) && !aboutSelf;
  const wantsCreators = TOP_CREATOR_RE.test(text) && !aboutSelf;
  if (!wantsFollowed && !wantsFollowing && !wantsSize && !wantsChannels && !wantsPosts && !wantsCreators) return null;

  const data = await loadPublicData();

  if (wantsFollowed) {
    if (!data.followed.length) return "No public follower ranking is available right now.";
    const top = data.followed[0];
    return `**Most followed on AfuChat** — public follower counts, live:\n\n${rankedLines(data.followed, "followers")}\n\n${top.name || `@${top.handle}`} leads with ${grouped(top.count)} followers.`;
  }

  if (wantsFollowing) {
    if (!data.following.length) return "No public following data is available right now.";
    return `**Accounts that follow the most people on AfuChat** — live:\n\n${rankedLines(data.following, "following")}`;
  }

  if (wantsCreators) {
    if (!data.creators.length) return "No public engagement ranking is available right now.";
    return `**Top creators on AfuChat today** — public engagement, live:\n\n${data.creators
      .map((row, index) => `${index + 1}. @${row.handle}${row.name ? ` — ${row.name}` : ""} — ${grouped(row.score)} engagement (${grouped(row.views)} views · ${grouped(row.likes)} likes · ${grouped(row.replies)} replies)`)
      .join("\n")}`;
  }

  if (wantsChannels) {
    if (!data.channels.length) return "No public channel ranking is available right now.";
    return `**Biggest public channels on AfuChat** — by subscribers, live:\n\n${data.channels
      .map((row, index) => `${index + 1}. ${row.label} — ${grouped(row.subscribers)} subscribers`)
      .join("\n")}`;
  }

  if (wantsPosts) {
    if (!data.posts.length) return "No liked public posts are available right now.";
    return `**Most-liked public posts on AfuChat** — live:\n\n${data.posts
      .map((row, index) => `${index + 1}. "${row.excerpt}"${row.author ? ` — @${row.author}` : ""} — ${grouped(row.likes)} likes`)
      .join("\n")}`;
  }

  const totals = [
    data.totals.accounts !== null ? `${grouped(data.totals.accounts)} public accounts` : "",
    data.totals.posts !== null ? `${grouped(data.totals.posts)} public posts` : "",
    data.totals.channels !== null ? `${grouped(data.totals.channels)} public channels` : "",
    data.totals.groups !== null ? `${grouped(data.totals.groups)} public groups` : "",
  ].filter(Boolean);
  if (!totals.length) return null;
  return `**AfuChat right now** — public totals, live:\n\n${totals.map((line) => `• ${line}`).join("\n")}`;
}
