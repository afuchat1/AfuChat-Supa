BEGIN;

-- ── Avatar Studio ───────────────────────────────────────────────────────────
-- Premium collectible 3D figurine avatars. A catalog of characters and
-- clothing, per-user ownership, and exactly one equipped loadout per profile.
--
-- Every purchase debits ACoin inside one locked, server-side transaction: the
-- device never computes or writes a balance, and a client cannot insert its own
-- ownership rows. The equipped character is readable by everyone (it is a
-- status symbol shown on the profile), ownership stays private.

-- ── Catalogs ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.avatar_characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  status_label text NOT NULL,
  status_rank integer NOT NULL DEFAULT 1,
  rarity text NOT NULL DEFAULT 'rare'
    CHECK (rarity IN ('rare', 'epic', 'legendary', 'mythic')),
  price_acoin integer NOT NULL CHECK (price_acoin >= 0),
  -- { skin, hair, suit, accent, metal } — drives the figurine render
  palette jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.avatar_wearables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  slot text NOT NULL CHECK (slot IN ('head', 'outfit', 'accessory')),
  -- Presentation: which figurine shape this item draws.
  style text NOT NULL DEFAULT 'cap',
  rarity text NOT NULL DEFAULT 'rare'
    CHECK (rarity IN ('rare', 'epic', 'legendary', 'mythic')),
  price_acoin integer NOT NULL CHECK (price_acoin >= 0),
  -- { primary, secondary, metal } — drives the garment render
  palette jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_avatar_characters (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES public.avatar_characters(id) ON DELETE CASCADE,
  acquired_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, character_id)
);

CREATE TABLE IF NOT EXISTS public.user_avatar_wearables (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  wearable_id uuid NOT NULL REFERENCES public.avatar_wearables(id) ON DELETE CASCADE,
  acquired_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, wearable_id)
);

CREATE TABLE IF NOT EXISTS public.user_avatar_loadout (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  character_id uuid REFERENCES public.avatar_characters(id) ON DELETE SET NULL,
  head_id uuid REFERENCES public.avatar_wearables(id) ON DELETE SET NULL,
  outfit_id uuid REFERENCES public.avatar_wearables(id) ON DELETE SET NULL,
  accessory_id uuid REFERENCES public.avatar_wearables(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS avatar_wearables_slot_idx
  ON public.avatar_wearables (slot, sort_order);

-- ── Row level security ──────────────────────────────────────────────────────
ALTER TABLE public.avatar_characters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.avatar_wearables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_avatar_characters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_avatar_wearables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_avatar_loadout ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Avatar character catalog is public" ON public.avatar_characters;
CREATE POLICY "Avatar character catalog is public"
  ON public.avatar_characters FOR SELECT USING (true);

DROP POLICY IF EXISTS "Avatar wearable catalog is public" ON public.avatar_wearables;
CREATE POLICY "Avatar wearable catalog is public"
  ON public.avatar_wearables FOR SELECT USING (true);

DROP POLICY IF EXISTS "Owners read their characters" ON public.user_avatar_characters;
CREATE POLICY "Owners read their characters"
  ON public.user_avatar_characters FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Owners read their wearables" ON public.user_avatar_wearables;
CREATE POLICY "Owners read their wearables"
  ON public.user_avatar_wearables FOR SELECT
  USING (auth.uid() = user_id);

-- The equipped character is the public status symbol; anyone signed in may read
-- it so profiles can show it.
DROP POLICY IF EXISTS "Avatar loadouts are readable" ON public.user_avatar_loadout;
CREATE POLICY "Avatar loadouts are readable"
  ON public.user_avatar_loadout FOR SELECT USING (true);

-- Writes happen only through the SECURITY DEFINER functions below.
REVOKE INSERT, UPDATE, DELETE ON public.avatar_characters FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.avatar_wearables FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.user_avatar_characters FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.user_avatar_wearables FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.user_avatar_loadout FROM anon, authenticated;

GRANT SELECT ON public.avatar_characters TO anon, authenticated;
GRANT SELECT ON public.avatar_wearables TO anon, authenticated;
GRANT SELECT ON public.user_avatar_characters TO authenticated;
GRANT SELECT ON public.user_avatar_wearables TO authenticated;
GRANT SELECT ON public.user_avatar_loadout TO authenticated;

-- ── Purchase a character ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.purchase_avatar_character(p_character_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_price integer;
  v_name text;
  v_balance integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in to buy an avatar.');
  END IF;

  SELECT c.price_acoin, c.name INTO v_price, v_name
  FROM public.avatar_characters AS c
  WHERE c.id = p_character_id AND c.is_active;

  IF v_price IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'This avatar is not available.');
  END IF;

  -- Lock the wallet row first so concurrent purchases cannot overdraw it.
  SELECT COALESCE(p.acoin, 0) INTO v_balance
  FROM public.profiles AS p
  WHERE p.id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Wallet not found.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_avatar_characters
    WHERE user_id = v_user_id AND character_id = p_character_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'You already own this avatar.');
  END IF;

  IF v_balance < v_price THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not enough ACoin to buy this avatar.');
  END IF;

  UPDATE public.profiles
  SET acoin = v_balance - v_price
  WHERE id = v_user_id;

  INSERT INTO public.user_avatar_characters (user_id, character_id)
  VALUES (v_user_id, p_character_id)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, metadata)
  VALUES (
    v_user_id,
    -v_price,
    'avatar_character_purchase',
    jsonb_build_object('character_id', p_character_id, 'name', v_name)
  );

  -- First character bought becomes the equipped one; a later purchase never
  -- replaces what the user already chose to wear.
  INSERT INTO public.user_avatar_loadout (user_id, character_id)
  VALUES (v_user_id, p_character_id)
  ON CONFLICT (user_id) DO UPDATE
    SET character_id = COALESCE(public.user_avatar_loadout.character_id, EXCLUDED.character_id),
        updated_at = now();

  RETURN jsonb_build_object(
    'success', true,
    'balance', v_balance - v_price,
    'character_id', p_character_id
  );
END;
$function$;

-- ── Purchase a clothing item ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.purchase_avatar_wearable(p_wearable_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_price integer;
  v_name text;
  v_balance integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in to buy clothing.');
  END IF;

  SELECT w.price_acoin, w.name INTO v_price, v_name
  FROM public.avatar_wearables AS w
  WHERE w.id = p_wearable_id AND w.is_active;

  IF v_price IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'This item is not available.');
  END IF;

  SELECT COALESCE(p.acoin, 0) INTO v_balance
  FROM public.profiles AS p
  WHERE p.id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Wallet not found.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_avatar_wearables
    WHERE user_id = v_user_id AND wearable_id = p_wearable_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'You already own this item.');
  END IF;

  IF v_balance < v_price THEN
    RETURN jsonb_build_object('success', false, 'message', 'Not enough ACoin to buy this item.');
  END IF;

  UPDATE public.profiles
  SET acoin = v_balance - v_price
  WHERE id = v_user_id;

  INSERT INTO public.user_avatar_wearables (user_id, wearable_id)
  VALUES (v_user_id, p_wearable_id)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, metadata)
  VALUES (
    v_user_id,
    -v_price,
    'avatar_wearable_purchase',
    jsonb_build_object('wearable_id', p_wearable_id, 'name', v_name)
  );

  RETURN jsonb_build_object(
    'success', true,
    'balance', v_balance - v_price,
    'wearable_id', p_wearable_id
  );
END;
$function$;

-- ── Equip a character ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.equip_avatar_character(p_character_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in to wear an avatar.');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_avatar_characters
    WHERE user_id = v_user_id AND character_id = p_character_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'You do not own this avatar.');
  END IF;

  INSERT INTO public.user_avatar_loadout (user_id, character_id)
  VALUES (v_user_id, p_character_id)
  ON CONFLICT (user_id) DO UPDATE
    SET character_id = EXCLUDED.character_id,
        updated_at = now();

  RETURN jsonb_build_object('success', true, 'character_id', p_character_id);
END;
$function$;

-- ── Equip / remove one clothing item ────────────────────────────────────────
-- Passing the item that is already worn removes it, so one control both dresses
-- and undresses the figurine.
CREATE OR REPLACE FUNCTION public.equip_avatar_wearable(p_wearable_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_slot text;
  v_worn uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sign in to dress your avatar.');
  END IF;

  SELECT w.slot INTO v_slot
  FROM public.avatar_wearables AS w
  WHERE w.id = p_wearable_id AND w.is_active;

  IF v_slot IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'This item is not available.');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_avatar_wearables
    WHERE user_id = v_user_id AND wearable_id = p_wearable_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'message', 'You do not own this item.');
  END IF;

  INSERT INTO public.user_avatar_loadout (user_id)
  VALUES (v_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT CASE v_slot
           WHEN 'head' THEN head_id
           WHEN 'outfit' THEN outfit_id
           ELSE accessory_id
         END
  INTO v_worn
  FROM public.user_avatar_loadout
  WHERE user_id = v_user_id
  FOR UPDATE;

  IF v_worn = p_wearable_id THEN
    UPDATE public.user_avatar_loadout
    SET head_id = CASE WHEN v_slot = 'head' THEN NULL ELSE head_id END,
        outfit_id = CASE WHEN v_slot = 'outfit' THEN NULL ELSE outfit_id END,
        accessory_id = CASE WHEN v_slot = 'accessory' THEN NULL ELSE accessory_id END,
        updated_at = now()
    WHERE user_id = v_user_id;

    RETURN jsonb_build_object('success', true, 'equipped', false, 'slot', v_slot);
  END IF;

  UPDATE public.user_avatar_loadout
  SET head_id = CASE WHEN v_slot = 'head' THEN p_wearable_id ELSE head_id END,
      outfit_id = CASE WHEN v_slot = 'outfit' THEN p_wearable_id ELSE outfit_id END,
      accessory_id = CASE WHEN v_slot = 'accessory' THEN p_wearable_id ELSE accessory_id END,
      updated_at = now()
  WHERE user_id = v_user_id;

  RETURN jsonb_build_object('success', true, 'equipped', true, 'slot', v_slot);
END;
$function$;

REVOKE ALL ON FUNCTION public.purchase_avatar_character(uuid) FROM public;
REVOKE ALL ON FUNCTION public.purchase_avatar_wearable(uuid) FROM public;
REVOKE ALL ON FUNCTION public.equip_avatar_character(uuid) FROM public;
REVOKE ALL ON FUNCTION public.equip_avatar_wearable(uuid) FROM public;

GRANT EXECUTE ON FUNCTION public.purchase_avatar_character(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_avatar_wearable(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.equip_avatar_character(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.equip_avatar_wearable(uuid) TO authenticated;

-- ── Catalog seed ────────────────────────────────────────────────────────────
INSERT INTO public.avatar_characters
  (slug, name, status_label, status_rank, rarity, price_acoin, palette, sort_order)
VALUES
  ('kofi', 'Kofi', 'Starter', 1, 'rare', 600,
   '{"skin":"#8C5A3C","hair":"#17171E","suit":"#2A2A35","accent":"#3934A3","metal":"#B9BDC7"}'::jsonb, 10),
  ('nova', 'Nova', 'Rising', 2, 'rare', 1500,
   '{"skin":"#B57B57","hair":"#3B2314","suit":"#3934A3","accent":"#8B86FF","metal":"#C7CBD3"}'::jsonb, 20),
  ('kairo', 'Kairo', 'Established', 3, 'epic', 4000,
   '{"skin":"#6F4429","hair":"#0F0F14","suit":"#1F2937","accent":"#22D3EE","metal":"#D7DBE2"}'::jsonb, 30),
  ('sable', 'Sable', 'Elite', 4, 'epic', 9000,
   '{"skin":"#4A2C1A","hair":"#0B0B10","suit":"#141420","accent":"#A78BFA","metal":"#E2E6ED"}'::jsonb, 40),
  ('aurum', 'Aurum', 'Mogul', 5, 'legendary', 20000,
   '{"skin":"#A9714B","hair":"#241610","suit":"#2B2410","accent":"#F5D46A","metal":"#F5D46A"}'::jsonb, 50),
  ('obsidian', 'Obsidian', 'Tycoon', 6, 'mythic', 45000,
   '{"skin":"#3B2417","hair":"#08080C","suit":"#0B0B12","accent":"#7C6BFF","metal":"#C9A227"}'::jsonb, 60)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.avatar_wearables
  (slug, name, slot, style, rarity, price_acoin, palette, sort_order)
VALUES
  ('snapback', 'Snapback', 'head', 'cap', 'rare', 400,
   '{"primary":"#1F2937","secondary":"#3934A3","metal":"#9CA3AF"}'::jsonb, 10),
  ('halo-visor', 'Halo Visor', 'head', 'visor', 'epic', 3200,
   '{"primary":"#0EA5E9","secondary":"#E0F2FE","metal":"#94A3B8"}'::jsonb, 20),
  ('crown-of-afu', 'Crown of Afu', 'head', 'crown', 'legendary', 12000,
   '{"primary":"#C9A227","secondary":"#FFF3C4","metal":"#F5D46A"}'::jsonb, 30),
  ('street-set', 'Street Set', 'outfit', 'street', 'rare', 700,
   '{"primary":"#3934A3","secondary":"#EDEBFF","metal":"#9CA3AF"}'::jsonb, 10),
  ('tailored-suit', 'Tailored Suit', 'outfit', 'suit', 'epic', 4200,
   '{"primary":"#1F2937","secondary":"#F3F4F6","metal":"#C9A227"}'::jsonb, 20),
  ('royal-robe', 'Royal Robe', 'outfit', 'robe', 'legendary', 15000,
   '{"primary":"#6D28D9","secondary":"#F5D46A","metal":"#F5D46A"}'::jsonb, 30),
  ('gold-chain', 'Gold Chain', 'accessory', 'chain', 'rare', 500,
   '{"primary":"#C9A227","secondary":"#FFF3C4","metal":"#F5D46A"}'::jsonb, 10),
  ('neon-shades', 'Neon Shades', 'accessory', 'shades', 'epic', 2200,
   '{"primary":"#0F172A","secondary":"#22D3EE","metal":"#94A3B8"}'::jsonb, 20),
  ('diamond-chain', 'Diamond Chain', 'accessory', 'chain', 'legendary', 9000,
   '{"primary":"#E0F2FE","secondary":"#FFFFFF","metal":"#BAE6FD"}'::jsonb, 30)
ON CONFLICT (slug) DO NOTHING;

COMMIT;
