-- Public ownership details for a purchased username.
-- Purchased listings are inactive, so their price is not readable through the
-- username_listings SELECT policy. This function exposes only the fields the
-- public profile shows: the handle, when it was acquired, what was paid and
-- the marketplace it came from.

CREATE OR REPLACE FUNCTION public.get_username_ownership(p_handle text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_handle text := lower(trim(coalesce(p_handle, '')));
  v_owner uuid;
  v_acquired_at timestamptz;
  v_price integer;
  v_sold_at timestamptz;
BEGIN
  IF v_handle = '' THEN
    RETURN NULL;
  END IF;

  SELECT owned.owner_id, owned.acquired_at
  INTO v_owner, v_acquired_at
  FROM public.owned_usernames owned
  WHERE lower(owned.handle) = v_handle;

  IF v_owner IS NULL THEN
    RETURN NULL;
  END IF;

  -- The completed marketplace sale for this handle, excluding the owner's own
  -- listing (a seller listing a handle they already hold).
  SELECT coalesce(nullif(sale.current_bid, 0), sale.price), sale.created_at
  INTO v_price, v_sold_at
  FROM public.username_listings sale
  WHERE lower(sale.username) = v_handle
    AND sale.is_active = false
    AND sale.seller_id <> v_owner
    AND (sale.is_auction = false OR sale.current_bidder_id = v_owner)
  ORDER BY sale.created_at DESC
  LIMIT 1;

  -- Fall back to the buyer's wallet record when no sale row survives.
  IF v_price IS NULL THEN
    SELECT -tx.amount, tx.created_at
    INTO v_price, v_sold_at
    FROM public.acoin_transactions tx
    WHERE tx.user_id = v_owner
      AND tx.transaction_type = 'marketplace_purchase'
      AND tx.metadata ->> 'item_type' = 'username'
      AND lower(tx.metadata ->> 'username') = v_handle
    ORDER BY tx.created_at DESC
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'handle', v_handle,
    'purchased_at', coalesce(v_sold_at, v_acquired_at),
    'price', v_price,
    'source', 'Afu Usernames'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_username_ownership(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_username_ownership(text) TO anon, authenticated;
