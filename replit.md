# AfuChat mobile app with an Expo web surface

AfuChat is an Expo application built with Expo SDK 58, Expo Router, Hermes, and the React Native New Architecture. Its web build is the same Expo Router app and UI as mobile, exported as static route HTML so public pages are discoverable without requiring JavaScript to parse the site. The app connects directly to a live Supabase project for auth, database, realtime, storage, and Edge Functions.

## Quick start on Replit

### 1. Install dependencies

Run once from the workspace root:

```bash
pnpm install
```

This installs all packages and runs the `postinstall` script that patches native modules for the build environment.

### 2. Start the Expo web preview

Click **Run** or start the **Start application** workflow. The Expo web app launches on port 5000:

```
cd artifacts/mobile
pnpm run build:web
node scripts/serve-static-web.mjs
```

### 3. Open on device

Start the **Expo Go** workflow and scan its QR code with an Expo Go client that supports SDK 58. The SDK 58 store clients may take a few weeks to become available. This workflow uses an Expo tunnel so the device can reach Metro without relying on the Replit proxy. The Expo static web export is the Replit preview surface. The EAS workflows remain available separately for Android cloud builds.

## Environment variables and secrets

`artifacts/mobile/lib/env.ts` holds **no literal keys, tokens or backend hosts**. Every value is read from the build environment (`EXPO_PUBLIC_*`), and a missing value is a configuration error rather than a silent fallback — so nothing in this repository identifies the backend it talks to.

| Variable | Purpose | Required? |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | API base the client SDK is pointed at | Required for every build |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Public client key the SDK sends | Required for every build |
| `EXPO_PUBLIC_API_BASE_URL` | Override the AfuChat API base | Optional |
| `EXPO_PUBLIC_ENGAGERA_API_KEY` | Engagera AI key (server-side only in practice) | Optional |
| `EXPO_PUBLIC_GIPHY_API_KEY` | GIF search | Optional |
| `EXPO_PUBLIC_REVENUECAT_*` | Store billing keys | Optional |
| `EXPO_TOKEN` | EAS cloud builds | Only for EAS builds |

Values come from the build environment or the secret store — never from editing a source file. Locally, export them in your shell or a git-ignored `.env.local`; in CI and EAS, set them as build secrets. `eas.json` intentionally contains no key values: the `preview` and `production` profiles read `EXPO_PUBLIC_*` from their EAS environment, so add or rotate a key in the EAS dashboard rather than in the repository. `SUPABASE_SERVICE_ROLE_KEY`, provider keys and every other server-side credential belong to the gateway worker (`services/afuchat-gateway/README.md`) and must never reach the client app.

To set Replit secrets (for EAS builds): use the **Secrets** panel (environment-secrets skill).

## Project layout

```
artifacts/mobile/
  app/          Expo Router screens (chat, call, discover, profile, …)
  components/   Shared React Native UI components
  context/      Auth, theme, call, language and app-state providers
  hooks/        Reusable React hooks
  lib/          Supabase client, native services, storage, call engine
  modules/      Native mini-app modules
  web/          Legacy public web surface retained during the Expo web migration
  supabase/     Existing Supabase migrations and Edge Function source
  scripts/      build and maintenance scripts
```

The `supabase/` directory is part of the existing backend. Do not modify its migrations or Edge Functions during app-only work.

### Database-side API URL

Database triggers and cron jobs (`send-push-notification`, `cleanup-expired-stories`) call the API
through `net.http_post`. Their base URL is **not** stored in the repository — each database sets it
once:

```sql
alter database postgres set afuchat.api_base_url = '<the API base for this environment>';
```

Without it those jobs log a warning and skip the call; nothing else is affected.

## Key features implemented

- **Messaging** — real-time chat with SQLite offline cache, reactions, replies, voice notes, media
- **Voice calls** — P2P WebRTC (Opus ~20 kbps) over Supabase Realtime signaling; glass call screen (`app/call/[id].tsx`), glass incoming call modal (`components/IncomingCallModal.tsx`), call button in 1-on-1 chat headers
- **Discover / Shorts** — algorithmic video feed with offline cache
- **Stories, AI chat, gifts, marketplace, AfuPay** — full feature set

## Verification

```bash
cd artifacts/mobile

# Expo static web export with crawlable no-JavaScript fallbacks
pnpm run build:web

# Native typecheck
pnpm run typecheck
```

## Important conventions

- For anonymous Expo Go testing, use `expo start --go --tunnel ngrok` with `EXPO_OFFLINE`, `EXPO_TOKEN`, `EXPO_ACCESS_TOKEN`, and `REPLIT_EXPO_SESSION_SECRET` unset. Pipe CLI output through a non-interactive stream so Expo proceeds anonymously. Keep `CI` unset because it breaks native bundle serving. In this workspace, `EXPO_OFFLINE=1` makes Expo fall back to a LAN URL instead of connecting the tunnel. Do not add the separate `--offline` CLI flag because Expo rejects it together with `--tunnel`.
- Keep `NODE_OPTIONS=--max-old-space-size=4096` on the Expo Go workflow because this route graph exceeds Node's default heap during Metro startup.
- Do not use `CI=1` — it breaks native bundle serving.
- EAS cloud builds require `EAS_NO_VCS=1` (Replit blocks `git stash`).
- Keep the Expo web export identical to the native Expo flows. Do not create a separate web-only product surface or mock product content.
- All DB writes go through Supabase RLS-protected routes or Edge Functions.
- ACoin deductions must use the `deduct_acoin` RPC (not direct `.update()`).
- Direct PostgreSQL connections from Replit fail (IPv4 blocked); use the Supabase JS admin client (HTTPS) for all DB ops.

## User preferences

- Voice call UI uses the liquid-glass design system (`constants/glass.ts`): BlurView panels, specular edges, ambient colour orbs.
