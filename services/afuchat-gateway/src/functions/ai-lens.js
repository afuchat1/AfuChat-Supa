/**
 * Legacy endpoint intentionally disabled.
 *
 * AfuSearch image search now uses traditional computer vision in
 * `visual-image-search` and must never call an AI vision provider. Older
 * installed builds still call this name, so it answers with the same refusal
 * the Supabase function gave instead of a 404.
 */

export const requires = [];

export async function handle(request, env, ctx) {
  return ctx.json(
    { error: "This legacy AI image endpoint is disabled. Use AfuSearch visual search." },
    410,
  );
}
