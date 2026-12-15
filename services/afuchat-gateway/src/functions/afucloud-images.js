/**
 * AfuCloud image uploads (avatars and banners).
 *
 * AfuCloud uploads in three steps, and the middle one must not pass through
 * this worker: the client asks for a temporary upload URL, PUTs the bytes
 * straight to storage, then confirms. Only the two credential-bearing calls run
 * here, so the project API key never reaches a client.
 *
 * Clients call `functions/v1/afucloud-images/upload-url` and
 * `functions/v1/afucloud-images/confirm-upload`.
 */

import { asString, readJson } from "../lib/http.js";

export const requires = ["AFUCLOUD_PROJECT_ID", "AFUCLOUD_API_KEY"];

const API_BASE = "https://api.afuchat.com/afucloud/v1";

/** AfuCloud image delivery only handles still images; keep the cap tight. */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/svg+xml",
  "image/heic",
  "image/heif",
]);

async function callProvider(env, path, body, method = "POST") {
  const projectId = encodeURIComponent(env.AFUCLOUD_PROJECT_ID);
  const url = `${API_BASE}/projects/${projectId}${path}`;
  const init = {
    method,
    headers: {
      authorization: `Bearer ${env.AFUCLOUD_API_KEY}`,
      "content-type": "application/json",
    },
    ...(method === "DELETE" ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15000),
  };
  // AfuCloud answers on api.afuchat.com, the host this worker is routed on: a
  // plain fetch there is a same-zone subrequest that never completes. The
  // AFU_API service binding reaches the AfuCloud API worker directly.
  const response = env.AFU_API ? await env.AFU_API.fetch(url, init) : await fetch(url, init);
  const text = await response.text().catch(() => "");
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    // AfuCloud answers with an HTML error page behind its edge; treat it as an
    // empty payload and let the caller report the status.
  }
  return { ok: response.ok, status: response.status, payload };
}

export async function handle(request, env, ctx) {
  if (request.method !== "POST") return ctx.json({ error: "Method not allowed" }, 405);

  // Every upload spends the project's storage quota, so it needs a live session
  // of its own — the project anon key alone is not enough.
  if (!ctx.session?.userId || !ctx.session?.token) {
    return ctx.json({ error: "Authorization required" }, 401);
  }

  const action = asString(ctx.subPath).replace(/^\/+/, "").replace(/\/+$/, "");
  const body = await readJson(request);

  if (action === "upload-url") {
    const contentType = asString(body?.contentType).toLowerCase();
    const filename = asString(body?.filename);

    if (!IMAGE_TYPES.has(contentType)) {
      return ctx.json({ error: "Only image uploads are supported." }, 400);
    }
    if (!filename || filename.length > 200) {
      return ctx.json({ error: "A filename is required." }, 400);
    }

    const result = await callProvider(env, "/images/upload-url", { filename, contentType });
    const { uploadUrl, imageId, key } = result.payload || {};
    if (!result.ok || !uploadUrl || !imageId || !key) {
      console.warn("[afucloud-images] upload-url failed", result.status);
      return ctx.json({ error: "Upload could not be started." }, 502);
    }

    return ctx.json({ uploadUrl, imageId, key });
  }

  if (action === "confirm-upload") {
    const imageId = asString(body?.imageId);
    const key = asString(body?.key);
    const size = Number(body?.size);

    if (!imageId || !key || !Number.isInteger(size) || size < 1 || size > MAX_IMAGE_BYTES) {
      return ctx.json({ error: "A valid upload reference and size are required." }, 400);
    }

    const result = await callProvider(env, "/images/confirm-upload", { imageId, key, size });
    const url = asString(result.payload?.url) || asString(result.payload?.image?.url);
    if (!result.ok || !url) {
      console.warn("[afucloud-images] confirm-upload failed", result.status);
      return ctx.json({ error: "Upload could not be confirmed." }, 502);
    }

    return ctx.json({ url, imageId });
  }

  if (action === "delete-image") {
    const previousUrl = asString(body?.url);
    // Only images on our own CDN are eligible. The provider call is scoped to
    // this project's storage, so an id that is not ours simply fails there.
    const match = previousUrl.match(
      /^https:\/\/cdn\.afuchat\.com\/cloud\/images\/(?:[^/?#]+\/)*([^/?#]+)$/,
    );
    if (!match) {
      return ctx.json({ error: "That image is not one of ours." }, 400);
    }

    const imageId = match[1].replace(/\.[a-z0-9]+$/i, "");
    if (!imageId) return ctx.json({ error: "That image is not one of ours." }, 400);

    const result = await callProvider(
      env,
      `/images/${encodeURIComponent(imageId)}`,
      undefined,
      "DELETE",
    );
    if (!result.ok) {
      console.warn("[afucloud-images] delete-image failed", result.status);
      return ctx.json({ error: "The previous image could not be removed." }, 502);
    }

    // AfuCloud's DELETE only moves the image to its trash, where it keeps
    // occupying the project's storage. The follow-up call removes the file for
    // good; a failure here leaves the image trashed, so it is not an error the
    // caller has to handle.
    const purge = await callProvider(
      env,
      `/images/${encodeURIComponent(imageId)}/permanent`,
      undefined,
      "DELETE",
    );
    if (!purge.ok) {
      console.warn("[afucloud-images] permanent delete failed", purge.status);
    }

    return ctx.json({ deleted: true, permanent: purge.ok });
  }

  return ctx.json({ error: "Unknown action" }, 404);
}
