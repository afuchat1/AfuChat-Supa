# afuchat-gateway — AfuChat's own API backend

Production backend for AfuChat builds, deployed as a Cloudflare Worker at
**`https://api.afuchat.com/v1/afuchat/*`**.

Supabase is the database and auth provider behind it. The worker is the only
address a client knows: `auth/v1`, `rest/v1`, `storage/v1` and `functions/v1`
are the only upstream paths it can reach, and `functions/v1` is limited to a
named allowlist — so it is not an open proxy.

See [API.md](./API.md) for the request reference: endpoint groups, auth
requirements and the error codes a client sees.

| | |
| --- | --- |
| Worker name | `afuchat-gateway` |
| Routes | `api.afuchat.com/v1/afuchat`, `api.afuchat.com/v1/afuchat/*` |
| Health | `GET https://api.afuchat.com/v1/afuchat/health` |

## Nothing backend-identifying lives in this repository

No project reference, upstream host, key or token is committed. The worker reads
`SUPABASE_URL` from its environment, and derives the project reference from it.
Every other credential is a worker secret too. `wrangler.toml` holds only
non-secret limits and the origin allowlist.

That means **you can work on this service, run its tests and review changes
without any credentials at all.** Only deploying needs them, and deployment is
done by whoever holds the Cloudflare token.

## Security

- **Client key check.** `apikey` must be an anon JWT for this project, or an
  `sb_publishable_…` key. `service_role` and every other role are refused, so a
  client cannot escalate through the worker.
- **Session check.** A live user JWT, verified against the auth service before
  forwarding, is required for every mutation. Results are cached per token for
  60 s. Signed-out reads (`GET`/`HEAD` on `rest/v1` and `storage/v1`) are allowed
  with the anon key so public pages keep working for guests — RLS decides what
  anon may see. Public paths need no session at all: token, signup, otp,
  recover, resend, verify, authorize, sso, callback, settings and public storage
  objects.
- **Function allowlist.** `functions/v1/<name>` is only forwarded for names in
  `ALLOWED_FUNCTIONS`. Anything else returns `404 function_not_found`, so a
  client holding the public anon key cannot reach internal jobs.
- **Signed-out functions.** Only `auth-resolve-identifier` (username/phone →
  email at sign-in) and `status` (public status page) are callable without a
  session.
- **Origin allowlist** (`ALLOWED_ORIGINS`, comma separated, `*` wildcards).
  Native clients send no `Origin` and are unaffected.
- **Limits.** 8 MiB request bodies (50 MiB on storage), 25 s upstream timeout
  (60 s on storage), rate limiting binding `RATE_LIMITER` at 600 req/min per
  user/IP per resource group.
- **Headers.** Responses are `no-store` except public storage objects, and carry
  `nosniff`, `Referrer-Policy: no-referrer`, HSTS.

## Function ownership

A function is either **served by this worker** (`src/functions/<name>.js`) or
**forwarded to Supabase** (the body still lives in
`artifacts/mobile/supabase/functions/`).

| Function | Runs in | Needs |
| --- | --- | --- |
| `afu-ai-reply` | worker | `ENGAGERA_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| `support-ai-reply` | worker | `ENGAGERA_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| `football-data` | worker | `API_FOOTBALL_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| `export-user-data` | worker | `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` |
| `afucloud-images` | worker | `AFUCLOUD_PROJECT_ID`, `AFUCLOUD_API_KEY` |
| `register-push-token` | worker | — (uses the caller's own session) |
| `ai-lens`, `call-turn-credentials` | worker | — (legacy 410 answers) |
| `uploads`, `visual-image-search` | Supabase | R2 signing / image decoders the Supabase runtime provides |
| `whop-checkout` | Supabase | also receives provider webhooks on its Supabase URL |
| `send-push-notification`, `cleanup-expired-stories` | Supabase | internal jobs, invoked by database triggers and cron |

**A migrated body only takes over once its secrets exist.** Each module exports
`requires`; while a name in that list is missing from the worker environment the
gateway forwards the call to Supabase instead — same response, no behaviour
change, and the worker logs `running on Supabase — worker is missing <NAME>`.
Adding the secret switches that function over on the next deploy.

### Adding a function body to the worker

1. Create `src/functions/<name>.js` exporting `requires` (env names) and
   `handle(request, env, ctx)`.
2. Register it in `src/functions/index.js`.
3. Use `ctx.json(body, status)` for responses (it applies the gateway's CORS and
   hardening headers) and `ctx.session` for the already-verified caller — the
   gateway has validated the key and the session before your handler runs.
4. Reach the database through `src/lib/supabase.js` (`rest`, `rpc`,
   `serviceKey`), not a supabase-js client: the Workers runtime has no Deno and
   no Node built-ins.
5. Add the secret name to the inventory below, run `node test/gateway.test.mjs`,
   and deploy.

## Secrets

Secrets are set on the worker, never in a file:

```bash
printf '%s' "$SUPABASE_URL" | npx wrangler secret put SUPABASE_URL --config services/afuchat-gateway/wrangler.toml
```

| Secret | Used by |
| --- | --- |
| `SUPABASE_URL` | every proxied request (required) |
| `SUPABASE_SERVICE_ROLE_KEY` | AI replies, football data, data export, uploads |
| `ENGAGERA_API_KEY` | `afu-ai-reply`, `support-ai-reply` |
| `API_FOOTBALL_KEY` | `football-data` |
| `AFUCLOUD_PROJECT_ID`, `AFUCLOUD_API_KEY` | `afucloud-images` (avatar/image uploads) |
| `RESEND_API_KEY` | `export-user-data` (email copy) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | `send-push-notification` (Supabase) |
| `WHOP_API_KEY`, `WHOP_COMPANY_ID`, `WHOP_WEBHOOK_SECRET`, `REVENUECAT_WEBHOOK_AUTHORIZATION` | `whop-checkout` (Supabase) |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL` | `uploads`, `cleanup-expired-stories` |

Never put a value in `[vars]` — `[vars]` is plaintext in the deployed config.

### AI provider endpoint and models

`afu-ai-reply` and `support-ai-reply` reach Engagera through this project's own
`chat` edge function (`src/lib/engagera.js`). Everything about that call is
configurable, so a provider change is a secret update, not a code change:

| Variable | Default | Meaning |
| --- | --- | --- |
| `ENGAGERA_BASE_URL` | `<SUPABASE_URL>/functions/v1` | Base URL of the Engagera chat endpoint |
| `ENGAGERA_MODEL` | `engagera-pro` | Latest general model |
| `ENGAGERA_FAST_MODEL` | `engagera-lite` | Fastest tier (`fast: true` requests) |
| `ENGAGERA_LEGACY_MODEL` | `ENGAGERA_FAST_MODEL` | Model for the bounded signed-out allowance |

Requests naming a model the provider serves today are honoured; a missing name
or a retired alias such as `engagera-2.0` / `engagera-2.1` — which older
installed builds still send — resolves to the current tier, so released apps
keep working. The Supabase-hosted copies of both functions read the same
variables (`supabase secrets set ENGAGERA_MODEL=…`).

## Test

```bash
cd services/afuchat-gateway
node test/gateway.test.mjs
```

Runs the real worker with `fetch` stubbed: health, allowlist, origin and key
checks, the two legacy stubs, push-token registration, each migrated function
(both "served by the worker" and "falls back while its secret is missing"), and
ordinary proxying. No credentials, no network.

## Deploy

```bash
cd services/afuchat-gateway
npx wrangler deploy --config wrangler.toml
```

Deploying replaces the script and its `[vars]`; secrets already on the worker are
kept. Verify after every deploy, in this order:

```bash
BASE=https://api.afuchat.com/v1/afuchat
curl -sS -o /dev/null -w 'health %{http_code}\n' "$BASE/health"
curl -sS -o /dev/null -w 'allowlist %{http_code}\n' -X POST "$BASE/functions/v1/cleanup-expired-stories"
curl -sS -o /dev/null -w 'no key %{http_code}\n' "$BASE/rest/v1/posts"
```

`health` must be `200`; `allowlist` and `no key` must be `404` and `401`. A
`502`/`504` on health means `SUPABASE_URL` is not set on the worker.

## How the app uses it

`artifacts/mobile/lib/env.ts` exports `API_BASE_URL` and derives
`SUPABASE_EDGE_URL` from it. `artifacts/mobile/lib/supabase.ts` rewrites every
SDK call onto the gateway inside the client's `fetch`, so auth, REST and storage
all go through the backend.

**Legacy path.** Builds shipped before this change keep calling the database
host directly; nothing on that side changed, so they keep working with the same
RLS. Setting `EXPO_PUBLIC_SUPABASE_DIRECT=1` returns a build to that direct path,
and `EXPO_PUBLIC_API_BASE_URL` overrides the base URL.

Not proxied, by design: Realtime (a direct WebSocket transport) and public
storage URLs returned by `getPublicUrl()`.
