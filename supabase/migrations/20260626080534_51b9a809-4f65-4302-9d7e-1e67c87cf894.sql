ALTER TABLE public.products ADD COLUMN IF NOT EXISTS warranty text;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS note text;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS quantity int NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.purchase_from_balance_qty(p_user_id uuid, p_product_id uuid, p_qty int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.bot_users;
  v_product public.products;
  v_item public.stock_items;
  v_order public.orders;
  v_total numeric(12,2);
  v_avail int;
  v_new_balance numeric(12,2);
  v_payloads text[] := '{}';
  v_last_item uuid;
  i int;
BEGIN
  IF p_qty IS NULL OR p_qty < 1 THEN p_qty := 1; END IF;
  IF p_qty > 1000 THEN p_qty := 1000; END IF;

  SELECT * INTO v_user FROM public.bot_users WHERE id = p_user_id FOR UPDATE;
  IF v_user.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'user_not_found'); END IF;
  IF v_user.is_blocked THEN RETURN jsonb_build_object('ok', false, 'error', 'blocked'); END IF;

  SELECT * INTO v_product FROM public.products WHERE id = p_product_id AND is_active = true;
  IF v_product.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'product_unavailable'); END IF;

  v_total := v_product.price_usd * p_qty;
  IF v_user.balance_usd < v_total THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'price', v_total, 'balance', v_user.balance_usd);
  END IF;

  SELECT count(*) INTO v_avail FROM public.stock_items
    WHERE product_id = p_product_id AND status = 'available';
  IF v_avail < p_qty THEN
    RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock', 'available', v_avail);
  END IF;

  FOR i IN 1..p_qty LOOP
    v_item := public.claim_stock_item(p_product_id, p_user_id);
    IF v_item.id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock', 'available', i - 1);
    END IF;
    v_payloads := array_append(v_payloads, v_item.payload);
    v_last_item := v_item.id;
  END LOOP;

  v_new_balance := v_user.balance_usd - v_total;
  UPDATE public.bot_users SET balance_usd = v_new_balance WHERE id = p_user_id;

  INSERT INTO public.orders (user_id, product_id, product_title, amount_usd, quantity, status, payment_method, stock_item_id, delivered_payload)
  VALUES (p_user_id, p_product_id, v_product.title, v_total, p_qty, 'delivered', 'balance', v_last_item, array_to_string(v_payloads, E'\n'))
  RETURNING * INTO v_order;

  INSERT INTO public.wallet_transactions (user_id, type, amount_usd, balance_after, reference)
  VALUES (p_user_id, 'purchase', -v_total, v_new_balance, 'order:' || v_order.id);

  RETURN jsonb_build_object('ok', true, 'order_id', v_order.id, 'payload', array_to_string(v_payloads, E'\n'),
                            'balance', v_new_balance, 'title', v_product.title, 'quantity', p_qty);
END;
$$;

REVOKE ALL ON FUNCTION public.purchase_from_balance_qty(uuid, uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_from_balance_qty(uuid, uuid, int) TO service_role;

CREATE OR REPLACE FUNCTION public.fulfill_crypto_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_item public.stock_items;
  v_qty int;
  v_avail int;
  v_payloads text[] := '{}';
  v_last_item uuid;
  i int;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'order_not_found'); END IF;
  IF v_order.status = 'delivered' THEN
    RETURN jsonb_build_object('ok', true, 'already', true, 'payload', v_order.delivered_payload, 'title', v_order.product_title);
  END IF;

  v_qty := COALESCE(v_order.quantity, 1);
  IF v_qty < 1 THEN v_qty := 1; END IF;

  SELECT count(*) INTO v_avail FROM public.stock_items
    WHERE product_id = v_order.product_id AND status = 'available';
  IF v_avail < v_qty THEN
    UPDATE public.orders SET status = 'paid' WHERE id = p_order_id;
    RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock', 'title', v_order.product_title);
  END IF;

  FOR i IN 1..v_qty LOOP
    v_item := public.claim_stock_item(v_order.product_id, v_order.user_id);
    IF v_item.id IS NULL THEN
      UPDATE public.orders SET status = 'paid' WHERE id = p_order_id;
      RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock', 'title', v_order.product_title);
    END IF;
    v_payloads := array_append(v_payloads, v_item.payload);
    v_last_item := v_item.id;
  END LOOP;

  UPDATE public.orders
  SET status = 'delivered', stock_item_id = v_last_item, delivered_payload = array_to_string(v_payloads, E'\n')
  WHERE id = p_order_id;

  RETURN jsonb_build_object('ok', true, 'payload', array_to_string(v_payloads, E'\n'), 'title', v_order.product_title);
END;
$$;