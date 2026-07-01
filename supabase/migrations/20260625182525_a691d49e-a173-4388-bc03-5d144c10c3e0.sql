
REVOKE ALL ON FUNCTION public.claim_stock_item(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.purchase_from_balance(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfill_crypto_order(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.credit_balance(uuid, numeric, public.tx_type, text) FROM PUBLIC, anon, authenticated;
