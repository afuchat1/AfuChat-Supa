import { supabase } from "@/lib/supabase";
import { searchMusicTracksByIds } from "@/lib/afuMusic";

type SearchRow = { source_type: string; source_id: string; score: number };

type ContextItem = {
  sourceType: string;
  score: number;
  content: string;
};

const PUBLIC_SEARCH_TYPES = [
  "profile",
  "organization_page",
  "post",
  "video",
  "channel",
  "group",
  "event",
  "gift",
  "job",
  "product",
  "freelance",
  "paid_community",
  "music",
];

function cleanText(value: unknown, limit = 420): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

// Words that follow "username"/"handle"/"find" but are never handles.
const USERNAME_STOPWORDS = new Set([
  "the", "a", "an", "me", "him", "her", "them", "they", "he", "she", "it",
  "his", "hers", "their", "my", "mine", "our", "your", "you", "someone",
  "somebody", "person", "people", "user", "users", "username", "usernames",
  "handle", "handles", "account", "profile", "info", "information", "more",
  "details", "detail", "about", "find", "search", "look", "who", "what",
  "this", "that", "these", "those", "please", "afuchat", "afuai", "app",
  "and", "or", "is", "are", "was", "for", "with", "by", "on", "in", "of",
  "public", "private", "data", "tell", "show", "give", "get", "know",
]);

/**
 * Usernames the question is explicitly about: @mentions first, then the token
 * after a lookup phrase ("find @x", "who is x", "username x"), then a bare
 * single-word query. Never guesses from arbitrary words.
 */
function extractUsernameCandidates(query: string, history = ""): string[] {
  const candidates: string[] = [];
  const push = (value: string) => {
    const handle = String(value || "")
      .toLowerCase()
      .replace(/^@+/, "")
      .replace(/[^a-z0-9_.]/g, "")
      // Handles never start or end with a separator; "@afuchat." ends a sentence.
      .replace(/^[._]+/, "")
      .replace(/[._]+$/, "");
    if (handle.length < 2 || handle.length > 30) return;
    if (USERNAME_STOPWORDS.has(handle)) return;
    if (!candidates.includes(handle)) candidates.push(handle);
  };

  const collectMentions = (source: string) => {
    for (const match of source.matchAll(/@([a-zA-Z0-9_.]{2,30})/g)) push(match[1]);
  };

  // 1. A username named in this question always wins.
  collectMentions(query);

  // 2. "who is X", "username X", "find X".
  if (!candidates.length) {
    const phrase = query.match(
      /\b(?:username|handle|profile|account|who\s+is|who's|find|look\s+up|search(?:\s+for)?|about)\s+(?:for\s+|about\s+|@)?([a-zA-Z0-9_.]{2,30})\b/i,
    );
    if (phrase) push(phrase[1]);
  }

  // 3. The question is just a handle.
  if (!candidates.length) {
    const single = query.trim().match(/^@?([a-zA-Z0-9_.]{2,30})$/);
    if (single) push(single[1]);
  }

  // 4. "find more info about him" — fall back to the newest username the user
  //    mentioned earlier, newest first.
  if (!candidates.length) {
    const lines = history.split("\n").filter(Boolean).reverse();
    for (const line of lines) {
      collectMentions(line);
      if (candidates.length) break;
    }
  }

  return candidates.slice(0, 3);
}

function formatProfileRecord(record: any): string {
  if (!record?.found) return "";

  const handle = cleanText(record.handle, 40);
  const matched = cleanText(record.matched_username, 40);
  const alias = record.matched_alias && record.matched_alias !== record.handle
    ? cleanText(record.matched_alias, 40)
    : "";
  const header = `[VERIFIED PUBLIC PROFILE RECORD — exact username match: @${matched}${alias ? ` (owned alias of @${handle})` : ""}]`;

  if (record.is_private) {
    return `${header}
Private account — only the name, avatar and handle are public.
Name: ${cleanText(record.display_name, 120)} · Handle: @${handle} · Avatar URL: ${cleanText(record.avatar_url, 500) || "none"} · Profile link: ${cleanText(record.profile_path, 80)}`;
  }

  const owned = Array.isArray(record.owned_usernames)
    ? record.owned_usernames.map((value: unknown) => cleanText(value, 40)).filter(Boolean)
    : [];
  const joined = record.joined_at ? new Date(record.joined_at).toISOString().slice(0, 10) : "";

  const lines = [
    header,
    `Name: ${cleanText(record.display_name, 120)}`,
    `Primary handle: @${handle}${alias ? ` · also answers to owned alias @${alias}` : ""}`,
    owned.length ? `Owned usernames: ${owned.map((value: string) => `@${value}`).join(", ")}` : "",
    record.bio ? `Bio: ${cleanText(record.bio, 400)}` : "Bio: not public",
    `Verified: ${record.is_verified ? "yes" : "no"} · Organization verified: ${record.is_organization_verified ? "yes" : "no"} · Business account: ${record.is_business_mode ? "yes" : "no"}`,
    record.country ? `Country: ${cleanText(record.country, 80)}` : "",
    record.website_url ? `Website: ${cleanText(record.website_url, 300)}` : "",
    record.current_grade ? `Grade: ${cleanText(record.current_grade, 60)}` : "",
    record.xp != null ? `Nexa (XP): ${record.xp}` : "",
    joined ? `Joined: ${joined}` : "",
    `Followers: ${record.followers_count ?? 0} · Following: ${record.following_count ?? 0} · Public posts: ${record.public_posts_count ?? 0}`,
    `Profile link: ${cleanText(record.profile_path, 80)}`,
    record.avatar_url ? `Avatar URL: ${cleanText(record.avatar_url, 500)}` : "",
  ];

  return lines.filter(Boolean).join("\n");
}

async function getVerifiedProfileRecords(query: string, history = ""): Promise<string> {
  const candidates = extractUsernameCandidates(query, history);
  if (!candidates.length) return "";

  const results = await Promise.all(
    candidates.map((candidate) =>
      supabase
        .rpc("get_public_profile_by_username", { p_username: candidate })
        .then(({ data, error }) => {
          if (error) {
            console.warn("[AfuAI/profile-lookup] Lookup failed", candidate, error.message);
            return "";
          }
          return formatProfileRecord(data);
        }),
    ),
  );

  return results.filter(Boolean).join("\n\n");
}

/**
 * Retrieve query-relevant public AfuChat content using the existing authenticated
 * search index. Each result is then re-read with the same public filters used by
 * AfuSearch; no service-role access or private-table reads are used here.
 */
export async function getAfuAiPublicContext(query: string, history = ""): Promise<string> {
  const searchText = cleanText(query, 180);
  if (searchText.length < 2) return "";

  // Exact username resolution runs first: a handle the user named must resolve
  // to its owner even when free-text search ranks other content higher.
  const profileRecords = await getVerifiedProfileRecords(query, history).catch((lookupError) => {
    console.warn("[AfuAI/profile-lookup] Exact username lookup failed", lookupError);
    return "";
  });

  const { data, error } = await supabase.rpc("search_public_content", {
    p_query: searchText,
    p_types: PUBLIC_SEARCH_TYPES,
    p_limit_per_type: 2,
    p_since: null,
    p_verified_only: false,
    p_sort_mode: "relevance",
  });
  if (error) {
    // A verified profile record is still authoritative when search fails.
    if (profileRecords) return profileRecords;
    throw error;
  }

  const rows = (Array.isArray(data) ? data : [])
    .filter((row: any) => row?.source_id && PUBLIC_SEARCH_TYPES.includes(row?.source_type))
    .map((row: any) => ({
      source_type: String(row.source_type),
      source_id: String(row.source_id),
      score: Number(row.score) || 0,
    })) as SearchRow[];

  // No free-text matches, but an exact username record may still be present.
  if (!rows.length) return profileRecords;

  const idsFor = (type: string) =>
    rows.filter((row) => row.source_type === type).map((row) => row.source_id);
  const scoreFor = (type: string, id: string) =>
    rows.find((row) => row.source_type === type && row.source_id === id)?.score ?? 0;
  const items: ContextItem[] = [];
  const failedTypes: string[] = [];

  async function loadCategory(
    type: string,
    load: (ids: string[]) => any,
    format: (row: any) => string,
  ) {
    const ids = idsFor(type);
    if (!ids.length) return;
    try {
      const { data: categoryData, error: categoryError } = await load(ids);
      if (categoryError) throw categoryError;
      for (const row of categoryData || []) {
        if (!row?.id) continue;
        const content = format(row);
        if (content) items.push({ sourceType: type, score: scoreFor(type, String(row.id)), content });
      }
    } catch (categoryError) {
      console.warn(`[AfuAI/public-search] Could not load ${type} results`, categoryError);
      failedTypes.push(type);
    }
  }

  const profileLine = (row: any) => {
    if (row.is_private || !row.handle) return "";
    const details = [
      row.bio ? `Bio: ${cleanText(row.bio, 240)}` : "",
      row.is_verified ? "Verified" : "",
      row.avatar_url ? `Avatar URL: ${cleanText(row.avatar_url, 500)}` : "",
    ].filter(Boolean).join(" · ");
    return `[Public profile] ${cleanText(row.display_name || row.handle, 120)} (@${cleanText(row.handle, 40)})${details ? ` — ${details}` : ""}`;
  };

  await Promise.all([
    loadCategory(
      "profile",
      (ids) => supabase.rpc("get_public_search_profiles", { p_ids: ids }),
      profileLine,
    ),
    loadCategory(
      "organization_page",
      (ids) => supabase.from("organization_pages")
        .select("id, name, slug, description, logo_url")
        .in("id", ids),
      (row) => `[Public organization] ${cleanText(row.name, 120)}${row.slug ? ` (@${cleanText(row.slug, 60)})` : ""}${row.description ? ` — ${cleanText(row.description)}` : ""}${row.logo_url ? ` [Logo URL: ${cleanText(row.logo_url, 500)}]` : ""}`,
    ),
    loadCategory(
      "post",
      (ids) => supabase.from("posts")
        .select("id, content, article_title, image_url, post_type")
        .in("id", ids)
        .eq("visibility", "public")
        .or("is_blocked.is.null,is_blocked.eq.false")
        .neq("post_type", "video"),
      (row) => {
        const summary = cleanText(row.article_title || row.content);
        if (!summary) return "";
        const image = cleanText(row.image_url, 500);
        return `[Public post] ${summary}${image ? ` [Image URL: ${image}]` : ""}`;
      },
    ),
    loadCategory(
      "video",
      (ids) => supabase.from("posts")
        .select("id, content, video_url, image_url, audio_name")
        .in("id", ids)
        .eq("post_type", "video")
        .eq("visibility", "public")
        .or("is_blocked.is.null,is_blocked.eq.false")
        .not("video_url", "is", null),
      (row) => {
        const summary = cleanText(row.content || row.audio_name);
        if (!summary) return "";
        const image = cleanText(row.image_url, 500);
        return `[Public video] ${summary}${image ? ` [Thumbnail URL: ${image}]` : ""}`;
      },
    ),
    loadCategory(
      "channel",
      (ids) => supabase.from("channels")
        .select("id, name, handle, description, subscriber_count, avatar_url")
        .in("id", ids)
        .eq("is_public", true),
      (row) => `[Public channel] ${cleanText(row.name, 120)}${row.handle ? ` (@${cleanText(row.handle, 60)})` : ""}${row.description ? ` — ${cleanText(row.description)}` : ""}${row.avatar_url ? ` [Image URL: ${cleanText(row.avatar_url, 500)}]` : ""}`,
    ),
    loadCategory(
      "group",
      (ids) => supabase.from("chats")
        .select("id, name, handle, description, avatar_url")
        .in("id", ids)
        .eq("is_group", true)
        .eq("is_private", false)
        .or("is_channel.is.null,is_channel.eq.false"),
      (row) => `[Public group] ${cleanText(row.name, 120)}${row.handle ? ` (@${cleanText(row.handle, 60)})` : ""}${row.description ? ` — ${cleanText(row.description)}` : ""}${row.avatar_url ? ` [Image URL: ${cleanText(row.avatar_url, 500)}]` : ""}`,
    ),
    loadCategory(
      "event",
      (ids) => supabase.from("digital_events")
        .select("id, title, description, event_date, category")
        .in("id", ids)
        .eq("is_active", true)
        .gte("event_date", new Date().toISOString()),
      (row) => `[Public event] ${cleanText(row.title, 140)}${row.category ? ` (${cleanText(row.category, 60)})` : ""}${row.event_date ? ` — ${cleanText(row.event_date, 50)}` : ""}${row.description ? ` — ${cleanText(row.description)}` : ""}`,
    ),
    loadCategory(
      "gift",
      (ids) => supabase.from("gifts")
        .select("id, name, emoji, description, rarity")
        .in("id", ids),
      (row) => `[Gift catalog] ${cleanText(row.emoji, 8)} ${cleanText(row.name, 100)}${row.rarity ? ` (${cleanText(row.rarity, 40)})` : ""}${row.description ? ` — ${cleanText(row.description)}` : ""}`,
    ),
    loadCategory(
      "job",
      (ids) => supabase.from("org_page_jobs")
        .select("id, title, job_type, location, description")
        .in("id", ids)
        .eq("is_active", true),
      (row) => `[Public job] ${cleanText(row.title, 140)}${row.job_type ? ` (${cleanText(row.job_type, 40)})` : ""}${row.location ? ` — ${cleanText(row.location, 80)}` : ""}${row.description ? ` — ${cleanText(row.description)}` : ""}`,
    ),
    loadCategory(
      "product",
      (ids) => supabase.from("shop_products")
        .select("id, name, description, images, price_acoin")
        .in("id", ids)
        .eq("is_available", true),
      (row) => {
        const image = Array.isArray(row.images) ? cleanText(row.images[0], 500) : "";
        return `[Public product] ${cleanText(row.name, 140)}${row.price_acoin != null ? ` — ${cleanText(row.price_acoin, 40)} ACoin` : ""}${row.description ? ` — ${cleanText(row.description)}` : ""}${image ? ` [Image URL: ${image}]` : ""}`;
      },
    ),
    loadCategory(
      "freelance",
      (ids) => supabase.from("freelance_listings")
        .select("id, title, description, price, emoji")
        .in("id", ids)
        .eq("is_active", true),
      (row) => `[Public freelance listing] ${cleanText(row.emoji, 8)} ${cleanText(row.title, 140)}${row.price != null ? ` — ${cleanText(row.price, 60)}` : ""}${row.description ? ` — ${cleanText(row.description)}` : ""}`,
    ),
    loadCategory(
      "paid_community",
      (ids) => supabase.from("paid_communities")
        .select("id, name, description, emoji, price")
        .in("id", ids)
        .eq("is_active", true),
      (row) => `[Public paid community] ${cleanText(row.emoji, 8)} ${cleanText(row.name, 120)}${row.price != null ? ` — ${cleanText(row.price, 60)}` : ""}${row.description ? ` — ${cleanText(row.description)}` : ""}`,
    ),
    loadCategory(
      "music",
      (ids) => searchMusicTracksByIds(ids).then((music) => ({ data: music, error: null })),
      (row) => `[Published music track] ${cleanText(row.title, 140)} by ${cleanText(row.artist, 100)}${row.genre ? ` (${cleanText(row.genre, 60)})` : ""}${row.coverUrl ? ` [Cover URL: ${cleanText(row.coverUrl, 500)}]` : ""}`,
    ),
  ]);

  const context = items
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((item, index) => `${index + 1}. ${item.content}`)
    .join("\n");
  const partialNotice = failedTypes.length
    ? `\n(Some public categories could not be loaded: ${[...new Set(failedTypes)].join(", ")}.)`
    : "";
  const searchContext = context ? `${context}${partialNotice}` : "";
  return [profileRecords, searchContext].filter(Boolean).join("\n\n");
}
