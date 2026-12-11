-- Acquiring a username must never replace the account's current username.
--
-- owned_usernames is the registry of every handle an account owns (primary
-- handle plus purchased/reserved aliases). The old AFTER INSERT trigger copied
-- each newly owned handle onto profiles.handle, so buying a username silently
-- renamed the buyer's account. Ownership now stays in owned_usernames only;
-- display, mentions and navigation resolve a handle to its owner from there.
--
-- claim_username still sets profiles.handle explicitly when a user chooses to
-- make a username their primary handle, which is the intended flow.

DROP TRIGGER IF EXISTS owned_username_profile_sync ON public.owned_usernames;
DROP FUNCTION IF EXISTS public.sync_owned_username_to_profile();
