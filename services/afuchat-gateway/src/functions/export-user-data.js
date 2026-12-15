// Authenticated AfuChat account-data export (migrated from the Supabase
// function).
//
// Returns normalized tables for a client-side JSON, XLSX, or CSV export.
// An optional JSON email copy is sent from privacy@afuchat.com.

import { caller, rest, serviceKey, supabaseBase } from "../lib/supabase.js";

export const requires = ["SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY"];

const PAGE_SIZE = 500;
const MAX_PAGES_PER_QUERY = 200;
const MAX_EMAIL_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const VALID_TYPES = new Set(["profile", "messages", "posts", "activity", "transactions"]);

function makeTable(rows, emptyColumns = []) {
  const columns = rows.length
    ? Array.from(new Set(rows.flatMap((row) => Object.keys(row))))
    : emptyColumns;
  return { columns, rows };
}

// `search` is the fixed query (select/filters/order); paging is appended per
// request, matching the original `.range(from, from + PAGE_SIZE - 1)` loop.
async function fetchAllRows(env, path, search, label) {
  const rows = [];

  for (let page = 0; page < MAX_PAGES_PER_QUERY; page += 1) {
    const from = page * PAGE_SIZE;
    const response = await rest(env, path, {
      search: `${search}&offset=${from}&limit=${PAGE_SIZE}`,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(`[export-user-data] ${label} query failed:`, response.status, detail.slice(0, 300));
      throw new Error(`Could not read ${label}. No export file was created.`);
    }
    const data = await response.json().catch(() => null);
    if (!Array.isArray(data)) {
      throw new Error(`The ${label} query returned an invalid result.`);
    }
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }

  throw new Error(`${label} is too large to export in one request. Please contact support.`);
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function sendEmailCopy(
  resendKey,
  recipient,
  jsonText,
  exportedAt,
) {
  if (!resendKey) return "not_configured";

  const content = new TextEncoder().encode(jsonText);
  if (content.byteLength > MAX_EMAIL_ATTACHMENT_BYTES) return "too_large";

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "AfuChat Privacy <privacy@afuchat.com>",
        to: [recipient],
        subject: "Your AfuChat data export is ready",
        attachments: [{
          filename: `afuchat-data-export-${exportedAt.slice(0, 10)}.json`,
          content: bytesToBase64(content),
        }],
        html: `<p>Your AfuChat data export is attached as a JSON file.</p>
          <p>It was requested from your signed-in AfuChat account.</p>
          <p>If you did not request this export, contact
          <a href="mailto:privacy@afuchat.com">privacy@afuchat.com</a>.</p>`,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      console.error("[export-user-data] Email provider rejected export:", response.status, errorText);
      return "failed";
    }
    return "accepted";
  } catch (error) {
    console.error("[export-user-data] Email provider request failed:", error);
    return "failed";
  }
}

export async function handle(request, env, ctx) {
  if (request.method !== "POST") return ctx.json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = supabaseBase(env);
    const serviceRoleKey = serviceKey(env);
    const resendKey = env.RESEND_API_KEY || "";
    if (!supabaseUrl || !serviceRoleKey) {
      return ctx.json({ error: "Data export service is not configured." }, 503);
    }

    const session = caller(ctx);
    if (!session.userId || !session.token) {
      return ctx.json({ error: "Sign in again before exporting your data." }, 401);
    }

    let parsedBody;
    try {
      parsedBody = await request.json();
    } catch {
      return ctx.json({ error: "The export request was not valid JSON." }, 400);
    }
    if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
      return ctx.json({ error: "The export request must be a JSON object." }, 400);
    }
    const body = parsedBody;
    const hasEmailChoice = Object.prototype.hasOwnProperty.call(body, "emailCopy");
    if (hasEmailChoice && typeof body.emailCopy !== "boolean") {
      return ctx.json({ error: "The email-copy option must be true or false." }, 400);
    }

    if (!Array.isArray(body.types) || body.types.length === 0) {
      return ctx.json({ error: "Select at least one data category to export." }, 400);
    }
    if (body.types.some((type) => typeof type !== "string" || !VALID_TYPES.has(type))) {
      return ctx.json({ error: "The export request contains an unsupported data category." }, 400);
    }
    const selectedTypes = Array.from(new Set(body.types));

    // The gateway verified the session; GoTrue is still consulted for the
    // account email the export header and email copy need.
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: serviceRoleKey,
        authorization: `Bearer ${session.token}`,
      },
    });
    const user = userResponse.ok ? await userResponse.json().catch(() => null) : null;
    if (!user || !user.id) {
      return ctx.json({ error: "Your session expired. Please sign in again." }, 401);
    }
    const userId = user.id;

    const tables = {};
    const work = [];

    if (selectedTypes.includes("profile")) {
      work.push((async () => {
        const response = await rest(env, "profiles", {
          search: `?select=*&id=eq.${userId}`,
        });
        if (!response.ok) {
          console.error("[export-user-data] Profile query failed:", response.status);
          throw new Error("Could not read your profile. No export file was created.");
        }
        const rows = await response.json().catch(() => null);
        if (!Array.isArray(rows) || rows.length === 0) {
          throw new Error("Your profile could not be found. No export file was created.");
        }
        tables.profiles = makeTable(rows);
      })());
    }

    if (selectedTypes.includes("posts")) {
      work.push((async () => {
        const posts = await fetchAllRows(
          env,
          "posts",
          `?select=*&author_id=eq.${userId}&order=created_at.asc,id.asc`,
          "posts",
        );
        tables.posts = makeTable(posts, [
          "id", "author_id", "content", "post_type", "visibility", "created_at",
        ]);

        const postIds = posts.map((post) => post.id).filter((id) => typeof id === "string");
        const imageRows = [];
        for (let offset = 0; offset < postIds.length; offset += 100) {
          const batchIds = postIds.slice(offset, offset + 100);
          const batch = await fetchAllRows(
            env,
            "post_images",
            `?select=*&post_id=in.(${batchIds.join(",")})&order=post_id.asc,display_order.asc`,
            "post images",
          );
          imageRows.push(...batch);
        }
        tables.post_images = makeTable(imageRows, ["id", "post_id", "image_url", "display_order"]);
      })());
    }

    if (selectedTypes.includes("messages")) {
      work.push((async () => {
        const memberships = await fetchAllRows(
          env,
          "chat_members",
          `?select=chat_id&user_id=eq.${userId}&order=chat_id.asc`,
          "chat memberships",
        );
        const chatIds = Array.from(new Set(
          memberships.map((row) => row.chat_id).filter((id) => typeof id === "string"),
        ));
        const messages = [];
        for (let offset = 0; offset < chatIds.length; offset += 100) {
          const batchIds = chatIds.slice(offset, offset + 100);
          const batch = await fetchAllRows(
            env,
            "messages",
            `?select=id,chat_id,sender_id,encrypted_content,sent_at,reply_to_message_id,attachment_url,attachment_type,edited_at` +
              `&chat_id=in.(${batchIds.join(",")})&order=sent_at.asc,id.asc`,
            "messages",
          );
          messages.push(...batch);
        }
        tables.messages = makeTable(messages, [
          "id", "chat_id", "sender_id", "encrypted_content", "sent_at",
          "reply_to_message_id", "attachment_url", "attachment_type", "edited_at",
        ]);
      })());
    }

    if (selectedTypes.includes("activity")) {
      work.push((async () => {
        const [following, followers, storyLikes, xpActivity, referrals] = await Promise.all([
          fetchAllRows(
            env,
            "follows",
            `?select=*&follower_id=eq.${userId}&order=created_at.asc,following_id.asc`,
            "following relationships",
          ),
          fetchAllRows(
            env,
            "follows",
            `?select=*&following_id=eq.${userId}&order=created_at.asc,follower_id.asc`,
            "follower relationships",
          ),
          fetchAllRows(
            env,
            "story_likes",
            `?select=*&user_id=eq.${userId}&order=created_at.asc,story_id.asc`,
            "story likes",
          ),
          fetchAllRows(
            env,
            "xp_activity_log",
            `?select=*&user_id=eq.${userId}&order=created_at.asc,id.asc`,
            "XP activity",
          ),
          fetchAllRows(
            env,
            "referrals",
            `?select=*&or=(referrer_id.eq.${userId},referred_id.eq.${userId})&order=created_at.asc,id.asc`,
            "referrals",
          ),
        ]);
        tables.following = makeTable(following, ["follower_id", "following_id", "created_at"]);
        tables.followers = makeTable(followers, ["follower_id", "following_id", "created_at"]);
        tables.story_likes = makeTable(storyLikes, ["story_id", "user_id", "created_at"]);
        tables.xp_activity_log = makeTable(xpActivity, [
          "id", "user_id", "activity_type", "xp_amount", "metadata", "created_at",
        ]);
        tables.referrals = makeTable(referrals, [
          "id", "referrer_id", "referred_id", "reward_given", "created_at",
        ]);
      })());
    }

    if (selectedTypes.includes("transactions")) {
      work.push((async () => {
        const [acoinTransactions, xpTransfers] = await Promise.all([
          fetchAllRows(
            env,
            "acoin_transactions",
            `?select=*&user_id=eq.${userId}&order=created_at.asc,id.asc`,
            "ACoin transactions",
          ),
          fetchAllRows(
            env,
            "xp_transfers",
            `?select=*&or=(sender_id.eq.${userId},receiver_id.eq.${userId})&order=created_at.asc,id.asc`,
            "XP transfers",
          ),
        ]);
        tables.acoin_transactions = makeTable(acoinTransactions, [
          "id", "user_id", "amount", "transaction_type", "created_at", "metadata",
        ]);
        tables.xp_transfers = makeTable(xpTransfers, [
          "id", "sender_id", "receiver_id", "amount", "status", "reason", "created_at",
        ]);
      })());
    }

    await Promise.all(work);

    const exportedAt = new Date().toISOString();
    const exportData = {
      schema_version: "1.0",
      exported_at: exportedAt,
      account: { user_id: userId, email: user.email ?? null },
      included_types: selectedTypes,
      tables,
    };
    const jsonText = JSON.stringify(exportData, null, 2);
    // Older installed clients omit emailCopy and expect the original emailed export.
    const wantsEmail = hasEmailChoice ? body.emailCopy === true : true;
    let emailStatus = "not_requested";

    if (wantsEmail) {
      if (!user.email) emailStatus = "unavailable";
      else emailStatus = await sendEmailCopy(resendKey, user.email, jsonText, exportedAt);
    }

    // Do not tell older email-only clients that delivery succeeded when it did not.
    if (!hasEmailChoice && emailStatus !== "accepted") {
      return ctx.json({
        error: "The export was prepared, but its email could not be accepted. Please try again later.",
        emailStatus,
      }, 502);
    }

    return ctx.json({
      ok: true,
      email: user.email ?? null,
      emailStatus,
      export: exportData,
    });
  } catch (error) {
    console.error("[export-user-data] Export failed:", error);
    const message = error instanceof Error ? error.message : "The export could not be completed.";
    return ctx.json({ error: message }, 500);
  }
}
