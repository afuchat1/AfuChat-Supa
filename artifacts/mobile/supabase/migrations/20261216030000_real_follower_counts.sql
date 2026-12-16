-- Real follower counts only: the numbers can never be edited.
--
-- profiles.follower_count/following_count had drifted far away from reality
-- (190k stored followers against 933 real public.follows rows). The old
-- counter trigger incremented/decremented the stored number, ran with the
-- caller's privileges (so a follow never reached the target's row under RLS),
-- and older rows still carried hand-written values.
--
-- Counters are now derived state: they are recounted from public.follows on
-- every follow change and on every profile write, for every writer including
-- service_role. There is no code path left that can set them to an arbitrary
-- number.

-- ── 1. Drop self-follows and forbid new ones ────────────────────────────────
-- A profile following itself is not a follower.
DELETE FROM public.follows WHERE follower_id = following_id;

ALTER TABLE public.follows DROP CONSTRAINT IF EXISTS follows_no_self_follow;
ALTER TABLE public.follows
  ADD CONSTRAINT follows_no_self_follow CHECK (follower_id <> following_id);

-- ── 2. Recount every profile from the real follow rows ──────────────────────
UPDATE public.profiles p
   SET follower_count  = (SELECT count(*) FROM public.follows f WHERE f.following_id = p.id),
       following_count = (SELECT count(*) FROM public.follows f WHERE f.follower_id = p.id);

-- ── 3. Recount both affected profiles on every follow change ────────────────
-- SECURITY DEFINER so the recount reaches the other user's row: under RLS the
-- caller may only update their own profile, which is what let counts drift.
CREATE OR REPLACE FUNCTION public.update_follower_counts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    UPDATE public.profiles p
       SET follower_count  = (SELECT count(*) FROM public.follows f WHERE f.following_id = p.id),
           following_count = (SELECT count(*) FROM public.follows f WHERE f.follower_id = p.id)
     WHERE p.id IN (NEW.following_id, NEW.follower_id);
  END IF;

  IF TG_OP IN ('DELETE', 'UPDATE') THEN
    UPDATE public.profiles p
       SET follower_count  = (SELECT count(*) FROM public.follows f WHERE f.following_id = p.id),
           following_count = (SELECT count(*) FROM public.follows f WHERE f.follower_id = p.id)
     WHERE p.id IN (OLD.following_id, OLD.follower_id);
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.update_follower_counts() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_follower_counts ON public.follows;
CREATE TRIGGER trg_follower_counts
  AFTER INSERT OR DELETE OR UPDATE OF follower_id, following_id ON public.follows
  FOR EACH ROW EXECUTE FUNCTION public.update_follower_counts();

-- ── 4. Counters are never accepted as input ─────────────────────────────────
-- Every insert starts at zero and every update — from the app, an admin or the
-- service role — is overwritten with the real follows count.
CREATE OR REPLACE FUNCTION public.guard_privileged_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.follower_count  := 0;
    NEW.following_count := 0;
    RETURN NEW;
  END IF;

  NEW.follower_count  := (SELECT count(*) FROM public.follows f WHERE f.following_id = NEW.id);
  NEW.following_count := (SELECT count(*) FROM public.follows f WHERE f.follower_id = NEW.id);

  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  NEW.is_verified                 := OLD.is_verified;
  NEW.verification_source         := OLD.verification_source;
  NEW.is_organization_verified    := OLD.is_organization_verified;
  NEW.is_support_staff            := OLD.is_support_staff;
  NEW.staff_digital_id            := OLD.staff_digital_id;
  NEW.is_banned                   := OLD.is_banned;
  NEW.banned_at                   := OLD.banned_at;
  NEW.banned_by                   := OLD.banned_by;
  NEW.ban_reason                  := OLD.ban_reason;
  NEW.is_warned                   := OLD.is_warned;
  NEW.warned_at                   := OLD.warned_at;
  NEW.warned_by                   := OLD.warned_by;
  NEW.warning_reason              := OLD.warning_reason;
  NEW.current_grade               := OLD.current_grade;
  NEW.platinum_until              := OLD.platinum_until;
  NEW.affiliate_earnings          := OLD.affiliate_earnings;
  NEW.missed_earnings_total       := OLD.missed_earnings_total;
  NEW.is_affiliate                := OLD.is_affiliate;
  NEW.profile_completion_rewarded := OLD.profile_completion_rewarded;
  NEW.login_streak                := OLD.login_streak;
  NEW.last_login_date             := OLD.last_login_date;
  NEW.account_deleted             := OLD.account_deleted;
  NEW.withdrawal_network          := OLD.withdrawal_network;
  NEW.withdrawal_phone            := OLD.withdrawal_phone;
  NEW.created_at                  := OLD.created_at;
  NEW.id                          := OLD.id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_privileged_profile_columns_trigger ON public.profiles;
CREATE TRIGGER guard_privileged_profile_columns_trigger
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_privileged_profile_columns();

NOTIFY pgrst, 'reload schema';
