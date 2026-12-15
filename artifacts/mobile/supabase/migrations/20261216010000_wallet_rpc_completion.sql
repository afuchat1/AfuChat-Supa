BEGIN;

-- Finishes the move off client-computed balances.
--
-- Eight paths still read `profiles.acoin` on the device and wrote
-- `acoin = <that value> ± amount` back: the AfuPay monetization transfer
-- (freelance / paid communities), the shop escrow flow (place, release,
-- refund) and the AfuMatch gift deduction / conversion. A stale read there
-- could overdraw a wallet or double-credit a seller.
--
-- Each one gets a locked, server-side counterpart below. Once they exist the
-- wallet columns stop being client-writable at all (see the REVOKE at the
-- end), so the device can no longer set its own balance.

-- ── Typed ACoin transfer (monetization flows) ──────────────────────────────
-- Same guarantees as transfer_acoin, but keeps the caller's ledger type and
-- metadata so AfuPay history still groups freelance and community payments.
CREATE OR REPLACE FUNCTION public.transfer_acoin_for(
  p_recipient_id uuid,
  p_amount integer,
  p_transaction_type text,
  p_metadata jsonb DEFAULT '{}'::jsonb,
  p_note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_sender_id uuid := auth.uid();
  v_sender_balance integer;
  v_recipient_balance integer;
  v_sender_handle text;
  v_recipient_handle text;
  v_type text := NULLIF(BTRIM(COALESCE(p_transaction_type, '')), '');
  v_metadata jsonb := COALESCE(p_metadata, '{}'::jsonb);
  v_transfer_id uuid := gen_random_uuid();
BEGIN
  IF v_sender_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'You must be signed in to transfer ACoin.');
  END IF;

  IF p_recipient_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Recipient not found.');
  END IF;

  IF p_recipient_id = v_sender_id THEN
    RETURN jsonb_build_object('success', false, 'message', 'You cannot send ACoin to yourself.');
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Amount must be greater than zero.');
  END IF;

  -- Only AfuPay monetization ledger types may be written this way; anything
  -- else would let a caller mint an arbitrary transaction label.
  IF v_type IS NULL OR v_type NOT IN ('monetize_freelance', 'monetize_paid_communities') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unsupported transfer type.');
  END IF;

  PERFORM p.id
  FROM public.profiles AS p
  WHERE p.id = v_sender_id OR p.id = p_recipient_id
  ORDER BY p.id
  FOR UPDATE;

  SELECT COALESCE(p.acoin, 0), p.handle INTO v_sender_balance, v_sender_handle
  FROM public.profiles AS p WHERE p.id = v_sender_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sender wallet not found.');
  END IF;

  SELECT COALESCE(p.acoin, 0), p.handle INTO v_recipient_balance, v_recipient_handle
  FROM public.profiles AS p WHERE p.id = p_recipient_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Recipient wallet not found.');
  END IF;

  IF v_sender_balance < p_amount THEN
    RETURN jsonb_build_object('success', false, 'message', 'Insufficient ACoin balance.');
  END IF;

  IF v_recipient_balance::bigint + p_amount::bigint > 2147483647 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Recipient wallet balance limit reached.');
  END IF;

  UPDATE public.profiles SET acoin = v_sender_balance - p_amount WHERE id = v_sender_id;
  UPDATE public.profiles SET acoin = v_recipient_balance + p_amount WHERE id = p_recipient_id;

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, metadata)
  VALUES
    (v_sender_id, -p_amount, v_type,
      v_metadata || jsonb_build_object(
        'to_handle', v_recipient_handle,
        'to_user_id', p_recipient_id,
        'counterparty_id', p_recipient_id,
        'transfer_id', v_transfer_id,
        'message', NULLIF(BTRIM(COALESCE(p_note, '')), '')
      )),
    (p_recipient_id, p_amount, v_type,
      v_metadata || jsonb_build_object(
        'from_handle', v_sender_handle,
        'from_user_id', v_sender_id,
        'counterparty_id', v_sender_id,
        'transfer_id', v_transfer_id,
        'message', NULLIF(BTRIM(COALESCE(p_note, '')), '')
      ));

  RETURN jsonb_build_object('success', true, 'new_balance', v_sender_balance - p_amount);
END;
$function$;

REVOKE ALL ON FUNCTION public.transfer_acoin_for(uuid, integer, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_acoin_for(uuid, integer, text, jsonb, text) TO authenticated;

-- ── Own-wallet spend that also writes the receipt ──────────────────────────
-- AfuMatch gifts, super likes and boosts used to debit the profile and then
-- insert their own acoin_transactions row from the device.
CREATE OR REPLACE FUNCTION public.spend_acoin_recorded(
  p_amount integer,
  p_transaction_type text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_balance integer;
  v_type text := NULLIF(BTRIM(COALESCE(p_transaction_type, '')), '');
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'You must be signed in.');
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Amount must be greater than zero.');
  END IF;

  IF v_type IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'A transaction type is required.');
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

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, fee_charged, metadata)
  VALUES (
    v_user_id,
    -p_amount,
    v_type,
    0,
    COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object('processed_at', now())
  );

  RETURN jsonb_build_object('success', true, 'new_balance', v_balance);
END;
$function$;

REVOKE ALL ON FUNCTION public.spend_acoin_recorded(integer, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spend_acoin_recorded(integer, text, jsonb) TO authenticated;

-- ── AfuMatch gift → ACoin conversion ───────────────────────────────────────
-- The device used to credit itself. Now the server checks that every gift id
-- really is a gift this user received in one of their matches and that it has
-- not already been converted.
CREATE OR REPLACE FUNCTION public.convert_match_gifts(p_message_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_ids uuid[];
  v_count integer;
  v_valid integer;
  v_gross integer;
  v_fee integer;
  v_net integer;
  v_new_balance integer;
  v_gift_price constant integer := 2;   -- MATCH_PRICES.GIFT
  v_fee_percent constant integer := 5;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'You must be signed in.');
  END IF;

  IF p_message_ids IS NULL OR array_length(p_message_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'No gifts to convert');
  END IF;

  v_ids := ARRAY(SELECT DISTINCT unnest(p_message_ids));
  v_count := array_length(v_ids, 1);

  SELECT COUNT(*) INTO v_valid
  FROM public.match_messages AS m
  JOIN public.match_matches AS mm ON mm.id = m.match_id
  WHERE m.id = ANY(v_ids)
    AND m.is_gift
    AND m.sender_id <> v_user_id
    AND (mm.user1_id = v_user_id OR mm.user2_id = v_user_id);

  IF v_valid <> v_count THEN
    RETURN jsonb_build_object('success', false, 'message', 'Some gifts cannot be converted.');
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.acoin_transactions AS t
    CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(t.metadata -> 'message_ids', '[]'::jsonb)) AS converted(id)
    WHERE t.user_id = v_user_id
      AND t.transaction_type = 'match_gift_conversion'
      AND converted.id::uuid = ANY(v_ids)
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Some gifts were already converted.');
  END IF;

  v_gross := v_count * v_gift_price;
  v_fee := CEIL(v_gross * v_fee_percent / 100.0);
  v_net := GREATEST(1, v_gross - v_fee);

  UPDATE public.profiles
  SET acoin = COALESCE(acoin, 0) + v_net
  WHERE id = v_user_id
    AND COALESCE(acoin, 0)::bigint + v_net::bigint <= 2147483647
  RETURNING acoin INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Wallet balance limit reached.');
  END IF;

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, fee_charged, metadata)
  VALUES (
    v_user_id,
    v_net,
    'match_gift_conversion',
    v_fee,
    jsonb_build_object(
      'message_ids', to_jsonb(v_ids),
      'gift_count', v_count,
      'gross_ac', v_gross,
      'fee_percent', v_fee_percent,
      'description', 'Converted ' || v_count || ' AfuMatch gift' || CASE WHEN v_count > 1 THEN 's' ELSE '' END || ' to ACoins'
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'credited', v_net,
    'fee', v_fee,
    'new_balance', v_new_balance
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.convert_match_gifts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.convert_match_gifts(uuid[]) TO authenticated;

-- ── Shop: place order (debit + escrow) ─────────────────────────────────────
-- Prices come from shop_products, never from the request, so a tampered cart
-- cannot buy at a lower price. Debit, order, items, stock and ledger land in
-- one transaction, so a failure no longer needs a client-side "restore".
CREATE OR REPLACE FUNCTION public.shop_place_order(
  p_shop_id uuid,
  p_seller_id uuid,
  p_items jsonb,
  p_delivery_note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_buyer_id uuid := auth.uid();
  v_shop public.shops%rowtype;
  v_item jsonb;
  v_product public.shop_products%rowtype;
  v_qty integer;
  v_total integer := 0;
  v_fee integer;
  v_seller_net integer;
  v_balance integer;
  v_order_id uuid;
  v_product_ids uuid[] := '{}';
  v_fee_percent constant integer := 5;
BEGIN
  IF v_buyer_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'You must be signed in to place an order.');
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Cart is empty');
  END IF;

  SELECT * INTO v_shop FROM public.shops WHERE id = p_shop_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Shop not found.');
  END IF;
  IF p_seller_id IS NOT NULL AND v_shop.seller_id <> p_seller_id THEN
    RETURN jsonb_build_object('success', false, 'message', 'Shop does not belong to that seller.');
  END IF;
  IF v_shop.seller_id = v_buyer_id THEN
    RETURN jsonb_build_object('success', false, 'message', 'You cannot buy from your own shop.');
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := COALESCE((v_item ->> 'qty')::integer, 0);
    IF v_qty <= 0 THEN
      RETURN jsonb_build_object('success', false, 'message', 'Invalid item quantity.');
    END IF;

    SELECT * INTO v_product
    FROM public.shop_products
    WHERE id = (v_item ->> 'productId')::uuid
      AND shop_id = p_shop_id
    FOR UPDATE;

    IF NOT FOUND OR NOT v_product.is_available THEN
      RETURN jsonb_build_object('success', false, 'message', 'One of these products is no longer available.');
    END IF;

    IF NOT v_product.is_unlimited_stock AND COALESCE(v_product.stock, 0) < v_qty THEN
      RETURN jsonb_build_object('success', false, 'message', 'Not enough stock for ' || v_product.name || '.');
    END IF;

    v_total := v_total + (v_product.price_acoin * v_qty);
    v_product_ids := v_product_ids || v_product.id;
  END LOOP;

  IF v_total <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Cart is empty');
  END IF;

  v_fee := CEIL(v_total * v_fee_percent / 100.0);
  v_seller_net := v_total - v_fee;

  UPDATE public.profiles
  SET acoin = COALESCE(acoin, 0) - v_total
  WHERE id = v_buyer_id
    AND COALESCE(acoin, 0) >= v_total
  RETURNING acoin INTO v_balance;

  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Insufficient AfuPay balance');
  END IF;

  INSERT INTO public.shop_orders
    (buyer_id, seller_id, shop_id, total_acoin, escrowed_acoin, status, escrow_status, delivery_note)
  VALUES
    (v_buyer_id, v_shop.seller_id, p_shop_id, v_total, v_seller_net, 'paid', 'held',
     NULLIF(BTRIM(COALESCE(p_delivery_note, '')), ''))
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO v_product FROM public.shop_products
    WHERE id = (v_item ->> 'productId')::uuid AND shop_id = p_shop_id;

    INSERT INTO public.shop_order_items
      (order_id, product_id, quantity, unit_price_acoin, snapshot_name, snapshot_image)
    VALUES (
      v_order_id,
      v_product.id,
      (v_item ->> 'qty')::integer,
      v_product.price_acoin,
      v_product.name,
      v_product.images[1]
    );

    UPDATE public.shop_products
    SET sales_count = COALESCE(sales_count, 0) + (v_item ->> 'qty')::integer,
        stock = CASE WHEN is_unlimited_stock THEN stock
                     ELSE GREATEST(0, COALESCE(stock, 0) - (v_item ->> 'qty')::integer) END,
        updated_at = now()
    WHERE id = v_product.id;
  END LOOP;

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, metadata)
  VALUES (
    v_buyer_id,
    -v_total,
    'shop_purchase_escrow',
    jsonb_build_object(
      'order_id', v_order_id,
      'shop_id', p_shop_id,
      'note', 'Held in escrow until delivery confirmed'
    )
  );

  DELETE FROM public.shopping_cart
  WHERE user_id = v_buyer_id AND product_id = ANY(v_product_ids);

  INSERT INTO public.shop_order_messages (order_id, sender_id, message)
  VALUES (
    v_order_id,
    v_buyer_id,
    'Order placed for ' || jsonb_array_length(p_items) || ' item' ||
      CASE WHEN jsonb_array_length(p_items) > 1 THEN 's' ELSE '' END ||
      '. Payment of ' || v_total || ' AC is held in escrow. Seller will receive ' ||
      v_seller_net || ' AC upon delivery confirmation.'
  );

  RETURN jsonb_build_object(
    'success', true,
    'order_id', v_order_id,
    'total_acoin', v_total,
    'escrowed_acoin', v_seller_net,
    'new_balance', v_balance
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.shop_place_order(uuid, uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_place_order(uuid, uuid, jsonb, text) TO authenticated;

-- ── Shop: release escrow to the seller ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.shop_release_escrow(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_buyer_id uuid := auth.uid();
  v_order public.shop_orders%rowtype;
  v_now timestamptz := now();
BEGIN
  IF v_buyer_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'You must be signed in.');
  END IF;

  SELECT * INTO v_order FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found');
  END IF;
  IF v_order.buyer_id <> v_buyer_id THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized');
  END IF;
  IF v_order.escrow_status = 'released' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Funds already released');
  END IF;
  IF v_order.escrow_status = 'refunded' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order was refunded');
  END IF;
  IF v_order.escrow_status = 'disputed' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order is under dispute review');
  END IF;

  IF COALESCE(v_order.escrowed_acoin, 0) <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Invalid escrow amount');
  END IF;

  UPDATE public.profiles
  SET acoin = COALESCE(acoin, 0) + v_order.escrowed_acoin
  WHERE id = v_order.seller_id
    AND COALESCE(acoin, 0)::bigint + v_order.escrowed_acoin::bigint <= 2147483647;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Failed to credit seller. Please contact support');
  END IF;

  UPDATE public.shop_orders
  SET status = 'delivered',
      escrow_status = 'released',
      buyer_confirmed_at = v_now,
      updated_at = v_now
  WHERE id = p_order_id;

  UPDATE public.shops
  SET total_revenue_acoin = COALESCE(total_revenue_acoin, 0) + v_order.escrowed_acoin,
      updated_at = v_now
  WHERE id = v_order.shop_id;

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, metadata)
  VALUES (
    v_order.seller_id,
    v_order.escrowed_acoin,
    'shop_sale_released',
    jsonb_build_object(
      'order_id', p_order_id,
      'shop_id', v_order.shop_id,
      'note', 'Escrow released after buyer confirmed delivery'
    )
  );

  INSERT INTO public.shop_order_messages (order_id, sender_id, message)
  VALUES (
    p_order_id,
    v_buyer_id,
    '✅ Delivery confirmed. Funds have been released to the seller. Thank you for your purchase!'
  );

  RETURN jsonb_build_object('success', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.shop_release_escrow(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_release_escrow(uuid) TO authenticated;

-- ── Shop: refund the buyer ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.shop_refund_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_buyer_id uuid := auth.uid();
  v_order public.shop_orders%rowtype;
BEGIN
  IF v_buyer_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'You must be signed in.');
  END IF;

  SELECT * INTO v_order FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order not found');
  END IF;
  IF v_order.buyer_id <> v_buyer_id THEN
    RETURN jsonb_build_object('success', false, 'message', 'Unauthorized');
  END IF;
  IF v_order.escrow_status = 'released' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Funds already released');
  END IF;
  IF v_order.escrow_status = 'refunded' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Order already refunded');
  END IF;

  IF COALESCE(v_order.total_acoin, 0) <= 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Invalid refund amount');
  END IF;

  UPDATE public.profiles
  SET acoin = COALESCE(acoin, 0) + v_order.total_acoin
  WHERE id = v_buyer_id
    AND COALESCE(acoin, 0)::bigint + v_order.total_acoin::bigint <= 2147483647;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Buyer wallet balance limit reached');
  END IF;

  UPDATE public.shop_orders
  SET status = 'refunded',
      escrow_status = 'refunded',
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, metadata)
  VALUES (
    v_buyer_id,
    v_order.total_acoin,
    'shop_refund',
    jsonb_build_object('order_id', p_order_id, 'note', 'Order refunded')
  );

  INSERT INTO public.shop_order_messages (order_id, sender_id, message)
  VALUES (
    p_order_id,
    v_buyer_id,
    '💰 Refund of ' || v_order.total_acoin || ' AC has been processed to your account.'
  );

  RETURN jsonb_build_object('success', true, 'refunded', v_order.total_acoin);
END;
$function$;

REVOKE ALL ON FUNCTION public.shop_refund_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_refund_order(uuid) TO authenticated;

-- ── The wallet columns stop being client-writable ──────────────────────────
-- Until now `authenticated` held table-level UPDATE on profiles, so a signed-in
-- device could PATCH its own row with any `acoin`/`xp` value. Every legitimate
-- move now goes through the SECURITY DEFINER functions above (which run as the
-- owner and are unaffected by these grants).
REVOKE UPDATE, INSERT ON public.profiles FROM anon, authenticated;
GRANT UPDATE (
  id, display_name, handle, bio, is_private, show_online_status, show_read_receipts, last_seen,
  created_at, updated_at, is_verified, is_organization_verified, is_admin, ai_chat_id, current_grade,
  login_streak, last_login_date, profile_completion_rewarded, language, avatar_url, website_url,
  is_affiliate, is_business_mode, affiliated_business_id, affiliate_earnings, banner_url, phone_number,
  show_balance, country, business_category, hide_following_list, hide_followers_list,
  missed_earnings_total, hide_on_leaderboard, withdrawal_phone, withdrawal_network, date_of_birth,
  is_warned, warned_at, warned_by, warning_reason, is_banned, banned_at, banned_by, ban_reason,
  verification_source, github_url, portfolio_url, developer_tagline, available_for_hire, interests,
  tipping_enabled, gender, region, onboarding_completed, scheduled_deletion_at, account_deleted,
  follower_count, following_count, latitude, longitude, location_updated_at, location_privacy,
  show_last_seen, show_bio_publicly, message_privacy, reactions_privacy, hide_from_search,
  hide_posts_non_followers, allow_tagging, data_personalization, data_analytics, match_visible,
  is_support_staff, location_sharing_enabled, platinum_until, nameplate, staff_digital_id,
  favorite_track_id
) ON public.profiles TO authenticated;

GRANT INSERT (
  id, display_name, handle, bio, is_private, show_online_status, show_read_receipts, last_seen,
  created_at, updated_at, is_verified, is_organization_verified, is_admin, ai_chat_id, current_grade,
  login_streak, last_login_date, profile_completion_rewarded, language, avatar_url, website_url,
  is_affiliate, is_business_mode, affiliated_business_id, affiliate_earnings, banner_url, phone_number,
  show_balance, country, business_category, hide_following_list, hide_followers_list,
  missed_earnings_total, hide_on_leaderboard, withdrawal_phone, withdrawal_network, date_of_birth,
  is_warned, warned_at, warned_by, warning_reason, is_banned, banned_at, banned_by, ban_reason,
  verification_source, github_url, portfolio_url, developer_tagline, available_for_hire, interests,
  tipping_enabled, gender, region, onboarding_completed, scheduled_deletion_at, account_deleted,
  follower_count, following_count, latitude, longitude, location_updated_at, location_privacy,
  show_last_seen, show_bio_publicly, message_privacy, reactions_privacy, hide_from_search,
  hide_posts_non_followers, allow_tagging, data_personalization, data_analytics, match_visible,
  is_support_staff, location_sharing_enabled, platinum_until, nameplate, staff_digital_id,
  favorite_track_id
) ON public.profiles TO authenticated;

-- ── anon keeps no access to private bookkeeping tables ─────────────────────
-- These are server-only (RLS or not); the guest app never reads them, so the
-- blanket grant every new table inherits is removed.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'engagera_api_keys', 'oauth_access_tokens', 'oauth_auth_codes', 'oauth_refresh_tokens',
    'oauth_apps', 'oauth_consents', 'device_sessions', 'user_device_sessions', 'login_history',
    'push_devices', 'security_alerts', 'crash_logs', 'creator_withdrawals', 'withdrawal_requests',
    'seller_applications', 'developer_applications', 'developer_roles', 'user_roles',
    'referral_stats', 'referral_milestone_claims', 'legacy_ai_usage', 'xp_activity_log',
    'user_activity_log', 'user_activity_events', 'transaction_requests', 'money_requests',
    'acoin_legacy_credit_intents', 'acoin_legacy_debit_guard'
  ] LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_table
    ) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', v_table);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
