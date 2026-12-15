# AfuChat API — request reference

Everything an AfuChat client sends goes through this gateway. No build talks to
the database host directly: `lib/supabase.ts` rewrites each SDK request onto the
gateway, and the raw-`fetch` call sites read their base URL from
`SUPABASE_EDGE_URL`, which is derived from the same place.

| | |
| --- | --- |
| Base URL | `https://api.afuchat.com/v1/afuchat` |
| Health | `GET /` or `GET /health` |
| Transport | HTTPS only, JSON in / JSON out |

This page lists **what a client may call and what it gets back**. It deliberately
omits credentials, signing keys, upstream hostnames and internal paths.

## Authentication

Two headers carry identity:

| Header | Value | Required |
| --- | --- | --- |
| `apikey` | The project's public client key (`anon` / `sb_publishable_…`) | Always |
| `authorization` | `Bearer <user session token>` | For anything that is not a public read |

Rules the gateway enforces, in order:

1. **Public client key only.** `apikey` must be an `anon`-role or publishable
   key for this project. `service_role` and every other privileged role are
   refused — a client cannot escalate by presenting a stronger key.
2. **Live session for mutations.** Any non-public path requires a user token
   that the auth service confirms is still valid. An expired session is
   refused, not passed through.
3. **Signed-out reads stay open** for data and file paths; row-level security
   decides what an anonymous visitor may see, exactly as it did for builds that
   called the database directly.
4. **Origin allowlist.** Browser requests must come from an allowed origin.
   Native clients send no `Origin` and are unaffected.

## Endpoint groups

### Health

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/` · `/health` | none | Liveness and API version |

### Authentication (`auth/v1/…`)

Sign-in, sign-up, token refresh, one-time codes, password recovery, identity
verification, SSO and provider callbacks. These are the paths a signed-out
client needs, and they are the only ones reachable without a session.

### Data (`rest/v1/…`)

Table and view access. Reads are allowed signed out; every write needs a live
session. What a caller can actually read or change is governed by the database's
row-level security policies, not by the gateway.

### Files (`storage/v1/…`)

Upload, download and public-object reads. Signed-out access is limited to objects
explicitly published as public. Request bodies may be larger here than on the
data paths.

### Services (`functions/v1/<name>`)

Server-side operations that must not run in the client. Only the names on the
gateway's allowlist are reachable; any other name is refused, so the gateway is
never a door to every function deployed on the project. Internal jobs are
invoked inside the platform and are not callable from a client.

| Area | Names | Session |
| --- | --- | --- |
| Account | `auth-resolve-identifier`, `export-user-data` | resolve: none · export: required |
| Media | `uploads`, `videos` | required |
| Messaging | `register-push-token`, `send-push-notification` | required |
| AI | `afu-ai-reply`, `generate-ai-image`, `support-ai-reply`, `visual-image-search` | required |
| Payments | `whop-checkout`, `pesapal-initiate` | required |
| Content | `football-data`, `chat`, `status` | status: none · others: required |
| Legacy | `ai-lens`, `call-turn-credentials` | Always `410 Gone`; kept only so older builds get a clear answer |

## Errors

Every refusal is JSON with a stable machine code and a message written for the
person reading it, plus a request id for support:

```json
{
  "error": {
    "code": "invalid_token",
    "message": "Your session has expired. Sign in again."
  },
  "request_id": "3f6c1f0e-8f2b-4f2a-9c1d-6b0f2a7d9e41"
}
```

| Code | Status | Meaning | What the user should do |
| --- | --- | --- | --- |
| `invalid_api_key` | 401 | No usable public client key was sent | Update the app |
| `missing_token` | 401 | This action needs a signed-in session | Sign in |
| `invalid_token` | 401 | The session is expired or was revoked | Sign in again |
| `privileged_key_refused` | 403 | A privileged credential was presented | Never happens in a real build |
| `origin_not_allowed` | 403 | The calling origin is not allowed | Use the official app |
| `function_not_found` | 404 | That service name is not exposed | Update the app |
| `not_found` | 404 | Unknown API path | Update the app |
| `method_not_allowed` | 405 | Unsupported HTTP method | — |
| `payload_too_large` | 413 | Body exceeded the limit for that path | Send a smaller file |
| `rate_limited` | 429 | Too many requests (`retry-after` given) | Wait, then retry |
| `upstream_unreachable` | 502 | The database could not be reached | Retry shortly |
| `upstream_timeout` | 504 | The database did not answer in time | Retry shortly |

Client helpers read these through `lib/apiErrors.ts`, so a screen shows the
`message` above rather than a raw payload.

## Limits

| Limit | Value |
| --- | --- |
| Request body | 8 MiB (50 MiB on file paths) |
| Upstream timeout | 25 s (60 s on file paths) |
| Rate limit | 600 requests / minute per user (or IP) per resource group |

## Response headers

- `cache-control: no-store` on everything except explicitly public file objects.
- `x-request-id` on refusals, matching `request_id` in the body.
- `x-content-type-options: nosniff`, `referrer-policy: no-referrer`,
  `strict-transport-security`.

## Not routed here

Realtime (a direct WebSocket transport) and public file URLs served from the
storage CDN. Both are read-only or transport-level and carry no privileged
access.
