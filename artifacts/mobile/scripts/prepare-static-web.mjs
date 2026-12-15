import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { injectMeta, publicChannels, publicProfileSummaries, profileContent, publicMusicTracks, publicPostPages } from "./public-crawler.mjs";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "dist");

const routeCopy = {
  "/": {
    title: "AfuChat — Connect, share, and chat",
    description: "AfuChat is a social platform for messaging, communities, posts, stories, video, and AI-powered conversations.",
  },
  "/welcome": {
    title: "AfuChat — Connect, share, and chat",
    description: "AfuChat is a social platform for messaging, communities, posts, stories, video, and AI-powered conversations.",
  },
  "/about": {
    title: "About AfuChat",
    description: "Learn about AfuChat, a social platform for messaging, communities, and sharing moments.",
  },
  "/discover": {
    title: "Discover public content on AfuChat",
    description: "Explore public posts, creators, communities, and videos on AfuChat.",
  },
  "/privacy": {
    title: "Privacy Policy — AfuChat",
    description: "Read the AfuChat privacy policy.",
  },
  "/terms": {
    title: "Terms of Service — AfuChat",
    description: "Read the AfuChat terms of service.",
  },
  "/help": {
    title: "Help and Support — AfuChat",
    description: "Get help with your AfuChat account and app.",
  },
  "/support": {
    title: "Support — AfuChat",
    description: "Contact AfuChat support about your account, safety, or the app.",
  },
  "/account-deletion": {
    title: "Delete your account — AfuChat",
    description: "How to permanently delete your AfuChat account and its data.",
  },
  "/child-safety": {
    title: "Child safety — AfuChat",
    description: "AfuChat's child safety standards and how to report a concern.",
  },
  "/profile-private": {
    title: "Private profile — AfuChat",
    description: "This AfuChat profile is private; only information AfuChat makes public is shown.",
  },
};

function routeForFile(fileName) {
  if (fileName === "index.html") return "/";
  if (!fileName.endsWith(".html")) return null;
  const route = `/${fileName.slice(0, -".html".length)}`;
  return route.replace(/\/index$/, "");
}

function escapeAttribute(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

async function htmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await htmlFiles(path)));
    else if (entry.isFile() && entry.name.endsWith(".html")) files.push(path);
  }
  return files;
}

const files = await htmlFiles(root);
let generatedProfiles = 0;
const profileUrls = [];
try {
  const template = await readFile(join(root, "[handle].html"), "utf8");
  const profiles = await publicProfileSummaries();
  for (const profile of Array.isArray(profiles) ? profiles : []) {
    const handle = String(profile?.handle || "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(handle)) continue;
    if (routeCopy[`/${handle}`] || handle === "index") continue;
    const content = profileContent({
      profile,
      followers: null,
      following: null,
      posts: null,
      grid: [],
    });
    // Start from Expo's real [handle] route document so browsers load the
    // existing React Native profile screen and its original styles/scripts.
    const profilePage = injectMeta(template, content, `/@${handle}`);
    await writeFile(join(root, `@${handle}.html`), profilePage);
    // Keep the legacy /handle URL resolving to the same profile document.
    await writeFile(join(root, `${handle}.html`), profilePage);
    profileUrls.push(`https://afuchat.com/@${encodeURIComponent(handle)}`);
    generatedProfiles += 1;
  }
} catch (error) {
  console.warn(`[static-web] profile prerender skipped: ${error?.message || error}`);
}

let updated = 0;
for (const filePath of files) {
  const html = await readFile(filePath, "utf8");

  const route = routeForFile(relative(root, filePath).replaceAll("\\", "/"));
  // Only update metadata on shared public routes. Keep rendered app content
  // entirely in the Expo application rather than duplicating it in the HTML.
  if (!route || !Object.hasOwn(routeCopy, route)) continue;
  const copy = routeCopy[route];
  const title = escapeAttribute(copy.title.trim());
  const description = escapeAttribute(copy.description);
  const canonicalUrl = `https://afuchat.com${route === "/" ? "" : route}`;
  const metadata = `
    <meta name="description" content="${description}">
    <meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="AfuChat">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <link rel="canonical" href="${escapeAttribute(canonicalUrl)}">
    <meta property="og:url" content="${escapeAttribute(canonicalUrl)}">
  `;

  // Replace the existing tags instead of stacking new ones, so running the
  // build twice never leaves duplicate titles or canonical links.
  const cleaned = html
    .replace(/<title>[\s\S]*?<\/title>\s*/gi, "")
    .replace(/<meta\s+name=["']description["'][^>]*>\s*/gi, "")
    .replace(/<meta\s+name=["']robots["'][^>]*>\s*/gi, "")
    .replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, "")
    .replace(/<meta\s+property=["']og:[^"']*["'][^>]*>\s*/gi, "");
  const withTitle = cleaned.replace("</head>", `<title>${title}</title></head>`);
  const enhanced = withTitle.replace("</head>", `${metadata}</head>`);
  await writeFile(filePath, enhanced);
  updated += 1;
}


// Generate standalone, login-free pages only for published tracks priced at zero ACoin.
// Paid tracks are deliberately excluded from both the pages and sitemap.
let generatedFreeMusic = 0;
const musicUrls = [];
try {
  const tracks = await publicMusicTracks();
  const musicRoot = join(root, "music");
  await (await import("node:fs/promises")).mkdir(musicRoot, { recursive: true });
  const escapeHtml = (value) => String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  const musicItems = [];
  for (const track of Array.isArray(tracks) ? tracks : []) {
    const id = String(track?.id || "").trim();
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(id) || Number(track.price_acoin) !== 0 || track.status !== "published") continue;
    const title = String(track.title || "Free track").trim();
    const creator = track.creator?.display_name || track.creator?.handle || track.artist || "AfuMusic creator";
    const artistHandle = track.creator?.handle ? `@${track.creator.handle}` : "";
    const canonicalUrl = `https://afuchat.com/music/${encodeURIComponent(id)}/`;
    const audioUrl = typeof track.audio_url === "string" && /^https:\/\//i.test(track.audio_url) ? track.audio_url : "";
    const duration = Number(track.duration_seconds) > 0 ? `${Math.floor(Number(track.duration_seconds) / 60)}:${String(Math.floor(Number(track.duration_seconds) % 60)).padStart(2, "0")}` : "";
    const pageTitle = escapeHtml(`${title} by ${creator} — Free AfuMusic`);
    const description = escapeHtml(`Listen to ${title} by ${creator} for free on AfuChat AfuMusic.`);
    const target = join(musicRoot, id);
    await (await import("node:fs/promises")).mkdir(target, { recursive: true });
    const trackPage = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${pageTitle}</title><meta name="description" content="${description}">
<link rel="canonical" href="${canonicalUrl}"><meta name="robots" content="index,follow">
<meta property="og:type" content="music.song"><meta property="og:site_name" content="AfuChat">
<meta property="og:title" content="${pageTitle}"><meta property="og:description" content="${description}">
<meta property="og:url" content="${canonicalUrl}">
<style>*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:#172033;font:16px/1.6 system-ui,sans-serif}header{padding:18px 22px;background:#fff;border-bottom:1px solid #e5e9f0}header a{color:#2458d3;text-decoration:none;font-weight:800;font-size:20px}main{max-width:760px;margin:32px auto;padding:28px;background:#fff;border:1px solid #e5e9f0;border-radius:16px}h1{line-height:1.2}p{color:#4b5563}audio{width:100%;margin:18px 0}a{color:#2458d3}@media(max-width:600px){main{margin:16px;padding:20px;border-radius:12px}}</style></head>
<body><header><a href="/">AfuChat</a> / <a href="/music/">AfuMusic</a></header><main>
<p>FREE · AfuMusic</p><h1>${pageTitle}</h1><p>By ${escapeHtml(creator)} ${escapeHtml(artistHandle)}</p>
<p>Genre: ${escapeHtml(track.genre || "Other")}${duration ? ` · Duration: ${duration}` : ""}${Number(track.play_count ?? track.usage_count ?? 0) > 0 ? ` · ${Number(track.play_count ?? track.usage_count)} plays` : ""}</p>
${audioUrl ? `<audio controls preload="none" src="${escapeHtml(audioUrl)}">Your browser does not support audio playback.</audio>` : "<p>Audio preview is not available on this page yet.</p>"}
<p>This track is published as free music on AfuChat. <a href="/welcome">Open AfuChat</a></p>
</main></body></html>`;
    await writeFile(join(target, "index.html"), trackPage);
    musicItems.push({ id, title, creator, genre: track.genre || "Other", url: canonicalUrl });
    musicUrls.push(canonicalUrl);
    generatedFreeMusic += 1;
  }
  const listing = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Free Music — AfuMusic</title><meta name="description" content="Discover and listen to free music from independent creators on AfuChat AfuMusic."><link rel="canonical" href="https://afuchat.com/music/"><meta name="robots" content="index,follow"><style>*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:#172033;font:16px/1.6 system-ui,sans-serif}header{padding:18px 22px;background:#fff;border-bottom:1px solid #e5e9f0}header a{color:#2458d3;text-decoration:none;font-weight:800;font-size:20px}main{max-width:900px;margin:30px auto;padding:24px}li{margin:0;padding:14px 0;border-bottom:1px solid #e5e9f0}a{color:#2458d3;font-weight:650}</style></head><body><header><a href="/">AfuChat</a> / AfuMusic</header><main><h1>Free music on AfuChat</h1><p>Listen to published tracks offered at no cost by independent creators.</p>${musicItems.length ? `<ul>${musicItems.map(item => `<li><a href="${item.url}">${escapeHtml(item.title)}</a> — ${escapeHtml(item.creator)} · ${escapeHtml(item.genre)}</li>`).join("")}</ul>` : "<p>No free tracks are currently available.</p>"}</main></body></html>`;
  await writeFile(join(musicRoot, "index.html"), listing);
  musicUrls.push("https://afuchat.com/music/");
} catch (error) {
  console.warn(`[static-web] free music prerender skipped: ${error?.message || error}`);
}



 // Public channels are indexed only when their database record explicitly sets is_public=true.
 // Each page is the app's own channel document, so visitors and crawlers see the
 // exact AfuChat layout; only metadata and structured data are injected.
 let generatedPublicChannels = 0;
 const publicChannelUrls = [];
 try {
   const channels = await publicChannels();
   const channelRoot = join(root, "channel");
   const channelTemplate = await readFile(join(channelRoot, "[id].html"), "utf8");
   for (const channel of Array.isArray(channels) ? channels : []) {
     const id = String(channel?.id || "").trim();
     if (!/^[a-zA-Z0-9-]{8,100}$/.test(id)) continue;
     const route = `/channel/${encodeURIComponent(id)}`;
     const page = injectMeta(channelTemplate, { ...channel.content, image: channel.image }, route);
     await writeFile(join(channelRoot, `${id}.html`), page);
     publicChannelUrls.push(`https://afuchat.com${route}`);
     generatedPublicChannels += 1;
   }
 } catch (error) {
   console.warn(`[static-web] public channel prerender skipped: ${error?.message || error}`);
 }

 // Generate app-document pages for recent public posts, articles, and videos.
 // Each page is the app's own route document, so the public URL renders the same
 // AfuChat layout as the app; only metadata and structured data are injected.
 let generatedPublicPosts = 0;
 const publicPostUrls = [];
 try {
   const posts = await publicPostPages();
   const postTemplates = new Map();
   for (const item of Array.isArray(posts) ? posts : []) {
     // Public post URLs use the short numeric id (/post/1080); fall back to the
     // slug or row id only when a row has no number yet.
     const id = String(item?.publicNumber || item?.slug || item?.id || "").trim();
     if (!/^[a-zA-Z0-9-]{1,100}$/.test(id) || !["post", "article", "video"].includes(item.kind)) continue;
     const route = `/${item.kind}/${encodeURIComponent(id)}`;
     if (!postTemplates.has(item.kind)) {
       postTemplates.set(item.kind, await readFile(join(root, item.kind, "[id].html"), "utf8"));
     }
     const page = injectMeta(postTemplates.get(item.kind), {
       ...item.content,
       schema: {
         ...(item.createdAt ? { datePublished: item.createdAt } : {}),
         ...(item.createdAt ? { datePublished: item.createdAt } : {}),
         ...(item.kind === "video" && item.videoUrl ? { contentUrl: item.videoUrl } : {}),
         publisher: { "@type": "Organization", name: "AfuChat", url: "https://afuchat.com/" },
       },
     }, route);
     await writeFile(join(root, item.kind, `${id}.html`), page);
     publicPostUrls.push(`https://afuchat.com${route}`);
     generatedPublicPosts += 1;
   }
 } catch (error) {
   console.warn(`[static-web] public content prerender skipped: ${error?.message || error}`);
 }

const publicUrls = Object.keys(routeCopy).map((route) => `https://afuchat.com${route === "/" ? "" : route}`);
publicUrls.push(...profileUrls, ...musicUrls, ...publicPostUrls, ...publicChannelUrls);
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${publicUrls.map((url) => `  <url><loc>${url}</loc></url>`).join("\n")}\n</urlset>\n`;
await writeFile(join(root, "sitemap.xml"), sitemap);
await writeFile(join(root, "robots.txt"), [
  "User-agent: *",
  "Allow: /",
  "Disallow: /chats",
  "Disallow: /settings",
  "Disallow: /wallet",
  "",
  "# Public profiles, posts, articles, videos, music and channels are open to",
  "# search engines, social unfurlers and AI assistants. Their titles,",
  "# descriptions and structured data are server-rendered into the real app",
  "# document, so crawlers can render and screenshot the same layout users see.",
  ...["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-Web", "anthropic-ai", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended", "CCBot", "Amazonbot", "meta-externalagent"]
    .flatMap((agent) => [`User-agent: ${agent}`, "Allow: /", ""]),
  "Sitemap: https://afuchat.com/sitemap.xml",
  "",
].join("\n"));

console.log(`[static-web] updated metadata for ${updated} app routes, generated ${generatedProfiles} public profile routes, ${generatedFreeMusic} free music pages, ${generatedPublicPosts} public post/article/video pages, and ${generatedPublicChannels} public channel pages plus sitemap.xml and crawler-specific robots.txt`);