# afuchat-gateway — AfuChat's own API backend

Production backend for AfuChat builds, deployed as a Cloudflare Worker at
**`https://api.afuchat.com/v1/afuchat/*`**.

Supabase is still the database and auth provider. The worker sits in front of
it: `auth/v1`, `rest/v1`, `storage/v1` and `functions/v1` are the only upstream
paths it can reach, so it is not an open proxy.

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

Secrets are not required: the worker holds no privileged credentials. Only the
project URL/ref and the allowlist live in `[vars]`.
