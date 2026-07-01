-- 1) Manual delivery flags on products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS manual_delivery boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS manual_stock integer NOT NULL DEFAULT 0;

-- 2) Buy a manual-delivery product from wallet balance.
--    Charges immediately, decrements manual stock, creates a "paid" order
--    that waits for the admin to deliver content by hand.
CREATE OR REPLACE FUNCTION public.purchase_manual_from_balance(p_user_id uuid, p_product_id uuid, p_qty integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.bot_users;
  v_product public.products;
  v_order public.orders;
  v_total numeric(12,2);
  v_new_balance numeric(12,2);
BEGIN
  IF p_qty IS NULL OR p_qty < 1 THEN p_qty := 1; END IF;
  IF p_qty > 1000 THEN p_qty := 1000; END IF;

  SELECT * INTO v_user FROM public.bot_users WHERE id = p_user_id FOR UPDATE;
  IF v_user.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'user_not_found'); END IF;
  IF v_user.is_blocked THEN RETURN jsonb_build_object('ok', false, 'error', 'blocked'); END IF;

  SELECT * INTO v_product FROM public.products
    WHERE id = p_product_id AND is_active = true AND manual_delivery = true FOR UPDATE;
  IF v_product.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'product_unavailable'); END IF;

  v_total := v_product.price_usd * p_qty;
  IF v_user.balance_usd < v_total THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'price', v_total, 'balance', v_user.balance_usd);
  END IF;

  IF v_product.manual_stock < p_qty THEN
    RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock', 'available', v_product.manual_stock);
  END IF;

  UPDATE public.products SET manual_stock = manual_stock - p_qty WHERE id = p_product_id;

  v_new_balance := v_user.balance_usd - v_total;
  UPDATE public.bot_users SET balance_usd = v_new_balance WHERE id = p_user_id;

  INSERT INTO public.orders (user_id, product_id, product_title, amount_usd, quantity, status, payment_method)
  VALUES (p_user_id, p_product_id, v_product.title, v_total, p_qty, 'paid', 'balance')
  RETURNING * INTO v_order;

  INSERT INTO public.wallet_transactions (user_id, type, amount_usd, balance_after, reference)
  VALUES (p_user_id, 'purchase', -v_total, v_new_balance, 'order:' || v_order.id);

  RETURN jsonb_build_object('ok', true, 'order_id', v_order.id, 'balance', v_new_balance,
                            'title', v_product.title, 'quantity', p_qty);
END;
$$;

-- 3) When a crypto invoice for a manual product is paid, mark the order paid
--    (awaiting manual delivery) and decrement manual stock once.
CREATE OR REPLACE FUNCTION public.reserve_manual_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_product public.products;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'order_not_found'); END IF;
  IF v_order.status = 'delivered' THEN
    RETURN jsonb_build_object('ok', true, 'already', true, 'title', v_order.product_title);
  END IF;

  SELECT * INTO v_product FROM public.products WHERE id = v_order.product_id;
  IF v_product.id IS NULL OR v_product.manual_delivery = false THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_manual');
  END IF;

  IF v_order.status <> 'paid' THEN
    UPDATE public.products
      SET manual_stock = GREATEST(manual_stock - COALESCE(v_order.quantity, 1), 0)
      WHERE id = v_product.id;
    UPDATE public.orders SET status = 'paid' WHERE id = p_order_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'title', v_order.product_title, 'quantity', COALESCE(v_order.quantity, 1));
END;
$$;

-- 4) Admin marks a manual order delivered with the content to send.
CREATE OR REPLACE FUNCTION public.fulfill_manual_order(p_order_id uuid, p_payload text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'order_not_found'); END IF;
  IF v_order.status = 'delivered' THEN RETURN jsonb_build_object('ok', false, 'error', 'already_delivered'); END IF;

  UPDATE public.orders SET status = 'delivered', delivered_payload = p_payload WHERE id = p_order_id;
  RETURN jsonb_build_object('ok', true, 'title', v_order.product_title, 'user_id', v_order.user_id,
                            'quantity', COALESCE(v_order.quantity, 1));
END;
$$;

-- Lock down: only the trusted server (service role) may run these.
REVOKE ALL ON FUNCTION public.purchase_manual_from_balance(uuid, uuid, integer) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_manual_order(uuid) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.fulfill_manual_order(uuid, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_manual_from_balance(uuid, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_manual_order(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fulfill_manual_order(uuid, text) TO service_role;