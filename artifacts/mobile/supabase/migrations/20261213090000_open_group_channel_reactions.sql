-- Reactions in groups and channels are open to everyone who can see the
-- message, even before they join the chat. Direct messages keep the existing
-- membership requirement, and the message subqueries stay RLS-scoped, so a
-- reaction is only possible on a message the reader can already open.

drop policy if exists "Users can add reactions to messages in their chats" on public.message_reactions;

create policy "Users can add reactions to messages in their chats"
on public.message_reactions
for insert
to public
with check (
  user_id = (select auth.uid())
  and (
    message_id in (
      select m.id
      from public.messages m
      join public.chats c on c.id = m.chat_id
      where coalesce(c.is_group, false) or coalesce(c.is_channel, false)
    )
    or message_id in (
      select m.id
      from public.messages m
      join public.chat_members cm on cm.chat_id = m.chat_id
      where cm.user_id = (select auth.uid())
    )
  )
);

drop policy if exists "Users can view reactions in their chats" on public.message_reactions;

create policy "Users can view reactions in their chats"
on public.message_reactions
for select
to public
using (
  message_id in (
    select m.id
    from public.messages m
    join public.chats c on c.id = m.chat_id
    where coalesce(c.is_group, false) or coalesce(c.is_channel, false)
  )
  or message_id in (
    select m.id
    from public.messages m
    join public.chat_members cm on cm.chat_id = m.chat_id
    where cm.user_id = (select auth.uid())
  )
);
