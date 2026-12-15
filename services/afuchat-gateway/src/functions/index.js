/**
 * Functions whose body runs inside this worker.
 *
 * The gateway used to forward every `functions/v1/<name>` call to the Supabase
 * deployment. A name listed here is served locally instead: no upstream hop,
 * and the function's own credential is a worker secret rather than a Supabase
 * one.
 *
 * `requires` lists the worker env names a body needs. When one is missing the
 * gateway falls back to forwarding the call to Supabase, so deploying a body
 * before its secret exists changes nothing for clients.
 *
 * Bodies that stay on Supabase, on purpose:
 *  - `uploads`, `visual-image-search` — need S3 signing / image decoders that
 *    the Supabase runtime already provides.
 *  - `send-push-notification`, `cleanup-expired-stories` — internal jobs,
 *    invoked by database triggers and cron inside Supabase, never by a client.
 *  - `whop-checkout` — also receives provider webhooks on its Supabase URL;
 *    moving only the client half would fork the fulfilment logic.
 */

import * as afuAiReply from "./afu-ai-reply.js";
import * as afucloudImages from "./afucloud-images.js";
import * as aiLens from "./ai-lens.js";
import * as callTurnCredentials from "./call-turn-credentials.js";
import * as exportUserData from "./export-user-data.js";
import * as footballData from "./football-data.js";
import * as registerPushToken from "./register-push-token.js";
import * as supportAiReply from "./support-ai-reply.js";

export const LOCAL_FUNCTIONS = {
  "afu-ai-reply": afuAiReply,
  "afucloud-images": afucloudImages,
  "ai-lens": aiLens,
  "call-turn-credentials": callTurnCredentials,
  "export-user-data": exportUserData,
  "football-data": footballData,
  "register-push-token": registerPushToken,
  "support-ai-reply": supportAiReply,
};
