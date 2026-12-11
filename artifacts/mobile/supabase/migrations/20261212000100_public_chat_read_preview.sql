-- Let a signed-in user read a public group or public channel before joining.
--
-- Messages were readable only by chat participants, so opening a public group
-- from discovery showed an empty conversation until the client joined it. The
-- app now opens these chats read-only and offers an explicit Join action, so
-- history has to be readable up front.
--
-- Read-only on purpose: writing is still gated by can_send_chat_message() and
-- reactions by the membership policies on message_reactions. Private groups
-- (is_private = true) and non-public channels stay members-only.

CREATE POLICY "messages_select_public_chat_preview"
ON public.messages
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.chats c
    WHERE c.id = messages.chat_id
      AND COALESCE(c.is_private, false) = false
      AND (
        COALESCE(c.is_group, false)
        OR (
          COALESCE(c.is_channel, false)
          AND EXISTS (
            SELECT 1
            FROM public.channels ch
            WHERE ch.id = c.id
              AND ch.is_public
          )
        )
      )
  )
);
