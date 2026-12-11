-- Resolve a short conversation link (/chat/912) to its chat id.
--
-- Client roles do not hold SELECT on public.chats; reads go through RPCs and
-- row-level security. This function therefore exposes only the id of a
-- conversation the caller could already open: any group or channel (both are
-- readable by signed-in users) and direct chats the caller participates in.
-- A caller who is not a participant gets no row, so a short link never widens
-- access to a private conversation.
CREATE OR REPLACE FUNCTION public.get_chat_id_by_public_number(p_number bigint)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT c.id
  FROM public.chats c
  WHERE c.public_number = p_number
    AND (
      COALESCE(c.is_group, false)
      OR COALESCE(c.is_channel, false)
      OR public.is_chat_participant(c.id, auth.uid())
    )
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.get_chat_id_by_public_number(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_chat_id_by_public_number(bigint) TO anon, authenticated;
