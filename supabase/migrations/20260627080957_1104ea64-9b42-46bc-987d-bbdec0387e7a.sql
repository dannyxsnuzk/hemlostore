REVOKE EXECUTE ON FUNCTION public.reseller_purchase(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reseller_topup(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reseller_purchase(uuid, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.reseller_topup(uuid, numeric, text) TO service_role;