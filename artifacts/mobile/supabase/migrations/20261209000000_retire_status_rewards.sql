-- Retire status-reward purchases while preserving Prestige rankings and ACoin history.
DROP FUNCTION IF EXISTS public.purchase_status_good(uuid, text, text, text, integer, text);
DROP TABLE IF EXISTS public.status_goods_purchases;
