---
name: Short public ids
description: How short numeric link ids work for posts, messages, stories and chats, and why chat lookups must go through an RPC.
---

Posts, channel messages, stories and chats each carry a `public_number` bigint
(sequence-backed, unique, `NOT NULL`, filled for existing rows). Links use it:
`/post/1080`, `/<channel-handle>/12399`, `/stories/412`, `/chat/912`.

**Resolvers accept every older form too** — a raw UUID and the base62 encoded id
still resolve — so builds released before the numbers keep working. Do not
remove those branches.

- `lib/postSlug.ts` — post paths and `resolvePostId`
- `lib/shortLinks.ts` — `storyPath` / `chatPath`, `resolveStoryLink`, `resolveChatId`
- `app/stories/[id].tsx` resolves a short story link into the viewer
- `app/chat/[id].tsx` resolves a short chat link in `ChatScreenRoute` **before**
  `ChatScreen` mounts, so no query ever runs with a raw number

**Chats are not directly readable by client roles.** `authenticated` and `anon`
hold no `SELECT` on `public.chats` (only INSERT/UPDATE/DELETE); a direct
`supabase.from("chats").select(...)` returns 403 "permission denied for table
chats". Reads go through RPCs (`get_chat_list`, and `get_chat_id_by_public_number`
for a short link). Never grant table SELECT to fix a lookup — add a narrow
`SECURITY DEFINER` function instead.

`public.stories` does grant SELECT, so the story resolver queries it directly
(RLS limits it to `privacy = 'everyone'` rows or the owner's own).
