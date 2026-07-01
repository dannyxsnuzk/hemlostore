
CREATE TABLE public.resellers (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  api_key_hash text NOT NULL UNIQUE,
  api_key_prefix text NOT NULL,
  balance_usd numeric(12,2) NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.resellers TO service_role;
ALTER TABLE public.resellers ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.reseller_orders (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE CASCADE,
  product_id uuid,
  product_title text NOT NULL,
  quantity int NOT NULL DEFAULT 1,
  amount_usd numeric(12,2) NOT NULL,
  status text NOT NULL DEFAULT 'delivered',
  delivered_payload text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.reseller_orders TO service_role;
ALTER TABLE public.reseller_orders ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.reseller_transactions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  reseller_id uuid NOT NULL REFERENCES public.resellers(id) ON DELETE CASCADE,
  type tx_type NOT NULL,
  amount_usd numeric(12,2) NOT NULL,
  balance_after numeric(12,2) NOT NULL,
  reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.reseller_transactions TO service_role;
ALTER TABLE public.reseller_transactions ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER set_resellers_updated_at BEFORE UPDATE ON public.resellers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.reseller_topup(p_reseller_id uuid, p_amount numeric, p_reference text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_new numeric(12,2);
BEGIN
  UPDATE public.resellers
  SET balance_usd = GREATEST(balance_usd + p_amount, 0)
  WHERE id = p_reseller_id
  RETURNING balance_usd INTO v_new;

  IF v_new IS NULL THEN
    RAISE EXCEPTION 'reseller_not_found';
  END IF;

  INSERT INTO public.reseller_transactions (reseller_id, type, amount_usd, balance_after, reference)
  VALUES (p_reseller_id, CASE WHEN p_amount >= 0 THEN 'topup'::tx_type ELSE 'admin_adjust'::tx_type END, p_amount, v_new, p_reference);

  RETURN v_new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reseller_purchase(p_reseller_id uuid, p_product_id uuid, p_qty integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_reseller public.resellers;
  v_product public.products;
  v_item public.stock_items;
  v_order public.reseller_orders;
  v_total numeric(12,2);
  v_avail int;
  v_new_balance numeric(12,2);
  v_payloads text[] := '{}';
  i int;
BEGIN
  IF p_qty IS NULL OR p_qty < 1 THEN p_qty := 1; END IF;
  IF p_qty > 1000 THEN p_qty := 1000; END IF;

  SELECT * INTO v_reseller FROM public.resellers WHERE id = p_reseller_id FOR UPDATE;
  IF v_reseller.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'reseller_not_found'); END IF;
  IF NOT v_reseller.is_active THEN RETURN jsonb_build_object('ok', false, 'error', 'reseller_disabled'); END IF;

  SELECT * INTO v_product FROM public.products WHERE id = p_product_id AND is_active = true;
  IF v_product.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'product_unavailable'); END IF;

  v_total := v_product.price_usd * p_qty;
  IF v_reseller.balance_usd < v_total THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'price', v_total, 'balance', v_reseller.balance_usd);
  END IF;

  SELECT count(*) INTO v_avail FROM public.stock_items
    WHERE product_id = p_product_id AND status = 'available';
  IF v_avail < p_qty THEN
    RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock', 'available', v_avail);
  END IF;

  FOR i IN 1..p_qty LOOP
    v_item := public.claim_stock_item(p_product_id, NULL);
    IF v_item.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock', 'available', i - 1);
    END IF;
    v_payloads := array_append(v_payloads, v_item.payload);
  END LOOP;

  v_new_balance := v_reseller.balance_usd - v_total;
  UPDATE public.resellers SET balance_usd = v_new_balance WHERE id = p_reseller_id;

  INSERT INTO public.reseller_orders (reseller_id, product_id, product_title, quantity, amount_usd, status, delivered_payload)
  VALUES (p_reseller_id, p_product_id, v_product.title, p_qty, v_total, 'delivered', array_to_string(v_payloads, E'\n'))
  RETURNING * INTO v_order;

  INSERT INTO public.reseller_transactions (reseller_id, type, amount_usd, balance_after, reference)
  VALUES (p_reseller_id, 'purchase', -v_total, v_new_balance, 'order:' || v_order.id);

  RETURN jsonb_build_object('ok', true, 'order_id', v_order.id, 'payload', array_to_string(v_payloads, E'\n'),
                            'links', to_jsonb(v_payloads), 'balance', v_new_balance, 'title', v_product.title, 'quantity', p_qty);
END;
$function$;
