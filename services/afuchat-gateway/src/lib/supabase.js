/**
 * Supabase access for functions that run inside the gateway worker.
 *
 * Supabase stays the database and auth provider. A migrated function talks to
 * it over the same public HTTP API the client would, but with the credential it
 * needs: the caller's own session (so RLS applies to that user) or the service
 * role key when the operation is deliberately above RLS.
 */

export function supabaseBase(env) {
  return String(env.SUPABASE_URL || "").replace(/\/+$/, "");
}

/** Service-role key. Absent until the operator sets it as a worker secret. */
export function serviceKey(env) {
  return env.SUPABASE_SERVICE_ROLE_KEY || "";
}

/**
 * `fetch` against `rest/v1/<path>`.
 *
 * `path` is a table, view or `rpc/<name>`; `search` is a raw query string
 * including the leading `?` (e.g. `"?select=id&expires_at=lte.2026-01-01"`).
 * `token` is a user session; without it the service key is used, and when
 * neither exists the request carries only the caller's public key.
 */
export async function rest(env, path, options = {}) {
  const { method = "GET", body, headers = {}, token, apikey, search = "" } = options;
  const url = `${supabaseBase(env)}/rest/v1/${path}${search}`;
  const outgoing = new Headers(headers);
  const key = serviceKey(env) || apikey || "";
  if (key) outgoing.set("apikey", key);
  const bearer = token || key;
  if (bearer) outgoing.set("authorization", `Bearer ${bearer}`);
  if (body !== undefined && !outgoing.has("content-type")) {
    outgoing.set("content-type", "application/json");
  }
  return fetch(url, {
    method,
    headers: outgoing,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** Call a Postgres function exposed through PostgREST. */
export function rpc(env, name, args, options = {}) {
  return rest(env, `rpc/${name}`, {
    ...options,
    method: "POST",
    body: args ?? {},
  });
}

/**
 * Who is calling. The gateway has already verified this token against GoTrue,
 * so a handler can trust `userId`; `token` is forwarded when a request has to
 * run as that user.
 */
export function caller(ctx) {
  return ctx.session || { token: "", userId: "" };
}
