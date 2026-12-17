BEGIN;

CREATE EXTENSION IF NOT EXISTS http WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Nullable quantities keep older snapshots and backups valid.
ALTER TABLE public.net_worth_snapshots
    ADD COLUMN IF NOT EXISTS gold_chi numeric CHECK (gold_chi BETWEEN 0 AND 100000 AND gold_chi = trunc(gold_chi, 4)),
    ADD COLUMN IF NOT EXISTS bitcoin numeric CHECK (bitcoin BETWEEN 0 AND 100000 AND bitcoin = trunc(bitcoin, 8));

CREATE TABLE IF NOT EXISTS public.net_worth_market_prices (
    month date NOT NULL CHECK (extract(day FROM month) = 1),
    asset text NOT NULL CHECK (asset IN ('gold', 'bitcoin')),
    price_vnd bigint NOT NULL CHECK (price_vnd BETWEEN 1 AND 9999999999),
    quoted_at timestamptz NOT NULL,
    closed_at timestamptz,
    PRIMARY KEY (month, asset),
    CHECK (quoted_at < ((month + INTERVAL '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh')),
    CHECK (closed_at IS NULL OR closed_at >= ((month + INTERVAL '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh'))
);

ALTER TABLE public.net_worth_market_prices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.net_worth_market_prices FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.net_worth_market_prices TO authenticated, service_role;
DROP POLICY IF EXISTS read_net_worth_market_prices ON public.net_worth_market_prices;
CREATE POLICY read_net_worth_market_prices ON public.net_worth_market_prices FOR SELECT TO authenticated USING (true);

-- Use the extension's default timeouts because hosted Supabase restricts these cURL settings.
CREATE OR REPLACE FUNCTION public.read_net_worth_market_json(p_url text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    response extensions.http_response;
BEGIN
    response := extensions.http_get(p_url);
    IF response.status <> 200 THEN
        RAISE EXCEPTION 'Net worth price provider returned HTTP %', response.status;
    END IF;
    RETURN response.content::jsonb;
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_net_worth_market_price(p_asset text)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    observed_at timestamptz := clock_timestamp();
    active_month date := date_trunc('month', observed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
    month_end timestamptz := (active_month + INTERVAL '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh';
    quote jsonb;
    price numeric;
    published_at timestamptz;
BEGIN
    IF p_asset = 'gold' THEN
        quote := public.read_net_worth_market_json(
            'https://api.igoldvn.com/api/v1/public/prices/latest?products=sjc-gold-bar-1l-hcm'
        ) #> '{data,prices,0}';
        price := (quote->>'buy')::numeric / 10;
        published_at := (quote->>'publishedAt')::timestamptz;
    ELSIF p_asset = 'bitcoin' THEN
        quote := public.read_net_worth_market_json(
            'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=vnd&include_last_updated_at=true'
        )->'bitcoin';
        price := (quote->>'vnd')::numeric;
        published_at := to_timestamp((quote->>'last_updated_at')::double precision);
        IF published_at < (active_month::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') THEN
            RETURN;
        END IF;
    ELSE
        RAISE EXCEPTION 'Unsupported net worth asset';
    END IF;

    IF price IS NULL OR published_at IS NULL THEN
        RAISE EXCEPTION 'Missing live quote for %', p_asset;
    END IF;
    IF published_at >= month_end OR published_at > clock_timestamp() THEN
        RETURN;
    END IF;

    INSERT INTO public.net_worth_market_prices AS stored (month, asset, price_vnd, quoted_at)
    VALUES (active_month, p_asset, round(price)::bigint, published_at)
    ON CONFLICT (month, asset) DO UPDATE SET price_vnd = EXCLUDED.price_vnd, quoted_at = EXCLUDED.quoted_at
    WHERE stored.closed_at IS NULL AND EXCLUDED.quoted_at > stored.quoted_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_net_worth_market_price(p_asset text)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    observed_at timestamptz := clock_timestamp();
    active_month date := date_trunc('month', observed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
    target_month date;
    cutoff timestamptz;
    prices jsonb;
    price numeric;
    published_at timestamptz;
BEGIN
    SELECT max(month) INTO target_month
    FROM (
        SELECT (active_month - INTERVAL '1 month')::date AS month
        UNION
        SELECT month FROM public.net_worth_market_prices
        WHERE asset = p_asset AND closed_at IS NULL AND month < active_month
            AND month >= active_month - INTERVAL '11 months'
    ) AS candidates
    WHERE NOT EXISTS (
        SELECT FROM public.net_worth_market_prices
        WHERE month = candidates.month AND asset = p_asset AND closed_at IS NOT NULL
    );
    IF target_month IS NULL THEN RETURN; END IF;
    cutoff := (target_month + INTERVAL '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh';

    IF p_asset = 'gold' THEN
        prices := public.read_net_worth_market_json(
            'https://api.igoldvn.com/api/v1/public/prices/history?product=sjc-gold-bar-1l-hcm&range=365d'
        ) #> '{data,points}';
        SELECT accepted.price, accepted.published_at INTO price, published_at
        FROM (
            SELECT (point->>'buy')::numeric / 10 AS price, (point->>'publishedAt')::timestamptz AS published_at
            FROM jsonb_array_elements(prices) AS point
            WHERE (point->>'date')::date BETWEEN target_month AND (cutoff AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 1
            UNION ALL
            SELECT price_vnd, quoted_at FROM public.net_worth_market_prices WHERE month = target_month AND asset = p_asset
        ) AS accepted
        WHERE accepted.price > 0 AND accepted.published_at >= (target_month::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
            AND accepted.published_at < cutoff
        ORDER BY accepted.published_at DESC
        LIMIT 1;
    ELSIF p_asset = 'bitcoin' THEN
        -- A range ending now gives finer samples near rollover. A historical range repairs missed runs.
        prices := public.read_net_worth_market_json(format(
            'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart/range?vs_currency=vnd&from=%s&to=%s',
            floor(extract(epoch FROM cutoff - INTERVAL '2 hours'))::bigint,
            floor(extract(epoch FROM CASE WHEN observed_at < cutoff + INTERVAL '21 hours' THEN observed_at ELSE cutoff END))::bigint
        ))->'prices';
        SELECT accepted.price, accepted.published_at INTO price, published_at
        FROM (
            SELECT (point->>1)::numeric AS price, to_timestamp((point->>0)::double precision / 1000) AS published_at
            FROM jsonb_array_elements(prices) AS point
            UNION ALL
            SELECT price_vnd, quoted_at FROM public.net_worth_market_prices WHERE month = target_month AND asset = p_asset
        ) AS accepted
        WHERE accepted.price > 0 AND accepted.published_at >= cutoff - INTERVAL '1 hour' AND accepted.published_at < cutoff
        ORDER BY accepted.published_at DESC
        LIMIT 1;
    ELSE
        RAISE EXCEPTION 'Unsupported net worth asset';
    END IF;

    IF price IS NULL OR published_at IS NULL THEN
        RAISE EXCEPTION 'Missing closing quote for % in %', p_asset, target_month;
    END IF;

    INSERT INTO public.net_worth_market_prices AS stored (month, asset, price_vnd, quoted_at, closed_at)
    VALUES (target_month, p_asset, round(price)::bigint, published_at, clock_timestamp())
    ON CONFLICT (month, asset) DO UPDATE SET price_vnd = EXCLUDED.price_vnd,
        quoted_at = EXCLUDED.quoted_at, closed_at = EXCLUDED.closed_at
    WHERE stored.closed_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.read_net_worth_market_json(text), public.refresh_net_worth_market_price(text),
    public.close_net_worth_market_price(text) FROM PUBLIC, anon, authenticated, service_role;

SELECT cron.schedule('net-worth-live-bitcoin', '*/5 * * * *', $$SELECT public.refresh_net_worth_market_price('bitcoin')$$);
SELECT cron.schedule('net-worth-live-gold', '2-59/5 * * * *', $$SELECT public.refresh_net_worth_market_price('gold')$$);
SELECT cron.schedule('net-worth-close-bitcoin', '12 * * * *', $$SELECT public.close_net_worth_market_price('bitcoin')$$);
SELECT cron.schedule('net-worth-close-gold', '15 * * * *', $$SELECT public.close_net_worth_market_price('gold')$$);

NOTIFY pgrst, 'reload schema';
COMMIT;
