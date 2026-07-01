DROP FUNCTION IF EXISTS public.reseller_purchase(uuid, uuid, integer);
DROP FUNCTION IF EXISTS public.reseller_topup(uuid, numeric);
DROP TABLE IF EXISTS public.reseller_transactions CASCADE;
DROP TABLE IF EXISTS public.reseller_orders CASCADE;
DROP TABLE IF EXISTS public.resellers CASCADE;