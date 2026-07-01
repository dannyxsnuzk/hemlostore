
REVOKE EXECUTE ON FUNCTION public.reseller_purchase(uuid, uuid, integer) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reseller_topup(uuid, numeric, text) FROM public, anon, authenticated;
