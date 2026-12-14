---
name: AfuAI reply durability
description: Generate and persist AfuAI chat answers server-side so leaving the chat never loses them.
---

An AfuAI conversation turn is sent to the `afu-ai-reply` edge function with the
chat's `chat_id`. The function generates the answer and writes it into
`messages` as the AfuAI bot account itself (verifying the caller is a member of
a direct chat with that account), then returns `{ reply, message_id, sent_at }`.
The chat screen renders with that returned row id and only falls back to the
`insert_afuai_message` RPC when `message_id` is null.

**Why:** Persisting the reply on the client after the fetch resolved meant a
user who left the chat screen (or whose app was suspended) before the model
answered never got a reply at all. Answers must not depend on a mounted screen.

**How to apply:** Keep generation and persistence in the same edge-function
call for chat turns; never move the message insert back to the client. Never
add a new edge function for this — the project is at its function limit, so
extend `afu-ai-reply` (non-chat callers simply omit `chat_id`). The chat
screen's realtime INSERT handler must still append a bot message it does not
already have (deduplicated by row id), so a reply that lands while the screen
is open — or right after it reopens — appears without a reload.
