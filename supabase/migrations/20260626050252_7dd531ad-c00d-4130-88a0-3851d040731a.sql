-- Multi-method payments support
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS method text,
  ADD COLUMN IF NOT EXISTS asset_amount numeric(24,8);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS method text;

-- Backfill existing rows to the original TRC20 flow
UPDATE public.payments SET method = 'usdt_trc20' WHERE method IS NULL AND provider = 'tron';

-- Seed per-method settings (idempotent). Migrate existing TRC20 address.
INSERT INTO public.bot_settings (key, value)
SELECT 'pay_trc20_address', value FROM public.bot_settings WHERE key = 'crypto_deposit_address'
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.bot_settings (key, value) VALUES
  ('pay_bep20_address', ''),
  ('pay_ton_address', ''),
  ('pay_ltc_address', ''),
  ('pay_enabled_methods', 'usdt_trc20')
ON CONFLICT (key) DO NOTHING;