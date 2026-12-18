/**
 * Step-by-step request harness for the AfuChat gateway worker.
 *
 * Runs the real worker module in Node with `fetch` stubbed, so every route can
 * be exercised one request at a time without touching Supabase or any provider.
 * Needs no credentials and touches no network: run `node test/gateway.test.mjs`
 * from services/afuchat-gateway. Exits non-zero on the first failed check group.
 */

const WORKER = new URL("../src/index.js", import.meta.url).href;
const worker = (await import(WORKER)).default;

// ── credentials used by the tests (synthetic, not real keys) ────────────────
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (claims) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}.sig`;
const ANON = jwt({ role: "anon", ref: "mockref", iss: "supabase" });
const USER_ID = "11111111-1111-1111-1111-111111111111";
const USER = jwt({ role: "authenticated", sub: USER_ID, ref: "mockref" });
const OTHER_USER = "22222222-2222-2222-2222-222222222222";

const calls = [];
let tableRows = {};
let chatReply = "Hi from mock";
/** What public.get_ai_quota / consume_ai_quota answer for the next AI call. */
let quotaAllowed = true;
/** When true the provider call fails, so the worker must fall back. */
let providerFails = false;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : (input instanceof URL ? input.href : input.url);
  const method = (init.method || "GET").toUpperCase();
  const headers = new Headers(init.headers || {});
  let body = undefined;
  if (init.body !== undefined && init.body !== null) {
    body = typeof init.body === "string" ? init.body : "[stream]";
  }
  const parsed = new URL(url);
  calls.push({ url, path: parsed.pathname, method, headers: Object.fromEntries(headers), body });

  if (parsed.hostname === "mockref.supabase.co") {
    if (parsed.pathname === "/auth/v1/user") {
      const token = (headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token === USER) return json({ id: USER_ID, email: "user@example.com" });
      return json({ error: "invalid token" }, 401);
    }
    if (parsed.pathname.startsWith("/functions/v1/chat")) {
      if (providerFails) return json({ error: "provider unavailable" }, 502);
      return json({ message: { content: chatReply } });
    }
    if (parsed.pathname.startsWith("/functions/v1/afu-ai-reply")) {
      if (providerFails) {
        return json({ reply: "fallback reply", ai_quota: { allowed: true, used: 1, limit: 10, remaining: 9 } });
      }
      return json({ proxied: true, path: parsed.pathname });
    }
    if (parsed.pathname.startsWith("/functions/v1/")) {
      return json({ proxied: true, path: parsed.pathname });
    }
    if (parsed.pathname.startsWith("/rest/v1/rpc/")) {
      if (parsed.pathname.endsWith("/consume_ai_quota") || parsed.pathname.endsWith("/get_ai_quota")) {
        return json(
          quotaAllowed
            ? { allowed: true, used: 1, limit: 10, remaining: 9, tier: "free" }
            : { allowed: false, reason: "limit_reached", used: 10, limit: 10, remaining: 0, tier: "free" },
        );
      }
      return json({ allowed: true });
    }
    if (parsed.pathname.startsWith("/rest/v1/")) {
      const table = parsed.pathname.slice("/rest/v1/".length);
      const rows = tableRows[table] ?? [];
      if (method === "POST" || method === "PATCH") return new Response(null, { status: 201 });
      return json(rows);
    }
    return json({ error: "unmocked" }, 500);
  }
  if (parsed.hostname === "v3.football.api-sports.io") {
    return json({ response: [{ fixture: { id: 1 } }] });
  }
  if (parsed.hostname === "api.resend.com") {
    return json({ id: "email_1" });
  }
  if (parsed.pathname.startsWith("/afucloud/v1/projects/")) {
    if (parsed.pathname.endsWith("/images/upload-url")) {
      return json({
        uploadUrl: "https://upload.afuchat.com/tmp/abc",
        imageId: "img_1",
        key: "images/img_1.jpg",
      });
    }
    if (parsed.pathname.endsWith("/images/confirm-upload")) {
      return json({ id: "img_1", url: "https://cdn.afuchat.com/cloud/images/img_1.jpg" });
    }
    if (parsed.pathname.includes("/images/") && method === "DELETE") {
      return json({ message: "Image moved to trash" });
    }
    return json({ error: "unmocked afucloud path" }, 404);
  }
  return json({ error: `unmocked host ${parsed.hostname}` }, 500);
};

const BASE_ENV = {
  SUPABASE_URL: "https://mockref.supabase.co",
  MAX_BODY_BYTES: "8388608",
  MAX_UPLOAD_BYTES: "52428800",
  ALLOWED_ORIGINS: "https://afuchat.com,https://*.base44-preview.app",
};

function reset() {
  calls.length = 0;
  tableRows = {};
}

async function call(path, { method = "GET", key = ANON, token = USER, body, headers = {} } = {}) {
  const all = new Headers({ apikey: key || "", ...headers });
  if (token) all.set("authorization", `Bearer ${token}`);
  if (body !== undefined) all.set("content-type", "application/json");
  const request = new Request(`https://api.afuchat.com/v1/afuchat${path}`, {
    method,
    headers: all,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await worker.fetch(request, { ...BASE_ENV, ...extraEnv });
  const text = await response.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = text;
  }
  return { status: response.status, body: payload, headers: response.headers };
}

let extraEnv = {};
const results = [];
function check(name, condition, detail) {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${condition ? "" : `  → ${JSON.stringify(detail)}`}`);
}

// ── 1. health ───────────────────────────────────────────────────────────────
reset();
extraEnv = {};
let r = await call("/health");
check("1 health 200 ok", r.status === 200 && r.body.ok === true, r);

// ── 2. unknown path ─────────────────────────────────────────────────────────
reset();
r = await call("/nope/v1/x");
check("2 unknown path 404", r.status === 404 && r.body.error.code === "not_found", r);

// ── 3. missing apikey ───────────────────────────────────────────────────────
reset();
r = await call("/rest/v1/posts", { key: "" });
check("3 missing apikey 401", r.status === 401 && r.body.error.code === "invalid_api_key", r);

// ── 4. disallowed origin ────────────────────────────────────────────────────
reset();
r = await call("/rest/v1/posts", { headers: { origin: "https://evil.example" } });
check("4 bad origin 403", r.status === 403 && r.body.error.code === "origin_not_allowed", r);

// ── 5. function allowlist ───────────────────────────────────────────────────
reset();
r = await call("/functions/v1/cleanup-expired-stories", { method: "POST", body: {} });
check("5 non-allowlisted function 404", r.status === 404 && r.body.error.code === "function_not_found", r);

// ── 5b. voice transcription reaches the upstream function ──────────────────
reset();
r = await call("/functions/v1/transcribe-audio", { method: "POST", body: { audioUrl: "https://x/a.m4a" } });
check(
  "5b transcribe-audio is proxied, not refused",
  r.status !== 404 && calls.some((c) => c.path.startsWith("/functions/v1/transcribe-audio")),
  { r, calls: calls.map((c) => c.path) },
);

// ── 6. legacy stub served in-worker ─────────────────────────────────────────
reset();
r = await call("/functions/v1/ai-lens", { method: "POST", body: {} });
check(
  "6 ai-lens 410 in worker (no upstream)",
  r.status === 410 &&
    String(r.body.error).includes("legacy AI image endpoint") &&
    !calls.some((c) => c.path.startsWith("/functions/v1/ai-lens")),
  { r, calls: calls.map((c) => c.path) },
);

// ── 7. legacy stub served in-worker ─────────────────────────────────────────
reset();
r = await call("/functions/v1/call-turn-credentials", { method: "POST", body: {} });
check(
  "7 call-turn-credentials 410 in worker",
  r.status === 410 && String(r.body.error).includes("Paid call relays are disabled") && calls.length === 0,
  { r, calls: calls.length },
);

// ── 8. register-push-token needs a session ──────────────────────────────────
reset();
r = await call("/functions/v1/register-push-token", { method: "POST", token: "", body: { token: "x" } });
check("8 register-push-token signed out 401", r.status === 401 && r.body.error.code === "missing_token", r);

// ── 9. register-push-token happy path ───────────────────────────────────────
reset();
const pushToken = "f".repeat(120);
r = await call("/functions/v1/register-push-token", {
  method: "POST",
  body: { token: pushToken, platform: "android", provider: "fcm" },
});
const upsert = calls.find((c) => c.path === "/rest/v1/push_devices");
check(
  "9 register-push-token upserts as the caller",
  r.status === 200 &&
    r.body.ok === true &&
    Boolean(upsert) &&
    upsert.method === "POST" &&
    upsert.headers.authorization === `Bearer ${USER}` &&
    upsert.headers.prefer.includes("merge-duplicates") &&
    JSON.parse(upsert.body).user_id === USER_ID,
  { r, upsert },
);

// ── 10. register-push-token validation ──────────────────────────────────────
reset();
r = await call("/functions/v1/register-push-token", {
  method: "POST",
  body: { token: "short", platform: "android", provider: "fcm" },
});
check("10 register-push-token rejects a bad token", r.status === 400 && calls.length === 0, { r, calls: calls.length });

// ── 11. migrated function falls back while its secret is missing ────────────
reset();
r = await call("/functions/v1/afu-ai-reply", { method: "POST", body: { messages: [{ role: "user", content: "hi" }] } });
check(
  "11 afu-ai-reply proxies to Supabase without ENGAGERA_API_KEY",
  r.status === 200 && r.body.proxied === true && calls.some((c) => c.path === "/functions/v1/afu-ai-reply"),
  { r, paths: calls.map((c) => c.path) },
);

// ── 12. migrated function runs in the worker once its secret exists ─────────
reset();
extraEnv = { ENGAGERA_API_KEY: "test-engagera", SUPABASE_SERVICE_ROLE_KEY: "test-service" };
r = await call("/functions/v1/afu-ai-reply", { method: "POST", body: { messages: [{ role: "user", content: "hi" }] } });
check(
  "12 afu-ai-reply served by the worker",
  r.status === 200 && r.body.reply === "Hi from mock" && !calls.some((c) => c.path === "/functions/v1/afu-ai-reply"),
  { r, paths: calls.map((c) => c.path) },
);
check(
  "12a afu-ai-reply spends one shared AI action per call",
  calls.some((c) => c.path === "/rest/v1/rpc/consume_ai_quota") && r.body.ai_quota?.used === 1,
  { quota: r.body.ai_quota, paths: calls.map((c) => c.path) },
);

// ── 12a-ii. the provider call names the current model, not a retired alias ──
const chatBody = JSON.parse(calls.find((c) => c.path === "/functions/v1/chat")?.body ?? "{}");
check(
  "12a-ii afu-ai-reply asks for the current model",
  chatBody.model === "engagera-pro" && chatBody.stream === false,
  { model: chatBody.model },
);

// ── 12a-iii. `fast` asks for the fastest tier ───────────────────────────────
reset();
r = await call("/functions/v1/afu-ai-reply", {
  method: "POST",
  body: { messages: [{ role: "user", content: "hi" }], fast: true },
});
const fastBody = JSON.parse(calls.find((c) => c.path === "/functions/v1/chat")?.body ?? "{}");
check(
  "12a-iii fast requests use the fast model",
  r.status === 200 && fastBody.model === "engagera-lite" && fastBody.max_tokens === 300,
  { model: fastBody.model, max_tokens: fastBody.max_tokens },
);

// ── 12a-iv. a retired alias from an older build is still served ─────────────
reset();
r = await call("/functions/v1/afu-ai-reply", {
  method: "POST",
  body: { messages: [{ role: "user", content: "hi" }], model: "engagera-2.1" },
});
const retiredBody = JSON.parse(calls.find((c) => c.path === "/functions/v1/chat")?.body ?? "{}");
check(
  "12a-iv a retired model alias resolves to the current model",
  r.status === 200 && retiredBody.model === "engagera-pro" && r.body.reply === "Hi from mock",
  { model: retiredBody.model, reply: r.body.reply },
);

// ── 12a-v. a caller with no session is served the bounded legacy tier ───────
reset();
r = await call("/functions/v1/afu-ai-reply", {
  method: "POST",
  token: ANON,
  body: { messages: [{ role: "user", content: "hi" }] },
});
check(
  "12a-v afu-ai-reply answers a signed-out caller from the legacy allowance",
  r.status === 200 &&
    r.body.reply === "Hi from mock" &&
    calls.some((c) => c.path === "/rest/v1/rpc/consume_legacy_ai_quota") &&
    !calls.some((c) => c.path === "/rest/v1/rpc/consume_ai_quota"),
  { r, paths: calls.map((c) => c.path) },
);

// ── 12a-vi. an expired session degrades to that same allowance ─────────────
reset();
const STALE = jwt({ role: "authenticated", sub: OTHER_USER, ref: "mockref" });
r = await call("/functions/v1/afu-ai-reply", {
  method: "POST",
  token: STALE,
  body: { messages: [{ role: "user", content: "hi" }] },
});
check(
  "12a-vi afu-ai-reply answers a caller whose session is no longer live",
  r.status === 200 &&
    r.body.reply === "Hi from mock" &&
    calls.some((c) => c.path === "/auth/v1/user") &&
    calls.some((c) => c.path === "/rest/v1/rpc/consume_legacy_ai_quota"),
  { r, paths: calls.map((c) => c.path) },
);

// ── 12b. a spent AI allowance stops the call before the provider ────────────
reset();
quotaAllowed = false;
r = await call("/functions/v1/afu-ai-reply", {
  method: "POST",
  body: { messages: [{ role: "user", content: "hi" }], feature: "search" },
});
check(
  "12b afu-ai-reply refuses once the user's AI allowance is spent",
  r.status === 200 &&
    r.body.code === "ai_quota_exhausted" &&
    !calls.some((c) => c.path === "/functions/v1/chat"),
  { r, paths: calls.map((c) => c.path) },
);
quotaAllowed = true;

// ── 12c. worker falls back to the Supabase implementation when its provider
//         call fails, instead of failing the user's request ────────────────
reset();
providerFails = true;
r = await call("/functions/v1/afu-ai-reply", {
  method: "POST",
  body: { messages: [{ role: "user", content: "hi" }] },
});
check(
  "12c afu-ai-reply falls back to Supabase when its provider call fails",
  r.status === 200 &&
    r.body.reply === "fallback reply" &&
    calls.some((c) => c.path === "/functions/v1/afu-ai-reply"),
  { r, paths: calls.map((c) => c.path) },
);
providerFails = false;

// ── 13. support-ai-reply runs in the worker ─────────────────────────────────
reset();
tableRows = { support_tickets: [] };
r = await call("/functions/v1/support-ai-reply", {
  method: "POST",
  body: { ticket_id: "33333333-3333-4333-8333-333333333333" },
});
check(
  "13 support-ai-reply served by the worker (ticket missing → 404)",
  r.status === 404 && r.body.error === "Ticket not found" && calls.some((c) => c.path === "/rest/v1/support_tickets"),
  { r, paths: calls.map((c) => c.path) },
);

// ── 14. football-data without its provider key ──────────────────────────────
reset();
extraEnv = { SUPABASE_SERVICE_ROLE_KEY: "test-service" };
r = await call("/functions/v1/football-data", { method: "POST", body: { action: "live", params: {} } });
check(
  "14 football-data proxies while API_FOOTBALL_KEY is missing",
  r.status === 200 && r.body.proxied === true,
  r,
);

// ── 15. football-data served by the worker ─────────────────────────────────
reset();
extraEnv = { SUPABASE_SERVICE_ROLE_KEY: "test-service", API_FOOTBALL_KEY: "test-football" };
tableRows = { football_api_cache: [] };
r = await call("/functions/v1/football-data", { method: "POST", body: { action: "live", params: {} } });
check(
  "15 football-data served by the worker",
  r.status === 200 &&
    calls.some((c) => c.url.startsWith("https://v3.football.api-sports.io/")) &&
    !calls.some((c) => c.path === "/functions/v1/football-data"),
  { r, paths: calls.map((c) => c.url) },
);

// ── 16. export-user-data served by the worker ──────────────────────────────
reset();
extraEnv = { SUPABASE_SERVICE_ROLE_KEY: "test-service", RESEND_API_KEY: "test-resend" };
tableRows = { profiles: [{ id: USER_ID, username: "tester" }] };
r = await call("/functions/v1/export-user-data", { method: "POST", body: { types: ["profile"], emailCopy: false } });
check(
  "16 export-user-data served by the worker",
  (r.status === 200 || r.status === 201) &&
    calls.some((c) => c.path === "/rest/v1/profiles") &&
    !calls.some((c) => c.path === "/functions/v1/export-user-data"),
  { r, paths: calls.map((c) => c.path) },
);

// ── 17. ordinary proxying still works ──────────────────────────────────────
reset();
extraEnv = {};
r = await call("/rest/v1/posts?select=id");
check(
  "17 rest read proxied to Supabase",
  r.status === 200 && calls.some((c) => c.url.includes("mockref.supabase.co/rest/v1/posts?select=id")),
  { r, paths: calls.map((c) => c.url) },
);

// ── 18. signed-out write is refused ────────────────────────────────────────
reset();
r = await call("/rest/v1/posts", { method: "POST", token: "", body: { title: "x" } });
check("18 signed-out write 401", r.status === 401 && r.body.error.code === "missing_token", r);

// ── 19. public status function is reachable signed out ────────────────────
// The service-status page is public, so it must not require a session. The
// upstream function is deployed with verify_jwt on, so the gateway has to send
// the project anon key as the bearer for that call to be accepted.
reset();
r = await call("/functions/v1/status", { token: "" });
check(
  "19 status served signed out",
  r.status === 200 &&
    r.body.proxied === true &&
    calls.some(
      (c) => c.path === "/functions/v1/status" && c.headers.authorization === `Bearer ${ANON}`,
    ),
  { r, calls: calls.map((c) => ({ path: c.path, authorization: c.headers.authorization })) },
);

// ── 20. public identifier resolver is reachable signed out ────────────────
// Sign-in resolves a username or phone to an email before a session exists.
reset();
r = await call("/functions/v1/auth-resolve-identifier", { method: "POST", token: "", body: {} });
check(
  "20 auth-resolve-identifier served signed out",
  r.status === 200 && calls.some((c) => c.path === "/functions/v1/auth-resolve-identifier"),
  { r, paths: calls.map((c) => c.path) },
);

// ── 21. afucloud-images needs a session ───────────────────────────────────
reset();
r = await call("/functions/v1/afucloud-images/upload-url", { method: "POST", token: "", body: {} });
check("21 afucloud-images signed out 401", r.status === 401 && r.body.error.code === "missing_token", r);

// ── 22. afucloud-images proxies while its secrets are missing ─────────────
reset();
extraEnv = {};
r = await call("/functions/v1/afucloud-images/upload-url", {
  method: "POST",
  body: { filename: "a.jpg", contentType: "image/jpeg" },
});
check(
  "22 afucloud-images proxies while its secrets are missing",
  r.status === 200 &&
    r.body.proxied === true &&
    calls.some((c) => c.path === "/functions/v1/afucloud-images/upload-url"),
  { r, paths: calls.map((c) => c.path) },
);

// ── 23. afucloud-images signs an upload in the worker ─────────────────────
reset();
extraEnv = { AFUCLOUD_PROJECT_ID: "proj_test", AFUCLOUD_API_KEY: "afu_prod_test" };
r = await call("/functions/v1/afucloud-images/upload-url", {
  method: "POST",
  body: { filename: "a.jpg", contentType: "image/jpeg" },
});
const provider = calls.find((c) =>
  c.path === "/afucloud/v1/projects/proj_test/images/upload-url",
);
check(
  "23 afucloud-images signs an upload with the project key",
  r.status === 200 &&
    r.body.uploadUrl === "https://upload.afuchat.com/tmp/abc" &&
    Boolean(provider) &&
    provider.headers.authorization === "Bearer afu_prod_test" &&
    !calls.some((c) => c.path.startsWith("/functions/v1/afucloud-images")),
  { r, provider },
);

// ── 24. afucloud-images confirms and returns the CDN url ──────────────────
reset();
r = await call("/functions/v1/afucloud-images/confirm-upload", {
  method: "POST",
  body: { imageId: "img_1", key: "images/img_1.jpg", size: 2048 },
});
check(
  "24 afucloud-images confirms the upload",
  r.status === 200 && r.body.url === "https://cdn.afuchat.com/cloud/images/img_1.jpg",
  r,
);

// ── 25. afucloud-images refuses non-image content ─────────────────────────
reset();
r = await call("/functions/v1/afucloud-images/upload-url", {
  method: "POST",
  body: { filename: "a.mp4", contentType: "video/mp4" },
});
check("25 afucloud-images rejects a non-image", r.status === 400 && calls.length === 0, r);

// ── 26. afucloud-images deletes the replaced image ────────────────────────
reset();
r = await call("/functions/v1/afucloud-images/delete-image", {
  method: "POST",
  body: { url: "https://cdn.afuchat.com/cloud/images/proj_test/a1b2/img_1.jpg" },
});
check(
  "26 afucloud-images deletes the replaced image",
  r.status === 200 &&
    r.body.deleted === true &&
    r.body.permanent === true &&
    calls.some(
      (c) =>
        c.method === "DELETE" &&
        c.path === "/afucloud/v1/projects/proj_test/images/img_1",
    ) &&
    calls.some(
      (c) =>
        c.method === "DELETE" &&
        c.path === "/afucloud/v1/projects/proj_test/images/img_1/permanent",
    ),
  { r, calls: calls.map((c) => `${c.method} ${c.path}`) },
);

// ── 27. afucloud-images refuses a foreign image url ───────────────────────
reset();
r = await call("/functions/v1/afucloud-images/delete-image", {
  method: "POST",
  body: { url: "https://storage.example.com/bucket/avatar.jpg" },
});
check(
  "27 afucloud-images refuses an image outside its CDN",
  r.status === 400 && calls.length === 0,
  r,
);

const failed = results.filter((x) => !x.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.log("FAILED:", failed.map((f) => f.name).join(", "));
  process.exit(1);
}
