-- Ledger of incoming Binance USDT deposits (auto-verification + admin visibility)
CREATE TABLE public.binance_deposits (
  tx_id text PRIMARY KEY,
  amount numeric(20,8) NOT NULL,
  coin text NOT NULL DEFAULT 'USDT',
  network text,
  matched_payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.binance_deposits TO authenticated;
GRANT ALL ON public.binance_deposits TO service_role;

ALTER TABLE public.binance_deposits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view deposits"
ON public.binance_deposits FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

-- Auto-verify polling via pg_cron + pg_net
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

DO $$
DECLARE
  v_secret text := encode(gen_random_bytes(24), 'hex');
  v_url text := 'https://project--aa1546d5-bb6a-43dc-9bbc-944e56eb4199-dev.lovable.app/api/public/binance/poll';
BEGIN
  DELETE FROM public.bot_settings WHERE key = 'cron_secret';
  INSERT INTO public.bot_settings(key, value, updated_at) VALUES ('cron_secret', v_secret, now());

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'binance-poll-deposits') THEN
    PERFORM cron.unschedule('binance-poll-deposits');
  END IF;

  PERFORM cron.schedule(
    'binance-poll-deposits',
    '* * * * *',
    format(
      $f$SELECT net.http_post(url:=%L, headers:=%L::jsonb, body:='{}'::jsonb)$f$,
      v_url,
      json_build_object('Content-Type','application/json','x-cron-secret', v_secret)::text
    )
  );
END $$;