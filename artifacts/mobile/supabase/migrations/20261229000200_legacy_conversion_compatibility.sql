-- Conversion compatibility for builds released before 16 Dec.
--
-- Those builds (Play Store 0.0.11 and older) convert by writing the new
-- `xp`/`acoin` values straight into profiles. 20261216010000_wallet_rpc_completion.sql
-- revoked the two balance columns, so every conversion on those builds now fails
-- with "permission denied for table profiles". Newer builds call
-- convert_nexa_to_acoin instead and are unaffected either way.
--
-- The columns are re-opened only for a conversion: the guard below accepts a
-- decrease of `xp` and credits ACoin at the published rate itself, so a client
-- still cannot mint, gift or steal ACoin by writing its own row.

BEGIN;

GRANT UPDATE (xp, acoin) ON public.profiles TO authenticated;

-- ── A direct balance write may only be a conversion ────────────────────────
-- Deliberately SECURITY INVOKER: the function has to see the role that issued
-- the statement (`authenticated` for a device, the owner inside a wallet RPC),
-- and a definer function would always see its owner and skip its own check.
CREATE OR REPLACE FUNCTION public.guard_legacy_conversion_balance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_nexa_delta integer := COALESCE(OLD.xp, 0) - COALESCE(NEW.xp, 0);
  v_acoin_delta integer := COALESCE(NEW.acoin, 0) - COALESCE(OLD.acoin, 0);
  v_rate numeric(10,4);
  v_fee numeric(5,2);
  v_credit integer;
BEGIN
  -- Every wallet function runs as the table owner, so server-side balance moves
  -- (convert_nexa_to_acoin, transfers, tips, purchases…) are left untouched.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- A profile save that echoes the balances back unchanged is not a conversion.
  IF v_nexa_delta = 0 AND v_acoin_delta = 0 THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL OR NEW.id <> auth.uid() THEN
    RAISE EXCEPTION 'You can only convert your own Nexa.';
  END IF;

  -- A negative or missing balance would read as extra Nexa spent, so it is
  -- refused outright.
  IF NEW.xp IS NULL OR NEW.acoin IS NULL OR NEW.xp < 0 OR NEW.acoin < 0 THEN
    RAISE EXCEPTION 'Nexa and ACoin can only change through a conversion.';
  END IF;

  IF v_nexa_delta <= 0 OR v_acoin_delta < 0 THEN
    RAISE EXCEPTION 'Nexa and ACoin can only change through a conversion.';
  END IF;

  SELECT nexa_to_acoin_rate, COALESCE(conversion_fee_percent, 0)
  INTO v_rate, v_fee
  FROM public.currency_settings
  LIMIT 1;

  IF v_rate IS NULL OR v_rate <= 0 THEN
    RAISE EXCEPTION 'Conversion is unavailable right now.';
  END IF;

  -- Credit the rate-correct amount for the whole balance drop. An old client
  -- writes the balances it cached, so the drop also contains Nexa it earned
  -- since: that Nexa is converted here rather than lost. The client can only
  -- choose how much it writes off, never the credit it receives.
  v_credit := FLOOR((v_nexa_delta - CEIL(v_nexa_delta * v_fee / 100.0)) / v_rate);

  IF v_credit < 1 THEN
    RAISE EXCEPTION 'Conversion amount too small.';
  END IF;

  NEW.acoin := COALESCE(OLD.acoin, 0) + v_credit;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_legacy_conversion_balance_trigger ON public.profiles;
CREATE TRIGGER guard_legacy_conversion_balance_trigger
BEFORE UPDATE OF xp, acoin ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_legacy_conversion_balance();

COMMIT;
