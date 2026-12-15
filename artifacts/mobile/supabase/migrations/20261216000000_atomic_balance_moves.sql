BEGIN;

-- Clients used to compute the new ACoin/Nexa balance from a stale read and
-- write it back with `.update({ acoin: old - amount })`. Two devices, or two
-- taps, could both pass the "enough balance" check and overdraw the wallet.
--
-- These are the server-side counterparts the client now calls instead: the
-- balance check and the write happen in one locked statement.

-- ── Nexa transfer (sender debit + receiver credit + receipt) ────────────────
CREATE OR REPLACE FUNCTION public.process_xp_transfer(
  p_receiver_id uuid,
  p_amount integer,
  p_message text DEFAULT NULL::text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_sender_id uuid := auth.uid();
  v_sender_xp integer;
  v_transfer_id uuid;
BEGIN
  IF v_sender_id IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'You must be signed in to send Nexa.');
  END IF;

  IF p_receiver_id IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Recipient not found.');
  END IF;

  IF p_receiver_id = v_sender_id THEN
    RETURN json_build_object('success', false, 'message', 'You cannot send Nexa to yourself.');
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN json_build_object('success', false, 'message', 'Amount must be greater than zero.');
  END IF;

  -- Lock both wallets in a stable order so opposite-direction transfers do not deadlock.
  PERFORM p.id
  FROM public.profiles AS p
  WHERE p.id = v_sender_id OR p.id = p_receiver_id
  ORDER BY p.id
  FOR UPDATE;

  -- The guard lives in the UPDATE itself, so a concurrent transfer cannot slip
  -- between the balance check and the debit.
  UPDATE public.profiles
  SET xp = COALESCE(xp, 0) - p_amount
  WHERE id = v_sender_id
    AND COALESCE(xp, 0) >= p_amount
  RETURNING xp INTO v_sender_xp;

  IF v_sender_xp IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Insufficient XP balance');
  END IF;

  UPDATE public.profiles
  SET xp = COALESCE(xp, 0) + p_amount
  WHERE id = p_receiver_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recipient wallet not found';
  END IF;

  INSERT INTO public.xp_transfers (sender_id, receiver_id, amount, message)
  VALUES (
    v_sender_id,
    p_receiver_id,
    p_amount,
    NULLIF(BTRIM(COALESCE(p_message, '')), '')
  )
  RETURNING id INTO v_transfer_id;

  RETURN json_build_object(
    'success', true,
    'transfer_id', v_transfer_id,
    'message', 'Transfer completed successfully'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.process_xp_transfer(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_xp_transfer(uuid, integer, text) TO authenticated;

-- ── Nexa → ACoin conversion ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.convert_nexa_to_acoin(p_nexa_amount integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_conversion_rate numeric(10,4);
  v_fee_percent numeric(5,2);
  v_fee_amount integer;
  v_nexa_after_fee integer;
  v_acoin_received integer;
  v_new_nexa integer;
  v_new_acoin integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'You must be signed in to convert Nexa.');
  END IF;

  IF p_nexa_amount IS NULL OR p_nexa_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Amount must be greater than zero.');
  END IF;

  SELECT nexa_to_acoin_rate, conversion_fee_percent
  INTO v_conversion_rate, v_fee_percent
  FROM public.currency_settings
  LIMIT 1;

  IF v_conversion_rate IS NULL OR v_conversion_rate <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Conversion is unavailable right now.');
  END IF;

  v_fee_percent := COALESCE(v_fee_percent, 0);
  v_fee_amount := CEIL(p_nexa_amount * v_fee_percent / 100.0);
  v_nexa_after_fee := p_nexa_amount - v_fee_amount;
  v_acoin_received := FLOOR(v_nexa_after_fee / v_conversion_rate);

  IF v_acoin_received < 1 THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Conversion amount too small. Minimum ' ||
        CEIL(v_conversion_rate + (v_conversion_rate * v_fee_percent / 100.0)) || ' Nexa required'
    );
  END IF;

  UPDATE public.profiles
  SET xp = COALESCE(xp, 0) - p_nexa_amount
  WHERE id = v_user_id
    AND COALESCE(xp, 0) >= p_nexa_amount
  RETURNING xp INTO v_new_nexa;

  IF v_new_nexa IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Insufficient Nexa balance');
  END IF;

  UPDATE public.profiles
  SET acoin = COALESCE(acoin, 0) + v_acoin_received
  WHERE id = v_user_id
  RETURNING acoin INTO v_new_acoin;

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, nexa_spent, fee_charged, metadata)
  VALUES (
    v_user_id,
    v_acoin_received,
    'conversion',
    p_nexa_amount,
    v_fee_amount,
    jsonb_build_object('conversion_rate', v_conversion_rate, 'fee_percent', v_fee_percent)
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Successfully converted ' || p_nexa_amount || ' Nexa to ' || v_acoin_received || ' ACoin',
    'nexa_spent', p_nexa_amount,
    'fee_charged', v_fee_amount,
    'acoin_received', v_acoin_received,
    'new_nexa_balance', v_new_nexa,
    'new_acoin_balance', v_new_acoin
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.convert_nexa_to_acoin(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.convert_nexa_to_acoin(integer) TO authenticated;

-- ── Own-wallet ACoin spend ─────────────────────────────────────────────────
-- deduct_acoin keeps the legacy duplicate guard (same amount within 10 s is
-- refused), which is why callers used to fall back to writing the balance
-- straight into profiles. This is the guarded spend those callers should use.
CREATE OR REPLACE FUNCTION public.spend_acoin(p_amount integer, p_reason text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_balance integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'You must be signed in.');
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Amount must be greater than zero.');
  END IF;

  UPDATE public.profiles
  SET acoin = COALESCE(acoin, 0) - p_amount
  WHERE id = v_user_id
    AND COALESCE(acoin, 0) >= p_amount
  RETURNING acoin INTO v_balance;

  IF v_balance IS NULL THEN
    SELECT COALESCE(acoin, 0) INTO v_balance FROM public.profiles WHERE id = v_user_id;
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Insufficient ACoins',
      'current_acoin', COALESCE(v_balance, 0),
      'required', p_amount
    );
  END IF;

  RETURN jsonb_build_object('success', true, 'new_balance', v_balance);
END;
$function$;

REVOKE ALL ON FUNCTION public.spend_acoin(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spend_acoin(integer, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
