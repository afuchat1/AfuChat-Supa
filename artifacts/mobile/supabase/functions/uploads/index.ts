// uploads — Supabase Edge Function (Deno)
// Handles all media uploads to Cloudflare R2.
//
// Routes:
//   POST   /uploads/sign     → presigned PUT URL for direct R2 upload
//   POST   /uploads/upload   → proxied upload (bytes → R2 server-side)
//   GET    /uploads/usage    → storage usage stats for the caller
//   GET    /uploads/list     → list user files in a bucket
//   DELETE /uploads/object   → delete an R2 object
//
// Supabase secrets used (set via Dashboard → Settings → Edge Functions):
//   SUPABASE_URL                  — auto-injected
//   SUPABASE_SERVICE_ROLE_KEY     — auto-injected
//   CLOUDFLARE_ACCOUNT_ID         — Cloudflare account ID
//   CLOUDFLARE_R2_ACCESS_KEY_ID   — R2 API token key ID
//   CLOUDFLARE_R2_SECRET_ACCESS_KEY — R2 API token secret
//   R2_BUCKET                     — R2 bucket name (e.g. "afuchat-media")
//   R2_PUBLIC_BASE_URL            — CDN base URL (e.g. "https://cdn.afuchat.com")
//
// R2 key structure: {logical-bucket}/{user-id}/{filename}
// CDN URL:          {R2_PUBLIC_BASE_URL}/{logical-bucket}/{user-id}/{filename}
//
// Auth has two tiers:
//   - Signed-in callers (current builds) own their paths and get every route.
//   - Older installed builds only send the public anon key, so they upload from
//     a small daily quota into {logical-bucket}/legacy/{client-hash}/... — they
//     never write into a real user's folder.

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
} from "npm:@aws-sdk/client-s3";
import { getSignedUrl } from "npm:@aws-sdk/s3-request-presigner";

// ── CORS ────────────────────────────────────────────────────────────────────

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

// ── Config ───────────────────────────────────────────────────────────────────

interface Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBaseUrl: string;
  supabaseUrl: string;
  serviceRoleKey: string;
}

function getConfig(): Config {
  return {
    accountId: Deno.env.get("CLOUDFLARE_ACCOUNT_ID") ?? "",
    accessKeyId: Deno.env.get("CLOUDFLARE_R2_ACCESS_KEY_ID") ?? "",
    secretAccessKey: Deno.env.get("CLOUDFLARE_R2_SECRET_ACCESS_KEY") ?? "",
    bucket: Deno.env.get("R2_BUCKET") ?? "afuchat-media",
    publicBaseUrl: (Deno.env.get("R2_PUBLIC_BASE_URL") ?? "").replace(/\/$/, ""),
    supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
    serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  };
}

function getS3Client(cfg: Config): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
}

// ── Auth ─────────────────────────────────────────────────────────────────────

async function verifyAuth(req: Request, cfg: Config): Promise<string | null> {
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return null;
  if (!cfg.serviceRoleKey) return null;

  const admin = createClient(cfg.supabaseUrl, cfg.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: { user }, error } = await admin.auth.getUser(token);
  if (error || !user) return null;
  return user.id;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Build the R2 object key from logical bucket + caller-supplied path.
 * Key structure: {logicalBucket}/{callerPath}
 * The callerPath from the app is always "{userId}/{filename}", so the full key
 * ends up as "{logicalBucket}/{userId}/{filename}" — a clean, routable path.
 */
function buildKey(logicalBucket: string, callerPath: string): string {
  // Strip leading slashes so we never double-slash.
  const bucket = logicalBucket.replace(/^\/+/, "").replace(/\/+$/, "");
  const path = callerPath.replace(/^\/+/, "");
  const parts = path.split("/").filter(Boolean);
  if (!bucket || !parts.length || parts.some((part) => part === "." || part === "..")) {
    throw new Error("Invalid storage path");
  }
  return `${bucket}/${path}`;
}

function publicUrl(cfg: Config, key: string): string {
  return `${cfg.publicBaseUrl}/${key}`;
}

/**
 * Chat attachments are stored under "chat-files/". The legacy "chat-media/"
 * prefix is covered by a bucket retention rule that removes objects after about
 * a month, which is why files sent to old conversations stopped loading. Older
 * builds still request "chat-media", so map it (and its alias) to the durable
 * prefix instead of writing into the purged one.
 */
const BUCKET_ALIAS: Record<string, string> = {
  "chat-media": "chat-files",
  "chat-attachments": "chat-files",
};

function canonicalBucket(name: string): string {
  return BUCKET_ALIAS[name] ?? name;
}

// Files are served from the CDN on the app's own domain, so an HTML, SVG or
// script content type would let a user publish a phishing page there.
const BLOCKED_CONTENT_TYPE = /^(text\/html|application\/xhtml\+xml|image\/svg\+xml|application\/(java|ecma)script|text\/javascript|application\/xml|text\/xml)/i;

/** Returns the normalized content type, or null when it must be refused. */
function safeContentType(value: string): string | null {
  const type = (value.split(";")[0] ?? "").trim().toLowerCase();
  if (!type) return "application/octet-stream";
  if (BLOCKED_CONTENT_TYPE.test(type)) return null;
  return type;
}

// Proxied uploads are buffered in memory, so cap them explicitly.
const MAX_PROXIED_UPLOAD_BYTES = 200 * 1024 * 1024;

/**
 * A caller may only write inside their own folder. App-generated paths are
 * always "{userId}/...", so anything else is an attempt to write into another
 * user's media (for example overwriting their avatar).
 */
function ownsPath(userId: string, callerPath: string): boolean {
  const firstSegment = callerPath.split("/").filter(Boolean)[0];
  return firstSegment === userId;
}

// ── Legacy tier (older installed builds) ──────────────────────────────────────

/** Anonymous (legacy build) uploads allowed per client address per UTC day. */
const LEGACY_DAILY_LIMIT = 40;
/** Legacy uploads also draw from a daily byte budget so storage stays bounded. */
const LEGACY_DAILY_BYTE_LIMIT = 500 * 1024 * 1024; // 500 MB
/**
 * A presigned PUT cannot be measured after the fact and installed builds never
 * declare a file size, so every legacy sign request reserves a fixed slice of
 * the daily byte budget. That keeps presigned uploads accounted for instead of
 * recording zero bytes.
 */
const LEGACY_SIGN_BYTE_RESERVATION = 50 * 1024 * 1024; // 50 MB
/** Legacy files live under their own prefix, never inside a real user's folder. */
const LEGACY_PREFIX = "legacy";
/** Logical bucket names are flat keys; anything else is not a real bucket. */
const LEGACY_BUCKET = /^[a-z0-9][a-z0-9-]{0,40}$/;

const LEGACY_LIMIT_ERROR =
  "Upload limit reached for this network today. Please update AfuChat or try again tomorrow.";

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function clientAddress(req: Request): string {
  // Cloudflare's header is authoritative; otherwise take the last proxy-appended
  // hop so a caller cannot rotate a spoofed first entry to reset its quota.
  const cf = (req.headers.get("cf-connecting-ip") ?? "").trim();
  if (cf) return cf;
  const forwarded = (req.headers.get("x-forwarded-for") ?? "").split(",").map((p) => p.trim());
  return forwarded.filter(Boolean).pop() || "unknown";
}

/** Reads the role claim from a JWT the gateway has already verified. */
function jwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

/**
 * Returns the client hash for a legacy caller, or null for anything else.
 *
 * The gateway has already verified the token's signature and expiry
 * (`verify_jwt`), so its role claim is trustworthy. Only the public anon role
 * gets the legacy tier; a user token whose session no longer resolves stays
 * unauthorized instead of silently becoming anonymous.
 */
async function legacyClientHash(req: Request): Promise<string | null> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (jwtRole(token) !== "anon") return null;
  return await sha256Hex(`${clientAddress(req)}:${token}`);
}

/**
 * Legacy writes are namespaced under legacy/{client-hash}/..., so they cannot
 * overwrite anyone's media and stay easy to audit or clean up.
 */
function legacyPath(clientHash: string, callerPath: string): string {
  const clean = callerPath.replace(/^\/+/, "");
  return `${LEGACY_PREFIX}/${clientHash}/${clean}`;
}

/** Returns a 429 response when the legacy caller is over quota, else null. */
async function legacyQuotaResponse(
  cfg: Config,
  clientHash: string,
  bytes: number,
): Promise<Response | null> {
  // Never break released builds because the counter is unavailable.
  if (!cfg.serviceRoleKey) {
    console.error("[uploads] SUPABASE_SERVICE_ROLE_KEY is not configured");
    return null;
  }

  const admin = createClient(cfg.supabaseUrl, cfg.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await admin.rpc("consume_legacy_upload_quota", {
    p_client_hash: clientHash,
    p_bytes: Math.max(0, Math.floor(bytes)),
    p_limit: LEGACY_DAILY_LIMIT,
    p_byte_limit: LEGACY_DAILY_BYTE_LIMIT,
  });
  if (error) {
    console.error("[uploads] legacy quota check failed:", error.message);
    return null;
  }
  if (!data?.allowed) return json({ error: LEGACY_LIMIT_ERROR }, 429);
  return null;
}

// ── Handler ───────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  const cfg = getConfig();

  if (!cfg.accountId || !cfg.accessKeyId || !cfg.secretAccessKey) {
    console.error("[uploads] R2 credentials not configured");
    return json({ error: "Storage service not configured" }, 503);
  }
  if (!cfg.publicBaseUrl) {
    console.error("[uploads] R2_PUBLIC_BASE_URL not set");
    return json({ error: "Storage service not configured" }, 503);
  }

  // Extract the action from the URL path.
  // Deployed URL: https://<project>.functions.supabase.co/uploads/<action>
  // or:           https://<project>.supabase.co/functions/v1/uploads/<action>
  const url = new URL(req.url);
  const segments = url.pathname.split("/").filter(Boolean);
  const action = segments[segments.length - 1]; // last non-empty segment

  // A real session gets the full tier. Older builds that only hold the public
  // anon key are served from the bounded legacy tier instead of being refused.
  const userId = await verifyAuth(req, cfg);
  const legacyHash = userId ? null : await legacyClientHash(req);
  if (!userId && !legacyHash) return json({ error: "Unauthorized" }, 401);
  // Older builds only ever uploaded; every other route needs a real session.
  if (legacyHash && action !== "sign" && action !== "upload") {
    return json({ error: "Unauthorized" }, 401);
  }

  const s3 = getS3Client(cfg);

  try {

    // ── POST /uploads/sign ──────────────────────────────────────────────────
    // Returns a presigned PUT URL so the client can stream bytes directly to R2.
    if (action === "sign" && req.method === "POST") {
      let body: { bucket?: string; path?: string; contentType?: string } = {};
      try { body = await req.json(); } catch { /* empty body is fine */ }

      const logicalBucket = (body.bucket ?? "uploads").trim();
      const rawPath = (body.path ?? "").trim();
      const callerPath = legacyHash
        ? legacyPath(legacyHash, rawPath || `${Date.now()}`)
        : rawPath || `${userId}/${Date.now()}`;
      const contentType = safeContentType(body.contentType ?? "application/octet-stream");
      if (!contentType) return json({ error: "Unsupported content type" }, 400);

      if (legacyHash && !LEGACY_BUCKET.test(logicalBucket)) {
        return json({ error: "Invalid bucket" }, 400);
      }
      if (!legacyHash && !ownsPath(userId!, callerPath)) {
        console.warn(`[uploads/sign] Forbidden path: userId=${userId} path=${callerPath}`);
        return json({ error: "Forbidden" }, 403);
      }

      if (legacyHash) {
        const denied = await legacyQuotaResponse(cfg, legacyHash, LEGACY_SIGN_BYTE_RESERVATION);
        if (denied) return denied;
      }

      const key = buildKey(canonicalBucket(logicalBucket), callerPath);
      const cdnUrl = publicUrl(cfg, key);

      const command = new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: key,
        ContentType: contentType,
      });

      // Presigned URL valid for 5 minutes — plenty for large video uploads.
      const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });

      console.log(`[uploads/sign] caller=${userId ?? `legacy:${legacyHash}`} key=${key}`);
      return json({ uploadUrl, publicUrl: cdnUrl, key });
    }

    // ── POST /uploads/read ───────────────────────────────────────────────────
    // Returns a short-lived R2 GET URL for a private AfuMusic track. The
    // database check is intentionally server-side so a client cannot turn a
    // track key into an unrestricted download URL.
    if (action === "read" && req.method === "POST") {
      let body: { bucket?: string; path?: string; trackId?: string } = {};
      try { body = await req.json(); } catch { /* invalid body handled below */ }

      const logicalBucket = (body.bucket ?? "").trim();
      const callerPath = (body.path ?? "").trim();
      const trackId = (body.trackId ?? "").trim();
      if (logicalBucket !== "music" || !callerPath || !trackId) {
        return json({ error: "A music bucket, path, and trackId are required" }, 400);
      }

      const admin = createClient(cfg.supabaseUrl, cfg.serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: track, error: trackError } = await admin
        .from("music_tracks")
        .select("creator_id,price_acoin,storage_path,status")
        .eq("id", trackId)
        .maybeSingle();

      if (trackError) throw trackError;
      if (
        !track ||
        track.status !== "published" ||
        track.storage_path !== callerPath
      ) {
        return json({ error: "Track not available" }, 404);
      }

      const isCreator = track.creator_id === userId;
      if (!isCreator && (track.price_acoin ?? 0) > 0) {
        const { data: purchase, error: purchaseError } = await admin
          .from("music_purchases")
          .select("id")
          .eq("track_id", trackId)
          .eq("buyer_id", userId)
          .maybeSingle();
        if (purchaseError) throw purchaseError;
        if (!purchase) {
          // A track saved as a public profile favorite is playable straight from
          // that profile — the owner bought it and chose to share it there.
          const { data: favoriteOwner, error: favoriteError } = await admin
            .from("profiles")
            .select("id, is_private")
            .eq("favorite_track_id", trackId)
            .limit(1)
            .maybeSingle();
          if (favoriteError) throw favoriteError;
          if (!favoriteOwner || favoriteOwner.is_private) {
            return json({ error: "Purchase required" }, 403);
          }
        }
      }

      const key = buildKey(logicalBucket, callerPath);
      const readUrl = await getSignedUrl(
        s3,
        new GetObjectCommand({ Bucket: cfg.bucket, Key: key }),
        { expiresIn: 3600 },
      );
      return json({ url: readUrl, key });
    }

    // ── POST /uploads/upload ────────────────────────────────────────────────
    // Proxied upload: client POSTs bytes here, we stream them to R2.
    // Used as fallback when direct presigned PUT is unavailable (e.g. web).
    if (action === "upload" && req.method === "POST") {
      const logicalBucket = (url.searchParams.get("bucket") ?? "uploads").trim();
      const rawPath = (url.searchParams.get("path") ?? "").trim();
      const callerPath = legacyHash
        ? legacyPath(legacyHash, rawPath || `${Date.now()}`)
        : rawPath || `${userId}/${Date.now()}`;
      const contentType = safeContentType(req.headers.get("content-type") ?? "application/octet-stream");
      if (!contentType) return json({ error: "Unsupported content type" }, 400);

      if (legacyHash && !LEGACY_BUCKET.test(logicalBucket)) {
        return json({ error: "Invalid bucket" }, 400);
      }
      if (!legacyHash && !ownsPath(userId!, callerPath)) {
        console.warn(`[uploads/upload] Forbidden path: userId=${userId} path=${callerPath}`);
        return json({ error: "Forbidden" }, 403);
      }

      const key = buildKey(canonicalBucket(logicalBucket), callerPath);
      const cdnUrl = publicUrl(cfg, key);

      const declaredLength = Number(req.headers.get("content-length") ?? 0);
      if (declaredLength > MAX_PROXIED_UPLOAD_BYTES) {
        return json({ error: "File is too large" }, 413);
      }

      const bodyBytes = await req.arrayBuffer();
      if (!bodyBytes.byteLength) {
        return json({ error: "Empty file body. Nothing to upload." }, 400);
      }
      if (bodyBytes.byteLength > MAX_PROXIED_UPLOAD_BYTES) {
        return json({ error: "File is too large" }, 413);
      }

      // Charge the bytes actually received: a chunked request has no
      // Content-Length, so the declared value cannot be trusted.
      if (legacyHash) {
        const denied = await legacyQuotaResponse(cfg, legacyHash, bodyBytes.byteLength);
        if (denied) return denied;
      }

      await s3.send(new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: key,
        Body: new Uint8Array(bodyBytes),
        ContentType: contentType,
        ContentLength: bodyBytes.byteLength,
      }));

      console.log(`[uploads/upload] caller=${userId ?? `legacy:${legacyHash}`} key=${key} bytes=${bodyBytes.byteLength}`);
      return json({ publicUrl: cdnUrl, key });
    }

    // ── GET /uploads/usage ──────────────────────────────────────────────────
    // Returns per-bucket and total storage usage for the authenticated user.
    if (action === "usage" && req.method === "GET") {
      const logicalBuckets = [
        "stories", "avatars", "chat-files", "chat-media", "voice-messages",
        "post-images", "banners", "uploads",
      ];

      const perBucket: Record<string, { bytes: number; count: number }> = {};
      let totalBytes = 0;
      let totalCount = 0;

      await Promise.all(logicalBuckets.map(async (lb) => {
        const prefix = `${lb}/${userId}/`;
        let bytes = 0;
        let count = 0;
        let continuationToken: string | undefined;

        do {
          const resp = await s3.send(new ListObjectsV2Command({
            Bucket: cfg.bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken,
          }));
          for (const obj of resp.Contents ?? []) {
            bytes += obj.Size ?? 0;
            count += 1;
          }
          continuationToken = resp.NextContinuationToken;
        } while (continuationToken);

        perBucket[lb] = { bytes, count };
        totalBytes += bytes;
        totalCount += count;
      }));

      const quotaBytes = 5 * 1024 * 1024 * 1024; // 5 GB default quota
      return json({
        user_id: userId,
        used_bytes: totalBytes,
        used_count: totalCount,
        quota_bytes: quotaBytes,
        remaining_bytes: Math.max(0, quotaBytes - totalBytes),
        percent_used: Math.min(100, (totalBytes / quotaBytes) * 100),
        per_bucket: perBucket,
      });
    }

    // ── GET /uploads/list ───────────────────────────────────────────────────
    // Lists the authenticated user's files in a given logical bucket.
    if (action === "list" && req.method === "GET") {
      const logicalBucket = (url.searchParams.get("bucket") ?? "uploads").trim();
      const pageToken = url.searchParams.get("token") ?? undefined;

      const prefix = `${logicalBucket}/${userId}/`;
      const resp = await s3.send(new ListObjectsV2Command({
        Bucket: cfg.bucket,
        Prefix: prefix,
        MaxKeys: 50,
        ContinuationToken: pageToken,
      }));

      const items = (resp.Contents ?? []).map((obj) => ({
        key: obj.Key ?? "",
        size: obj.Size ?? 0,
        last_modified: obj.LastModified?.toISOString() ?? null,
        url: obj.Key ? publicUrl(cfg, obj.Key) : null,
      }));

      return json({
        items,
        next_token: resp.NextContinuationToken ?? null,
      });
    }

    // ── DELETE /uploads/object ──────────────────────────────────────────────
    // Deletes an R2 object. Only allows deleting the caller's own files.
    if (action === "object" && req.method === "DELETE") {
      let body: { key?: string } = {};
      try { body = await req.json(); } catch { /* ignore */ }

      const { key } = body;
      if (!key) return json({ error: "key is required" }, 400);

      // Ownership check: the key must contain the user's ID as a path segment.
      // All app-generated keys follow {logicalBucket}/{userId}/{filename}.
      const keySegments = key.split("/");
      const ownerSegment = keySegments[1]; // index 1 = userId after logicalBucket
      if (ownerSegment !== userId) {
        console.warn(`[uploads/object] Forbidden delete: userId=${userId} key=${key}`);
        return json({ error: "Forbidden" }, 403);
      }

      await s3.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
      console.log(`[uploads/object] userId=${userId} deleted key=${key}`);
      return json({ ok: true });
    }

    return json({ error: `Unknown action: ${action}` }, 404);

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[uploads/${action}] Unhandled error:`, message);
    return json({ error: "Internal server error" }, 500);
  }
});
