const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "https://rhnsjqqtdzlkvqazfcbg.supabase.co";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJobnNqcXF0ZHpsa3ZxYXpmY2JnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjE2NzA4NjksImV4cCI6MjA3NzI0Njg2OX0.j8zuszO1K6Apjn-jRiVUyZeqe3Re424xyOho9qDl_oY";
const CACHE_TTL_MS = 60_000;
const cache = new Map();

const RESERVED_HANDLES = new Set([
  "browser", "onboarding", "welcome", "settings", "wallet", "shop", "chat", "music", "apps",
  "discover", "video", "shorts", "moments", "match", "games", "ai", "support",
  "company", "freelance", "article", "channel", "group", "join", "my-posts",
  "profile", "post", "stories", "red-envelope", "mini-programs", "gifts", "p",
  "update-password", "contact", "cart", "orders", "product", "index", "logout",
  "register", "login", "reset-password", "404", "not-found", "about", "lab",
  "achievements", "watch-history", "prestige", "store", "premium", "status",
  "digital-id", "qr-scanner", "create-post", "followers", "saved-posts",
  "collections", "language-settings", "device-security", "phone-contacts",
  "user-discovery", "username-market", "digital-events", "file-manager",
  "business", "business-verification", "paid-communities", "help",
]);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function text(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function routePart(value) {
  return decodeURIComponent(String(value || "")).trim();
}

function isConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit || Date.now() - hit.createdAt > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  cache.set(key, { createdAt: Date.now(), value });
  if (cache.size > 200) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  return value;
}

async function rest(path, options = {}) {
  if (!isConfigured()) return null;
  const response = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      Accept: "application/json",
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    console.warn(`[public-crawler] Supabase request failed (${response.status})`);
    return null;
  }
  return response.json();
}

async function rows(table, select, filters = []) {
  const params = new URLSearchParams({ select });
  for (const [key, value] of filters) params.append(key, value);
  return (await rest(`${table}?${params.toString()}`)) || [];
}

async function first(table, select, filters = []) {
  const result = await rows(table, select, [...filters, ["limit", "1"]]);
  return Array.isArray(result) ? result[0] || null : null;
}

async function count(table, filters) {
  if (!isConfigured()) return null;
  const params = new URLSearchParams({ select: "id", limit: "1" });
  for (const [key, value] of filters) params.append(key, value);
  const response = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${table}?${params.toString()}`, {
    method: "GET",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      Prefer: "count=exact",
    },
  });
  if (!response.ok) return null;
  const range = response.headers.get("content-range") || "";
  const total = range.match(/\/(\d+|\*)$/)?.[1];
  return total && total !== "*" ? Number(total) : null;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

function publicMedia(items) {
  return (Array.isArray(items) ? items : [])
    .map((item) => item?.image_url)
    .filter(Boolean);
}

function listMarkup(items, renderItem) {
  if (!items?.length) return "";
  return `<ul>${items.map((item) => `<li>${renderItem(item)}</li>`).join("")}</ul>`;
}

async function getProfile(id) {
  const profile = await first("profiles",
    "id,display_name,handle,avatar_url,banner_url,bio,is_verified,is_organization_verified,is_business_mode,is_private,country,website_url,current_grade,created_at",
    [["id", `eq.${id}`]],
  );
  if (!profile) return null;

  const isPrivate = Boolean(profile.is_private);
  if (isPrivate) return { profile, followers: null, following: null, posts: null, grid: [] };

  const [followers, following, posts, grid] = await Promise.all([
    count("follows", [["following_id", `eq.${id}`]]),
    count("follows", [["follower_id", `eq.${id}`]]),
    count("posts", [
      ["author_id", `eq.${id}`],
      ["or", "(visibility.eq.public,visibility.is.null)"],
    ]),
    rows("posts", "id,slug,public_number,content,image_url,article_cover_url,video_url,post_type,article_title,created_at", [
      ["author_id", `eq.${id}`],
      ["or", "(visibility.eq.public,visibility.is.null)"],
      ["order", "created_at.desc"],
      ["limit", "90"],
    ]),
  ]);
  return { profile, followers, following, posts, grid: Array.isArray(grid) ? grid : [] };
}

async function profileByHandle(handle) {
  const profile = await first("profiles", "id", [["handle", `ilike.${handle}`]]);
  if (profile?.id) return getProfile(profile.id);

  const alias = await first("owned_usernames", "owner_id", [["handle", `ilike.${handle}`]]);
  if (alias?.owner_id) return getProfile(alias.owner_id);
  return null;
}

export function profileContent(data) {
  const p = data.profile;
  const displayName = text(p.display_name || p.handle || "AfuChat profile");
  const privateNotice = p.is_private
    ? `<p>This profile is private. Only information that AfuChat makes public is shown.</p>`
    : "";
  const links = [
    p.country && `Country: ${text(p.country)}`,
    p.website_url && `Website: ${text(p.website_url)}`,
    p.created_at && `Joined: ${formatDate(p.created_at)}`,
  ].filter(Boolean);
  const visiblePosts = (data.grid || []).filter((post) => post.content || post.image_url || post.article_cover_url || post.video_url || post.article_title);
  const postsMarkup = listMarkup(visiblePosts.slice(0, 90), (post) => {
    const kind = text(post.post_type || "post");
    const title = text(post.article_title || post.content || `${kind} shared on AfuChat`);
    const media = publicMedia([{ image_url: post.image_url }, { image_url: post.article_cover_url }]);
    return `<a href="/post/${encodeURIComponent(post.public_number || post.slug || post.id)}">${escapeHtml(title)}${media.length ? ` (${media.length} public image${media.length === 1 ? "" : "s"})` : ""} — ${escapeHtml(formatDate(post.created_at))}</a>`;
  });
  const stats = [
    data.followers !== null && `Followers: ${data.followers ?? 0}`,
    data.following !== null && `Following: ${data.following ?? 0}`,
    data.posts !== null && `Public posts: ${data.posts ?? 0}`,
  ].filter(Boolean);

  const handle = text(p.handle);
  const canonicalPath = handle ? `/@${encodeURIComponent(handle)}` : undefined;
  const image = typeof p.avatar_url === "string" && /^https:\/\//i.test(p.avatar_url) ? p.avatar_url : null;
  const followerLabel = data.followers === null || data.followers === undefined
    ? ""
    : `${Number(data.followers).toLocaleString("en-US")} followers`;
  return {
    title: `${displayName} (@${handle}) on AfuChat`,
    // Followers are part of the description so a search result states the same
    // audience size the app shows on the profile.
    description: text(
      [p.bio, followerLabel && `${followerLabel} on AfuChat`].filter(Boolean).join(" · ")
      || `${displayName}'s public AfuChat profile.`,
    ),
    // Every profile URL (/handle, /@handle, /contact/:id) canonicalises to one
    // address so search engines index a single page instead of duplicates.
    canonicalPath,
    schemaType: "ProfilePage",
    image,
    schema: {
      mainEntity: {
        "@type": "Person",
        name: displayName,
        ...(handle ? { alternateName: `@${handle}` } : {}),
        ...(canonicalPath ? { url: `https://afuchat.com${canonicalPath}` } : {}),
        ...(image ? { image } : {}),
        ...(followerLabel ? {
          interactionStatistic: {
            "@type": "InteractionCounter",
            interactionType: "https://schema.org/FollowAction",
            userInteractionCount: Number(data.followers),
          },
        } : {}),
      },
    },
    html: `
      <h1>${escapeHtml(displayName)}</h1>
      <p>Public AfuChat profile: @${escapeHtml(p.handle)}</p>
      ${p.is_verified || p.is_organization_verified ? "<p>Verified account.</p>" : ""}
      ${p.bio ? `<p>${escapeHtml(p.bio)}</p>` : ""}
      ${stats.length ? `<p>${escapeHtml(stats.join(" · "))}</p>` : ""}
      ${links.length ? `<p>${links.map(escapeHtml).join(" · ")}</p>` : ""}
      ${privateNotice}
      ${postsMarkup ? `<h2>Public posts</h2>${postsMarkup}` : ""}
    `,
  };
}

export async function publicMusicTracks() {
  // Only explicitly free, published tracks are exposed to logged-out visitors and crawlers.
  const tracks = await rows(
    "music_tracks",
    "id,title,artist,genre,price_acoin,audio_url,duration_seconds,play_count,usage_count,created_at,creator_id,status",
    [
      ["status", "eq.published"],
      ["price_acoin", "eq.0"],
      ["order", "created_at.desc"],
      ["limit", "1000"],
    ],
  );
  const eligible = (Array.isArray(tracks) ? tracks : []).filter(
    (track) => Number(track.price_acoin) === 0 && track.status === "published",
  );
  const creatorIds = [...new Set(eligible.map((track) => track.creator_id).filter(Boolean))];
  const profiles = creatorIds.length
    ? await rows("profiles", "id,display_name,handle", [["id", `in.(${creatorIds.join(",")})`]])
    : [];
  const profileMap = new Map((Array.isArray(profiles) ? profiles : []).map((profile) => [profile.id, profile]));
  return eligible.map((track) => ({ ...track, creator: profileMap.get(track.creator_id) || null }));
}

export async function publicProfileSummaries() {
  return rows(
    "profiles",
    "id,display_name,handle,avatar_url,banner_url,bio,is_verified,is_organization_verified,is_business_mode,is_private,country,website_url,current_grade,created_at",
    [
      ["handle", "not.is.null"],
      ["or", "(is_private.eq.false,is_private.is.null)"],
      ["limit", "5000"],
    ],
  );
}

export async function publicPostPages() {
  // Export only explicitly public (or legacy-null visibility) content. Never crawl private,
  // followers-only, group-only, or otherwise restricted posts.
  const posts = await rows(
    "posts",
    "id,slug,public_number,author_id,content,image_url,created_at,view_count,like_count,post_type,visibility,article_title,article_body,video_url,audio_name,profiles!posts_author_id_fkey(display_name,handle,avatar_url,is_verified,is_organization_verified),post_images(image_url,display_order)",
    [
      ["or", "(visibility.eq.public,visibility.is.null)"],
      ["order", "created_at.desc"],
      ["limit", "1000"],
    ],
  );
  return (Array.isArray(posts) ? posts : [])
    .filter((post) => post?.id && (post.content || post.image_url || post.article_title || post.article_body || post.video_url || post.post_images?.length))
    .map((post) => {
      const kind = post.post_type === "article"
        ? "article"
        : (post.post_type === "video" && post.video_url ? "video" : "post");
      return {
        id: String(post.id),
        slug: post.slug ? String(post.slug) : null,
        publicNumber: post.public_number ? String(post.public_number) : null,
        kind,
        createdAt: post.created_at || null,
        videoUrl: post.video_url || null,
        content: postContent(post, kind),
      };
    });
}

async function postById(idOrSlug, requiredType = null) {
  // Public post URLs carry a short number (/post/1080); older links carry a
  // slug, an encoded id, or the raw UUID.
  const raw = String(idOrSlug || "").trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw);
  const column = isUuid ? "id" : /^\d+$/.test(raw) ? "public_number" : "slug";
  const post = await first("posts",
    "id,slug,public_number,author_id,content,image_url,created_at,view_count,like_count,post_type,visibility,article_title,article_body,video_url,audio_name,profiles!posts_author_id_fkey(display_name,handle,avatar_url,is_verified,is_organization_verified),post_images(image_url,display_order)",
    [
      [column, `eq.${raw}`],
      ["or", "(visibility.eq.public,visibility.is.null)"],
      ...(requiredType === "video" ? [["video_url", "not.is.null"]] : []),
    ],
  );
  if (!post) return null;
  if (requiredType && post.post_type && post.post_type !== requiredType) return null;
  return post;
}

function postContent(post, kind = "post") {
  const author = post.profiles || {};
  const authorName = text(author.display_name || author.handle || "AfuChat user");
  const body = text(kind === "article" ? (post.article_body || post.content) : post.content);
  // Fall back to the post's own words so every public post gets a distinct
  // title instead of hundreds of identical "Post on AfuChat" documents.
  const bodyTitle = body ? `${body.slice(0, 70)}${body.length > 70 ? "…" : ""}` : "";
  const title = text(post.article_title || bodyTitle || `${kind[0].toUpperCase()}${kind.slice(1)} on AfuChat`);
  const images = [
    post.image_url,
    ...publicMedia((post.post_images || []).sort((a, b) => (a.display_order || 0) - (b.display_order || 0))),
  ].filter(Boolean);
  return {
    title: `${title} — AfuChat`,
    description: (body || `${kind} shared by @${text(author.handle)}`).slice(0, 300),
    schemaType: kind === "article" ? "Article" : kind === "video" ? "VideoObject" : "SocialMediaPosting",
    image: images.find((url) => typeof url === "string" && /^https:\/\//i.test(url)) || null,
    html: `
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(kind[0].toUpperCase() + kind.slice(1))} by <a href="/${encodeURIComponent(text(author.handle))}">${escapeHtml(authorName)} (@${escapeHtml(author.handle)})</a>${post.created_at ? ` on ${escapeHtml(formatDate(post.created_at))}` : ""}</p>
      ${body ? `<p>${escapeHtml(body)}</p>` : ""}
      ${post.video_url ? `<p>Public video: ${escapeHtml(post.video_url)}</p>` : ""}
      ${images.length ? `<h2>Public media</h2>${listMarkup(images, (url) => `<img src="${escapeHtml(url)}" alt="${escapeHtml(title)}" />`)}` : ""}
      <p>${post.like_count ?? 0} likes · ${post.view_count ?? 0} views</p>
    `,
  };
}

async function channelById(id) {
  return first("channels", "id,name,handle,description,avatar_url,is_public", [
    ["id", `eq.${id}`],
    ["is_public", "eq.true"],
  ]);
}

export async function publicChannels() {
  // Only channels explicitly marked public are eligible for static discovery.
  const channels = await rows(
    "channels",
    "id,name,handle,description,avatar_url,is_public",
    [
      ["is_public", "eq.true"],
      ["order", "name.asc"],
      ["limit", "1000"],
    ],
  );
  return (Array.isArray(channels) ? channels : [])
    .filter((channel) => channel?.id && channel.is_public === true)
    .map((channel) => ({
      id: String(channel.id),
      content: channelContent(channel),
      image: typeof channel.avatar_url === "string" && /^https:\/\//i.test(channel.avatar_url) ? channel.avatar_url : null,
    }));
}

function channelContent(channel) {
  const name = text(channel.name || channel.handle || "Public channel");
  return {
    title: `${name} (@${text(channel.handle)}) — AfuChat`,
    description: text(channel.description || `${name} is a public AfuChat channel.`),
    schemaType: "WebPage",
    image: typeof channel.avatar_url === "string" && /^https:\/\//i.test(channel.avatar_url) ? channel.avatar_url : null,
    html: `
      <h1>${escapeHtml(name)}</h1>
      <p>Public AfuChat channel: @${escapeHtml(channel.handle)}</p>
      ${channel.description ? `<p>${escapeHtml(channel.description)}</p>` : ""}
    `,
  };
}

async function companyBySlug(slug) {
  return first("organization_pages",
    "id,slug,name,tagline,description,logo_url,cover_url,website,industry,org_type,size,founded_year,location,social_links,is_verified,followers_count,posts_count",
    [["slug", `eq.${slug}`]],
  );
}

function companyContent(company) {
  const name = text(company.name || company.slug || "AfuChat company");
  const details = [
    company.industry && `Industry: ${text(company.industry)}`,
    company.org_type && `Type: ${text(company.org_type)}`,
    company.size && `Size: ${text(company.size)}`,
    company.location && `Location: ${text(company.location)}`,
    company.founded_year && `Founded: ${text(company.founded_year)}`,
  ].filter(Boolean);
  return {
    title: `${name} — AfuChat`,
    description: text(company.tagline || company.description || `${name}'s public AfuChat company page.`),
    schemaType: "Organization",
    image: typeof company.logo_url === "string" && /^https:\/\//i.test(company.logo_url) ? company.logo_url : null,
    html: `
      <h1>${escapeHtml(name)}</h1>
      <p>Public AfuChat company page: ${escapeHtml(company.slug)}</p>
      ${company.is_verified ? "<p>Verified organization.</p>" : ""}
      ${company.tagline ? `<p>${escapeHtml(company.tagline)}</p>` : ""}
      ${company.description ? `<p>${escapeHtml(company.description)}</p>` : ""}
      ${details.length ? `<p>${details.map(escapeHtml).join(" · ")}</p>` : ""}
      <p>${company.followers_count ?? 0} followers · ${company.posts_count ?? 0} posts</p>
      ${company.website ? `<p>Website: <a href="${escapeHtml(company.website)}">${escapeHtml(company.website)}</a></p>` : ""}
    `,
  };
}

/**
 * AfuMusic is indexed as the app's own page. This only supplies the metadata
 * and the public track list injected into the real /app/afumusic document.
 */
async function musicContent() {
  const tracks = await publicMusicTracks();
  const free = (Array.isArray(tracks) ? tracks : []).filter(
    (track) => track?.id && Number(track.price_acoin) === 0 && track.status === "published",
  );
  return {
    title: "AfuMusic — free music from independent creators",
    description: free.length
      ? `Listen to ${free.length} free tracks from independent creators on AfuMusic, part of AfuChat.`
      : "Discover and listen to free music from independent creators on AfuMusic, part of AfuChat.",
    canonicalPath: "/app/afumusic",
    schemaType: "CollectionPage",
    schema: {
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: free.length,
        itemListElement: free.slice(0, 100).map((track, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: text(track.title) || "Free track",
          url: "https://afuchat.com/app/afumusic",
        })),
      },
    },
  };
}

async function contentForPath(pathname) {
  const segments = pathname.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean).map(routePart);
  if (!segments.length) return null;

  if (segments[0] === "app" && segments[1] === "afumusic") return musicContent();

  if (segments.length === 1 && !RESERVED_HANDLES.has(segments[0].toLowerCase())) {
    const profile = await profileByHandle(segments[0].replace(/^@/, "").toLowerCase());
    if (profile) return profileContent(profile);
  }

  if (segments[0] === "contact" && segments[1]) {
    const profile = await getProfile(segments[1]);
    return profile ? profileContent(profile) : null;
  }

  if (segments[0] === "id" && segments[1]) {
    const result = await rest("rpc/lookup_profile_by_afu_id", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_afu_id: segments[1].padStart(8, "0") }),
    });
    const profileId = Array.isArray(result) ? result[0]?.id : null;
    const profile = profileId ? await getProfile(profileId) : null;
    return profile ? profileContent(profile) : null;
  }

  if (segments[0] === "post" && segments[1]) {
    const post = await postById(segments[1]);
    return post ? postContent(post) : null;
  }

  if (segments[0] === "article" && segments[1]) {
    const post = await postById(segments[1], "article");
    return post ? postContent(post, "article") : null;
  }

  if (segments[0] === "video" && segments[1]) {
    const post = await postById(segments[1], "video");
    return post ? postContent(post, "video") : null;
  }

  if (segments[0] === "channel" && segments[1]) {
    const channel = await channelById(segments[1]);
    return channel ? channelContent(channel) : null;
  }

  if (segments[0] === "company" && segments[1]) {
    const company = await companyBySlug(segments[1]);
    return company ? companyContent(company) : null;
  }

  return null;
}

// Search engines, social link unfurlers and AI agents that do not execute
// JavaScript. They get a fully server-rendered public document instead of the
// app shell. In-app browsers (TikTok/Facebook/Instagram/Telegram webviews) are
// deliberately NOT matched so real visitors still get the app.
const CRAWLER_PATTERN = /(googlebot|google-inspectiontool|googleother|adsbot-google|mediapartners-google|bingbot|bingpreview|msnbot|yandexbot|yandeximages|duckduckbot|baiduspider|applebot|slurp|sogou|exabot|facebookexternalhit|facebookcatalog|meta-externalagent|facebot|twitterbot|linkedinbot|slackbot|discordbot|pinterestbot|embedly|iframely|redditbot|tumblr|skypeuripreview|vkshare|w3c_validator|bytespider|gptbot|oai-searchbot|chatgpt-user|claudebot|claude-web|anthropic-ai|perplexitybot|perplexity-user|ccbot|amazonbot|cohere-ai|youbot|diffbot|ai2bot|omgili|omgilibot|semrushbot|ahrefsbot|mj12bot|dotbot|rogerbot|screaming frog|sitebulb|scrapy|crawler|spider)/i;

export function isCrawler(userAgent) {
  return CRAWLER_PATTERN.test(String(userAgent || ""));
}

/**
 * A complete, dependency-free HTML document for one public URL: readable
 * content plus the metadata and structured data crawlers and unfurlers read.
 */
export function renderContentDocument(pathname, content) {
  const canonicalPath = content.canonicalPath || pathname;
  const canonicalUrl = `https://afuchat.com${canonicalPath === "/" ? "" : canonicalPath}`;
  const title = escapeHtml(content.title);
  const description = escapeHtml(content.description);
  const image = typeof content.image === "string" && /^https:\/\//i.test(content.image) ? content.image : "";
  const schema = {
    "@context": "https://schema.org",
    "@type": content.schemaType || "WebPage",
    name: content.title,
    description: content.description,
    url: canonicalUrl,
    ...(image ? { image } : {}),
    isPartOf: { "@type": "WebSite", name: "AfuChat", url: "https://afuchat.com/" },
    publisher: { "@type": "Organization", name: "AfuChat", url: "https://afuchat.com/" },
  };
  const safeSchema = JSON.stringify(schema).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${description}">
<link rel="canonical" href="${escapeHtml(canonicalUrl)}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
<meta property="og:site_name" content="AfuChat"><meta property="og:type" content="website">
<meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
<meta property="og:url" content="${escapeHtml(canonicalUrl)}">
${image ? `<meta property="og:image" content="${escapeHtml(image)}"><meta name="twitter:image" content="${escapeHtml(image)}">` : ""}
<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">
<meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}">
<script type="application/ld+json">${safeSchema}</script>
<style>*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:#172033;font:16px/1.65 system-ui,-apple-system,sans-serif}header{padding:18px 22px;background:#fff;border-bottom:1px solid #e5e9f0}header a{color:#3934A3;text-decoration:none;font-weight:800;font-size:20px}main{max-width:780px;margin:30px auto;padding:28px;background:#fff;border:1px solid #e5e9f0;border-radius:16px;overflow-wrap:anywhere}h1{line-height:1.25}p{color:#374151}a{color:#2458d3}img,video{max-width:100%;height:auto;border-radius:12px}@media(max-width:600px){main{margin:16px;padding:20px;border-radius:12px}}</style>
</head><body><header><a href="/">AfuChat</a></header><main>${content.html}<p><a href="${escapeHtml(pathname)}">Open AfuChat</a></p></main></body></html>`;
}

export async function publicContentForPath(pathname) {
  if (!isConfigured()) return null;
  const key = pathname.toLowerCase();
  const cached = cacheGet(key);
  if (cached !== null) return cached;
  try {
    return cacheSet(key, await contentForPath(pathname));
  } catch (error) {
    console.warn("[public-crawler] content generation failed:", error?.message || error);
    cacheSet(key, null);
    return null;
  }
}

export function injectMeta(html, content, pathname = "/") {
  const title = escapeHtml(content.title);
  const description = escapeHtml(content.description);
  const canonicalPath = content.canonicalPath || pathname;
  const canonicalUrl = `https://afuchat.com${canonicalPath === "/" ? "" : canonicalPath}`;
  const image = typeof content.image === "string" && /^https:\/\//i.test(content.image) ? content.image : "";
  const schema = {
    "@context": "https://schema.org",
    "@type": content.schemaType || "WebPage",
    name: content.title,
    description: content.description,
    url: canonicalUrl,
    ...(image ? { image } : {}),
    ...(content.schema || {}),
  };
  const metadata = [
    `<meta name="description" content="${description}">`,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}">`,
    `<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="AfuChat">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}">`,
    image ? `<meta property="og:image" content="${escapeHtml(image)}">` : "",
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${title}">`,
    `<meta name="twitter:description" content="${description}">`,
    image ? `<meta name="twitter:image" content="${escapeHtml(image)}">` : "",
    `<script type="application/ld+json">${JSON.stringify(schema).replaceAll("<", "\\u003c")}</script>`,
  ].filter(Boolean).join("\n    ");

  // Replace in place so repeated builds and requests never stack duplicate tags.
  const cleaned = html
    .replace(/<title>[\s\S]*?<\/title>\s*/gi, "")
    .replace(/<meta\s+name=["']description["'][^>]*>\s*/gi, "")
    .replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, "")
    .replace(/<meta\s+property=["']og:[^"']*["'][^>]*>\s*/gi, "")
    .replace(/<meta\s+name=["']twitter:[^"']*["'][^>]*>\s*/gi, "")
    .replace(/<meta\s+name=["']robots["'][^>]*>\s*/gi, "")
    .replace(/<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>\s*/gi, "");

  const withTitle = cleaned.replace("</head>", `<title>${title}</title></head>`);

  return withTitle.replace("</head>", `${metadata}\n</head>`);
}

export async function decoratePublicHtml(pathname, html) {
  if (!isConfigured() || !html || !/^\/?[^?]*$/i.test(pathname)) return html;
  const content = await publicContentForPath(pathname);
  return content ? injectMeta(html, content, pathname) : html;
}