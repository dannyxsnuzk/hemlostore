
-- ===== Roles =====
CREATE TYPE public.app_role AS ENUM ('admin');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

CREATE POLICY "Admins can view roles" ON public.user_roles
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Bootstrap: grant admin to the first user who claims it when no admin exists yet.
CREATE OR REPLACE FUNCTION public.claim_first_admin(_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM public.user_roles WHERE role = 'admin';
  IF v_count > 0 THEN
    RETURN public.has_role(_user_id, 'admin');
  END IF;
  INSERT INTO public.user_roles (user_id, role) VALUES (_user_id, 'admin')
  ON CONFLICT (user_id, role) DO NOTHING;
  RETURN true;
END;
$$;

-- ===== Enums =====
CREATE TYPE public.product_type AS ENUM ('account','key','code','subscription');
CREATE TYPE public.stock_status AS ENUM ('available','reserved','sold');
CREATE TYPE public.order_status AS ENUM ('pending','paid','delivered','cancelled');
CREATE TYPE public.payment_kind AS ENUM ('topup','order');
CREATE TYPE public.payment_status AS ENUM ('pending','paid','expired','cancelled');
CREATE TYPE public.tx_type AS ENUM ('topup','purchase','admin_adjust','refund');

-- ===== updated_at helper =====
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ===== Categories =====
CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  sort_order int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT ALL ON public.categories TO service_role;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage categories" ON public.categories
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ===== Products =====
CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text,
  price_usd numeric(12,2) NOT NULL CHECK (price_usd >= 0),
  product_type public.product_type NOT NULL DEFAULT 'key',
  subscription_days int,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO authenticated;
GRANT ALL ON public.products TO service_role;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage products" ON public.products
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER trg_products_updated BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ===== Bot users =====
CREATE TABLE public.bot_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id bigint NOT NULL UNIQUE,
  username text,
  first_name text,
  balance_usd numeric(12,2) NOT NULL DEFAULT 0 CHECK (balance_usd >= 0),
  is_blocked boolean NOT NULL DEFAULT false,
  state jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bot_users TO authenticated;
GRANT ALL ON public.bot_users TO service_role;
ALTER TABLE public.bot_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage bot users" ON public.bot_users
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER trg_bot_users_updated BEFORE UPDATE ON public.bot_users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ===== Stock items =====
CREATE TABLE public.stock_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  payload text NOT NULL,
  status public.stock_status NOT NULL DEFAULT 'available',
  buyer_id uuid REFERENCES public.bot_users(id) ON DELETE SET NULL,
  sold_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_stock_items_product_status ON public.stock_items (product_id, status);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_items TO authenticated;
GRANT ALL ON public.stock_items TO service_role;
ALTER TABLE public.stock_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage stock" ON public.stock_items
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ===== Orders =====
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.bot_users(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_title text NOT NULL,
  amount_usd numeric(12,2) NOT NULL,
  status public.order_status NOT NULL DEFAULT 'pending',
  payment_method text,
  stock_item_id uuid REFERENCES public.stock_items(id) ON DELETE SET NULL,
  delivered_payload text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_orders_user ON public.orders (user_id);
CREATE INDEX idx_orders_status ON public.orders (status);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO authenticated;
GRANT ALL ON public.orders TO service_role;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage orders" ON public.orders
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER trg_orders_updated BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ===== Wallet transactions =====
CREATE TABLE public.wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.bot_users(id) ON DELETE CASCADE,
  type public.tx_type NOT NULL,
  amount_usd numeric(12,2) NOT NULL,
  balance_after numeric(12,2) NOT NULL,
  reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_wallet_tx_user ON public.wallet_transactions (user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wallet_transactions TO authenticated;
GRANT ALL ON public.wallet_transactions TO service_role;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins view transactions" ON public.wallet_transactions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ===== Payments =====
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'binance_pay',
  merchant_trade_no text NOT NULL UNIQUE,
  provider_order_id text,
  kind public.payment_kind NOT NULL,
  user_id uuid NOT NULL REFERENCES public.bot_users(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  amount_usd numeric(12,2) NOT NULL,
  asset text,
  status public.payment_status NOT NULL DEFAULT 'pending',
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_payments_user ON public.payments (user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payments TO authenticated;
GRANT ALL ON public.payments TO service_role;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins view payments" ON public.payments
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER trg_payments_updated BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ===== Atomic stock claim =====
CREATE OR REPLACE FUNCTION public.claim_stock_item(p_product_id uuid, p_buyer_id uuid)
RETURNS public.stock_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.stock_items;
BEGIN
  SELECT * INTO v_item
  FROM public.stock_items
  WHERE product_id = p_product_id AND status = 'available'
  ORDER BY created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_item.id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.stock_items
  SET status = 'sold', buyer_id = p_buyer_id, sold_at = now()
  WHERE id = v_item.id
  RETURNING * INTO v_item;

  RETURN v_item;
END;
$$;

-- ===== Purchase from balance =====
CREATE OR REPLACE FUNCTION public.purchase_from_balance(p_user_id uuid, p_product_id uuid)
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
  v_new_balance numeric(12,2);
BEGIN
  SELECT * INTO v_user FROM public.bot_users WHERE id = p_user_id FOR UPDATE;
  IF v_user.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'user_not_found'); END IF;
  IF v_user.is_blocked THEN RETURN jsonb_build_object('ok', false, 'error', 'blocked'); END IF;

  SELECT * INTO v_product FROM public.products WHERE id = p_product_id AND is_active = true;
  IF v_product.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'product_unavailable'); END IF;

  IF v_user.balance_usd < v_product.price_usd THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_balance', 'price', v_product.price_usd, 'balance', v_user.balance_usd);
  END IF;

  v_item := public.claim_stock_item(p_product_id, p_user_id);
  IF v_item.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock');
  END IF;

  v_new_balance := v_user.balance_usd - v_product.price_usd;
  UPDATE public.bot_users SET balance_usd = v_new_balance WHERE id = p_user_id;

  INSERT INTO public.orders (user_id, product_id, product_title, amount_usd, status, payment_method, stock_item_id, delivered_payload)
  VALUES (p_user_id, p_product_id, v_product.title, v_product.price_usd, 'delivered', 'balance', v_item.id, v_item.payload)
  RETURNING * INTO v_order;

  INSERT INTO public.wallet_transactions (user_id, type, amount_usd, balance_after, reference)
  VALUES (p_user_id, 'purchase', -v_product.price_usd, v_new_balance, 'order:' || v_order.id);

  RETURN jsonb_build_object('ok', true, 'order_id', v_order.id, 'payload', v_item.payload, 'balance', v_new_balance, 'title', v_product.title);
END;
$$;

-- ===== Fulfill a paid crypto order =====
CREATE OR REPLACE FUNCTION public.fulfill_crypto_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_item public.stock_items;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'order_not_found'); END IF;
  IF v_order.status = 'delivered' THEN
    RETURN jsonb_build_object('ok', true, 'already', true, 'payload', v_order.delivered_payload, 'title', v_order.product_title);
  END IF;

  v_item := public.claim_stock_item(v_order.product_id, v_order.user_id);
  IF v_item.id IS NULL THEN
    UPDATE public.orders SET status = 'paid' WHERE id = p_order_id;
    RETURN jsonb_build_object('ok', false, 'error', 'out_of_stock', 'title', v_order.product_title);
  END IF;

  UPDATE public.orders
  SET status = 'delivered', stock_item_id = v_item.id, delivered_payload = v_item.payload
  WHERE id = p_order_id;

  RETURN jsonb_build_object('ok', true, 'payload', v_item.payload, 'title', v_order.product_title);
END;
$$;

-- ===== Credit balance (top-ups, admin adjustments, refunds) =====
CREATE OR REPLACE FUNCTION public.credit_balance(p_user_id uuid, p_amount numeric, p_type public.tx_type, p_reference text)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new numeric(12,2);
BEGIN
  UPDATE public.bot_users
  SET balance_usd = GREATEST(balance_usd + p_amount, 0)
  WHERE id = p_user_id
  RETURNING balance_usd INTO v_new;

  IF v_new IS NULL THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;

  INSERT INTO public.wallet_transactions (user_id, type, amount_usd, balance_after, reference)
  VALUES (p_user_id, p_type, p_amount, v_new, p_reference);

  RETURN v_new;
END;
$$;
