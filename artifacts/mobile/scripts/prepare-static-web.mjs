import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { publicProfileSummaries, profileContent, publicMusicTracks, publicPostPages } from "./public-crawler.mjs";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "dist");

const routeCopy = {
  "/": {
    title: "AfuChat — Connect, share, and chat",
    description: "AfuChat is a social platform for messaging, communities, posts, stories, video, and AI-powered conversations.",
    body: `
      <h1>AfuChat</h1>
      <p>Connect with people, share moments, join communities, and chat on AfuChat.</p>
      <nav aria-label="AfuChat">
        <a href="/welcome">Get started</a>
        <a href="/discover">Discover public content</a>
        <a href="/about">About AfuChat</a>
        <a href="/help">Help and support</a>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
      </nav>
    `,
  },
  "/about": {
    title: "About AfuChat",
    description: "Learn about AfuChat, a social platform for messaging, communities, and sharing moments.",
    body: "<h1>About AfuChat</h1><p>AfuChat brings messaging, communities, stories, video, payments, and AI-powered conversations together in one social platform.</p>",
  },
  "/discover": {
    title: "Discover public content on AfuChat",
    description: "Explore public posts, creators, communities, and videos on AfuChat.",
    body: "<h1>Discover AfuChat</h1><p>Explore public posts, creators, communities, stories, and videos shared on AfuChat.</p>",
  },
  "/privacy": {
    title: "Privacy Policy — AfuChat",
    description: "Read the AfuChat privacy policy.",
    body: "<h1>Privacy Policy</h1><p>Read how AfuChat handles account, device, and public content data.</p>",
  },
  "/terms": {
    title: "Terms of Service — AfuChat",
    description: "Read the AfuChat terms of service.",
    body: "<h1>Terms of Service</h1><p>Read the terms that apply when using AfuChat.</p>",
  },
  "/help": {
    title: "Help and Support — AfuChat",
    description: "Get help with your AfuChat account and app.",
    body: "<h1>AfuChat Help and Support</h1><p>Find help with your account, privacy, messaging, and app features.</p>",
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

function fallbackFor(route) {
  return routeCopy[route] || {
    title: `${route === "/" ? "AfuChat" : "AfuChat — " + route.slice(1)} `,
    description: "Use AfuChat to connect, share, message, and discover public content.",
    body: `<h1>AfuChat</h1><p>Use AfuChat to connect, share, message, and discover public content.</p><p><a href="/">Return to AfuChat</a></p>`,
  };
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
    const title = content.title.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
    const description = content.description.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
    const canonicalUrl = `https://afuchat.com/@${encodeURIComponent(handle)}`;
    const profilePage = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${canonicalUrl}">
  <meta property="og:type" content="profile">
  <meta property="og:site_name" content="AfuChat">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:url" content="${canonicalUrl}">
  <meta name="robots" content="index,follow">
  <style>
    :root{color-scheme:light dark;font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    *{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:#172033;line-height:1.65}
    header{background:#fff;border-bottom:1px solid #e5e9f0;padding:16px 20px}
    header a{font-weight:750;color:#2563eb;text-decoration:none;font-size:20px}
    main{width:min(760px,calc(100% - 32px));margin:32px auto;background:#fff;border:1px solid #e5e9f0;border-radius:18px;padding:clamp(22px,5vw,42px);overflow-wrap:anywhere}
    h1{line-height:1.2;font-size:clamp(26px,5vw,36px);margin-top:0;color:#111827}
    h2{font-size:20px;margin-top:28px}p{color:#374151}a{color:#2563eb}img{max-width:100%;height:auto;border-radius:12px}
    footer{text-align:center;color:#6b7280;padding:12px 20px 32px;font-size:14px}
    @media(prefers-color-scheme:dark){body{background:#10141c;color:#e5e7eb}header,main{background:#171d28;border-color:#2b3443}h1{color:#f9fafb}p{color:#d1d5db}footer{color:#9ca3af}}
  </style>
</head>
<body>
  <header><a href="https://afuchat.com/">AfuChat</a></header>
  <main>
    ${content.html}
    <p><a href="https://afuchat.com/welcome">Open AfuChat</a></p>
  </main>
  <footer>Public profile on AfuChat</footer>
</body>
</html>`;
    // Expo Router serves public profiles at /@handle. Emit that exact static
    // asset path so Cloudflare Pages returns profile HTML before the SPA fallback.
    await writeFile(join(root, `@${handle}.html`), profilePage);
    // Keep the legacy /handle URL resolving to the same profile document.
    await writeFile(join(root, `${handle}.html`), profilePage);
    profileUrls.push(canonicalUrl);
    generatedProfiles += 1;
  }
} catch (error) {
  console.warn(`[static-web] profile prerender skipped: ${error?.message || error}`);
}

let updated = 0;
for (const filePath of files) {
  const html = await readFile(filePath, "utf8");
  if (html.includes('id="afuchat-static-content"')) continue;

  const route = routeForFile(relative(root, filePath).replaceAll("\\", "/"));
  // Only inject shared public landing routes. Keep authentication and app-only
  // routes untouched because their Expo HTML structures are not crawler pages.
  if (!route || !Object.hasOwn(routeCopy, route)) continue;
  const copy = fallbackFor(route);
  const title = escapeAttribute(copy.title.trim());
  const description = escapeAttribute(copy.description);
  const canonicalUrl = routeCopy[route] ? `https://afuchat.com${route === "/" ? "" : route}` : null;
  const canonicalMetadata = canonicalUrl
    ? `\n    <link rel="canonical" href="${escapeAttribute(canonicalUrl)}">\n    <meta property="og:url" content="${escapeAttribute(canonicalUrl)}">\n  `
    : "";
  // Put real, readable HTML inside the app root. Crawlers and scrapers can
  // extract it from the initial response without running JavaScript. Expo's
  // client renderer replaces the root contents when the interactive app boots.
  const fallback = `
    <main id="afuchat-static-content" aria-label="${title}">
      ${copy.body}
    </main>
  `;
  const metadata = `
    <title>${title}</title>
    <meta name="description" content="${description}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    ${canonicalMetadata}
  `;

  const enhancedHead = html.replace("</head>", `${metadata}</head>`);
  // Match the root opening tag whether Expo emitted an empty root or
  // pre-rendered children. Insert crawler copy at the start of the root.
  const rootPattern = /<div\b(?=[^>]*\bid=["']root["'])[^>]*>/i;
  if (!rootPattern.test(enhancedHead)) {
    throw new Error(`[static-web] expected Expo root element on public route ${route}; refusing to emit a JS-only crawler page`);
  }
  const enhanced = enhancedHead.replace(rootPattern, (openingTag) => `${openingTag}${fallback}`);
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
 let generatedPublicChannels = 0;
 const publicChannelUrls = [];
 try {
   const channels = await publicChannels();
   const channelRoot = join(root, "channel");
   await (await import("node:fs/promises")).mkdir(channelRoot, { recursive: true });
   const escapeChannel = (value) => String(value ?? "")
     .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
     .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
   for (const channel of Array.isArray(channels) ? channels : []) {
     const id = String(channel?.id || "").trim();
     if (!/^[a-zA-Z0-9-]{8,100}$/.test(id)) continue;
     const canonicalUrl = `https://afuchat.com/channel/${encodeURIComponent(id)}`;
     const title = escapeChannel(channel.content?.title || "Public AfuChat channel");
     const description = escapeChannel(String(channel.content?.description || "Public channel on AfuChat").slice(0, 300));
     const imageUrl = channel.image || "";
     const schema = JSON.stringify({
       "@context": "https://schema.org",
       "@type": "WebPage",
       "name": channel.content?.title || "Public AfuChat channel",
       "description": String(channel.content?.description || "Public channel on AfuChat").slice(0, 300),
       "url": canonicalUrl,
       "publisher": { "@type": "Organization", "name": "AfuChat", "url": "https://afuchat.com/" },
     }).replaceAll("<", "\\u003c");
     const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>${title}</title><meta name="description" content="${description}"><link rel="canonical" href="${canonicalUrl}"><meta name="robots" content="index,follow">
 <meta property="og:site_name" content="AfuChat"><meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${canonicalUrl}">
 ${imageUrl ? `<meta property="og:image" content="${escapeChannel(imageUrl)}"><meta name="twitter:image" content="${escapeChannel(imageUrl)}">` : ""}
 <meta name="twitter:card" content="${imageUrl ? "summary_large_image" : "summary"}"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}">
 <script type="application/ld+json">${schema}</script>
 <style>*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:#172033;font:16px/1.65 system-ui,sans-serif}header{padding:18px 22px;background:#fff;border-bottom:1px solid #e5e9f0}header a{color:#1f65ce;text-decoration:none;font-weight:800;font-size:20px}main{max-width:780px;margin:30px auto;padding:28px;background:#fff;border:1px solid #e5e9f0;border-radius:16px;overflow-wrap:anywhere}img{max-width:100%;height:auto;border-radius:12px}a{color:#2458d3}</style></head>
 <body><header><a href="/">AfuChat</a></header><main>${channel.content?.html || "<h1>Public AfuChat channel</h1>"}<p><a href="/welcome">Open AfuChat</a></p></main></body></html>`;
     await writeFile(join(channelRoot, `${id}.html`), page);
     publicChannelUrls.push(canonicalUrl);
     generatedPublicChannels += 1;
   }
 } catch (error) {
   console.warn(`[static-web] public channel prerender skipped: ${error?.message || error}`);
 }

 // Generate individual server-rendered pages for recent public posts, articles, and videos.
 // These are crawler-facing static documents; the React Native app UI is untouched.
 let generatedPublicPosts = 0;
 const publicPostUrls = [];
 try {
   const posts = await publicPostPages();
   const contentRoot = join(root, "public-content");
   await (await import("node:fs/promises")).mkdir(contentRoot, { recursive: true });
   const escapeHtml = (value) => String(value ?? "")
     .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
     .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
   for (const item of Array.isArray(posts) ? posts : []) {
     const id = String(item?.id || "").trim();
     if (!/^[a-zA-Z0-9-]{8,100}$/.test(id) || !["post", "article", "video"].includes(item.kind)) continue;
     const route = `/${item.kind}/${encodeURIComponent(id)}`;
     const canonicalUrl = `https://afuchat.com${route}`;
     const title = escapeHtml(item.content?.title || "Public content on AfuChat");
     const description = escapeHtml(String(item.content?.description || "Public content shared on AfuChat").slice(0, 300));
     const body = item.content?.html || "<p>Public content shared on AfuChat.</p>";
     const schemaType = item.kind === "article" ? "Article" : item.kind === "video" ? "VideoObject" : "SocialMediaPosting";
     const schema = {
       "@context": "https://schema.org",
       "@type": schemaType,
       "headline": item.content?.title || "Public content on AfuChat",
       "description": String(item.content?.description || "Public content shared on AfuChat").slice(0, 300),
       "url": canonicalUrl,
       ...(item.content?.image ? { "image": item.content.image } : {}),
       "datePublished": item.createdAt || undefined,
       "publisher": { "@type": "Organization", "name": "AfuChat", "url": "https://afuchat.com/" },
       ...(item.kind === "video" && item.videoUrl ? { "contentUrl": item.videoUrl } : {}),
     };
     const safeSchema = JSON.stringify(schema).replaceAll("<", "\\u003c");
     const previewImage = typeof item.content?.image === "string" && /^https:\/\//i.test(item.content.image) ? item.content.image : "";
     const page = `<!doctype html>
 <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>${title}</title><meta name="description" content="${description}">
 <link rel="canonical" href="${canonicalUrl}"><meta name="robots" content="index,follow">
 <meta property="og:site_name" content="AfuChat"><meta property="og:type" content="${item.kind === "article" ? "article" : item.kind === "video" ? "video.other" : "website"}">
 <meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${canonicalUrl}">
 ${previewImage ? `<meta property="og:image" content="${escapeHtml(previewImage)}"><meta name="twitter:image" content="${escapeHtml(previewImage)}">` : ""}
 <meta name="twitter:card" content="${previewImage ? "summary_large_image" : "summary"}"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}">
 <script type="application/ld+json">${safeSchema}</script>
 <style>*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:#172033;font:16px/1.65 system-ui,-apple-system,sans-serif}header{padding:18px 22px;background:#fff;border-bottom:1px solid #e5e9f0}header a{color:#1f65ce;text-decoration:none;font-weight:800;font-size:20px}main{max-width:780px;margin:30px auto;padding:28px;background:#fff;border:1px solid #e5e9f0;border-radius:16px;overflow-wrap:anywhere}h1{line-height:1.25}p{color:#374151}a{color:#2458d3}img,video{max-width:100%;height:auto;border-radius:12px}@media(max-width:600px){main{margin:16px;padding:20px;border-radius:12px}}</style>
 </head><body><header><a href="/">AfuChat</a></header><main>${body}<p><a href="/welcome">Open AfuChat</a></p></main></body></html>`;
     const routeDirectory = join(root, item.kind);
     await (await import("node:fs/promises")).mkdir(routeDirectory, { recursive: true });
     await writeFile(join(routeDirectory, `${id}.html`), page);
     publicPostUrls.push(canonicalUrl);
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
  "",
  "# Public pages are searchable; model-training crawler remains opted out.",
  "User-agent: OAI-SearchBot",
  "Allow: /",
  "",
  "User-agent: ChatGPT-User",
  "Allow: /",
  "",
  "User-agent: GPTBot",
  "Disallow: /",
  "",
  "Sitemap: https://afuchat.com/sitemap.xml",
  "",
].join("\n"));

console.log(`[static-web] embedded JavaScript-independent HTML in ${updated} HTML routes, prerendered ${generatedProfiles} public profiles and ${generatedFreeMusic} free music pages, and generated ${generatedPublicPosts} public post/article/video pages and ${generatedPublicChannels} public channel pages plus canonical metadata, sitemap.xml, and crawler-specific robots.txt`);