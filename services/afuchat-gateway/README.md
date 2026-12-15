# afuchat-gateway — AfuChat's own API backend

Production backend for AfuChat builds, deployed as a Cloudflare Worker at
**`https://api.afuchat.com/v1/afuchat/*`**.

Supabase is still the database and auth provider. The worker sits in front of
it: `auth/v1`, `rest/v1`, `storage/v1` and `functions/v1` are the only upstream
paths it can reach, and `functions/v1` is limited to a named allowlist — so it
is not an open proxy.

See [API.md](./API.md) for the request reference: endpoint groups, auth
requirements and the error codes a client sees.

| | |
| --- | --- |
| Worker name | `afuchat-gateway` |
| Routes | `api.afuchat.com/v1/afuchat`, `api.afuchat.com/v1/afuchat/*` |
| Zone | `afuchat.com` |
| Supabase project | `rhnsjqqtdzlkvqazfcbg` |
| Health | `GET https://api.afuchat.com/v1/afuchat/health` |

## Security

- **Client key check.** `apikey` must be an anon JWT whose `ref` claim is this
  project, or an `sb_publishable_…` key. `service_role` and every other role
  are refused, so a client cannot escalate through the worker.
- **Session check.** A live user JWT, verified against GoTrue
  (`/auth/v1/user`) before forwarding, is required for every mutation. Results
  are cached per token for 60 s. Signed-out reads (`GET`/`HEAD` on `rest/v1`
  and `storage/v1`) are allowed with the anon key so public pages keep working
  for guests — RLS decides what anon may see, exactly as it did for builds that
  called Supabase directly. Public paths need no session at all: token, signup,
  otp, recover, resend, verify, authorize, sso, callback, settings and public
  storage objects.
- **Function allowlist.** `functions/v1/<name>` is only forwarded for names in
  `ALLOWED_FUNCTIONS`. Anything else returns `404 function_not_found`, so a
  client holding the public anon key cannot reach internal jobs or functions
  that were never meant for clients.
- **Signed-out functions.** Only `auth-resolve-identifier` (username/phone →
  email at sign-in) and `status` (public status page) are callable without a
  session. Every other function needs a live user token.
- **Origin allowlist** (`ALLOWED_ORIGINS`, comma separated, `*` wildcards).
  Native clients send no `Origin` and are unaffected.
- **Limits.** 8 MiB request bodies (50 MiB on storage), 25 s upstream timeout
  (60 s storage), rate limiting binding `RATE_LIMITER` at 600 req/min per
  user/IP per resource group.
- **Headers.** Responses are `no-store` except public storage objects, and
  carry `nosniff`, `Referrer-Policy: no-referrer`, HSTS.

## How the app uses it

`artifacts/mobile/lib/env.ts` exports `API_BASE_URL` and derives
`SUPABASE_EDGE_URL` from it. `artifacts/mobile/lib/supabase.ts` rewrites every
SDK call from `<project>.supabase.co` onto the gateway inside the client's
`fetch`, so auth, REST and storage all go through the backend.

**Legacy path.** Builds shipped before this change keep calling Supabase
directly; nothing on the Supabase side changed, so they keep working with the
same RLS. Setting `EXPO_PUBLIC_SUPABASE_DIRECT=1` returns a build to that
direct path, and `EXPO_PUBLIC_API_BASE_URL` overrides the base URL.

Not proxied, by design: Realtime (a direct WebSocket transport) and public
storage URLs returned by `getPublicUrl()` (served from Supabase's CDN).

## Deploying

```bash
wrangler deploy --config services/afuchat-gateway/wrangler.toml
```

## Function ownership and secrets

The gateway **routes and guards** function calls today; the function bodies
still execute on the Supabase deployment. The worker itself holds no privileged
credential — only the project URL/ref and the allowlist live in `[vars]`.

Moving a body into this worker (so that function is no longer invoked on
Supabase) means its provider credential becomes a Cloudflare secret. This is
the inventory, and where each one is used:

| Secret | Used by |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | uploads, push, AI, export, football, visual search |
| `ENGAGERA_API_KEY` | afu-ai-reply, support-ai-reply |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | send-push-notification |
| `API_FOOTBALL_KEY` | football-data |
| `WHOP_API_KEY`, `WHOP_COMPANY_ID`, `WHOP_WEBHOOK_SECRET`, `REVENUECAT_WEBHOOK_AUTHORIZATION` | whop-checkout |
| `RESEND_API_KEY` | export-user-data (email copy) |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL` | uploads, cleanup-expired-stories |

Set them with `wrangler secret put <NAME>`. Never commit a value and never put
one in `[vars]` — `[vars]` is plaintext in the deployed config.

Until a body moves here its credential stays a Supabase secret, because the
gateway forwards the call and the function reads its own environment.
