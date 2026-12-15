/**
 * Native push-token registration (migrated from the Supabase function).
 *
 * The device registers its FCM token against the signed-in account. The write
 * runs with the caller's own session, so RLS only lets it touch a row that
 * already belongs to that user — a stolen token cannot be reassigned to
 * another account.
 */

import { asString, readJson } from "../lib/http.js";
import { caller, rest } from "../lib/supabase.js";

export const requires = [];

const EXPO_TOKEN = /^(Expo|Exponent)PushToken\[/;

export async function handle(request, env, ctx) {
  if (request.method !== "POST") return ctx.json({ error: "Method not allowed" }, 405);

  const session = caller(ctx);
  if (!session.userId || !session.token) return ctx.json({ error: "Authorization required" }, 401);

  const body = await readJson(request);
  const token = asString(body?.token);
  const platform = body?.platform === "android" || body?.platform === "ios" ? body.platform : null;

  if (
    token.length < 20 ||
    token.length > 4096 ||
    !platform ||
    body?.provider !== "fcm" ||
    EXPO_TOKEN.test(token)
  ) {
    return ctx.json({ error: "A valid native FCM token and platform are required" }, 400);
  }

  const response = await rest(env, "push_devices", {
    method: "POST",
    token: session.token,
    search: "?on_conflict=token",
    headers: { prefer: "resolution=merge-duplicates,return=minimal" },
    body: {
      user_id: session.userId,
      token,
      platform,
      enabled: body?.enabled !== false,
      notification_preferences: body?.preferences ?? {},
      last_seen_at: new Date().toISOString(),
    },
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("[register-push-token]", response.status, detail.slice(0, 300));
    return ctx.json({ error: "Could not save push token" }, 500);
  }

  return ctx.json({ ok: true });
}
