BEGIN;

ALTER TABLE public.net_worth_snapshots
    ADD COLUMN IF NOT EXISTS gold_type text CHECK (
        gold_type = 'gold' OR gold_type ~ '^gold:pnj-(ring|9999|916|750|680|650|610|585|416)$'
    );

ALTER TABLE public.net_worth_market_prices
    DROP CONSTRAINT IF EXISTS net_worth_market_prices_asset_check;
ALTER TABLE public.net_worth_market_prices
    ADD CONSTRAINT net_worth_market_prices_asset_check CHECK (
        asset IN ('gold', 'bitcoin') OR asset ~ '^coin:[a-z0-9_-]{1,128}$'
        OR asset ~ '^gold:pnj-(ring|9999|916|750|680|650|610|585|416)$'
    );

DROP POLICY IF EXISTS read_net_worth_market_prices ON public.net_worth_market_prices;
CREATE POLICY read_net_worth_market_prices ON public.net_worth_market_prices FOR SELECT TO authenticated USING (
    asset IN ('gold', 'bitcoin') OR asset LIKE 'gold:pnj-%' OR EXISTS (
        SELECT FROM public.net_worth_snapshots AS holdings
        WHERE holdings.user_id = (SELECT auth.uid()) AND holdings.month = net_worth_market_prices.month
            AND holdings.coin_holdings @> jsonb_build_array(jsonb_build_object('id', substring(asset FROM 6)))
    )
);

CREATE OR REPLACE FUNCTION public.net_worth_pnj_gold_quotes(board jsonb, historical boolean)
RETURNS TABLE (asset text, price_vnd numeric, quoted_at timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT products.asset,
        -- PNJ reports thousands of VND per lượng. One lượng equals ten chỉ.
        replace(point->>'gia_mua', '.', '')::numeric * 100,
        to_timestamp((point->>'updated_at') || ' +07:00', 'DD/MM/YYYY HH24:MI:SS TZH:TZM')
    FROM jsonb_array_elements(board->'locations') AS location
    CROSS JOIN LATERAL jsonb_array_elements(location->'gold_type') AS product
    JOIN (VALUES
        ('gold:pnj-ring', 'Nhẫn Trơn PNJ 999.9'),
        ('gold:pnj-9999', 'Vàng nữ trang 999.9'),
        ('gold:pnj-916', 'Vàng 916 (22K)'),
        ('gold:pnj-750', 'Vàng 750 (18K)'),
        ('gold:pnj-680', 'Vàng 680 (16.3K)'),
        ('gold:pnj-650', 'Vàng 650 (15.6K)'),
        ('gold:pnj-610', 'Vàng 610 (14.6K)'),
        ('gold:pnj-585', 'Vàng 585 (14K)'),
        ('gold:pnj-416', 'Vàng 416 (10K)')
    ) AS products(asset, name) ON products.name = product->>'name'
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN historical THEN product->'data' ELSE jsonb_build_array(product) END
    ) AS point
    WHERE location->>'name' = 'Giá vàng nữ trang'
        AND point->>'gia_mua' ~ '^[0-9]{1,3}\.[0-9]{3}$'
        AND point->>'gia_mua' <> '0.000'
        AND point->>'updated_at' ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2}$';
$$;

CREATE OR REPLACE FUNCTION public.refresh_net_worth_pnj_gold()
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    board jsonb := public.read_net_worth_market_json('https://edge-cf-api.pnj.io/ecom-frontend/v3/get-gold-price');
    observed_at timestamptz := clock_timestamp();
    active_month date := date_trunc('month', observed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
BEGIN
    INSERT INTO public.net_worth_market_prices AS stored (month, asset, price_vnd, quoted_at)
    SELECT DISTINCT ON (asset) active_month, asset, price_vnd, quoted_at
    FROM public.net_worth_pnj_gold_quotes(board, false)
    WHERE quoted_at <= observed_at
    ORDER BY asset, quoted_at DESC
    ON CONFLICT (month, asset) DO UPDATE SET price_vnd = EXCLUDED.price_vnd, quoted_at = EXCLUDED.quoted_at
    WHERE stored.closed_at IS NULL AND EXCLUDED.quoted_at > stored.quoted_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_net_worth_pnj_gold()
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    observed_at timestamptz := clock_timestamp();
    active_month date := date_trunc('month', observed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
    target_month date;
    pending_assets text[];
    cutoff_day date;
    quote_day date;
    day_offset integer;
    board jsonb;
BEGIN
    -- Rotate when several months need prices so a missing historical date cannot block the others.
    WITH pending AS (
        SELECT snapshot.month, array_agg(DISTINCT snapshot.gold_type) AS assets
        FROM public.net_worth_snapshots AS snapshot
        LEFT JOIN public.net_worth_market_prices AS stored ON stored.month = snapshot.month AND stored.asset = snapshot.gold_type
        WHERE snapshot.gold_type LIKE 'gold:pnj-%' AND snapshot.gold_chi > 0
            AND (snapshot.gold_mode = 'quantity' OR snapshot.gold_mode IS NULL)
            AND NOT COALESCE('goldValue' = ANY(snapshot.disabled_fields), false)
            AND snapshot.month < active_month AND snapshot.month >= (active_month - INTERVAL '11 months')::date
            AND stored.closed_at IS NULL
        GROUP BY snapshot.month
    ),
    ordered AS (
        SELECT pending.*, row_number() OVER (ORDER BY month DESC) AS position, count(*) OVER () AS total
        FROM pending
    )
    SELECT month, assets INTO target_month, pending_assets FROM ordered
    WHERE position = 1 + floor(extract(epoch FROM observed_at) / 3600)::bigint % total;
    IF NOT FOUND THEN RETURN; END IF;
    cutoff_day := (target_month + INTERVAL '1 month')::date;

    FOR day_offset IN 1..7 LOOP
        quote_day := cutoff_day - day_offset;
        board := public.read_net_worth_market_json(
            'https://edge-cf-api.pnj.io/ecom-frontend/v1/get-gold-price-history?date=' || to_char(quote_day, 'YYYYMMDD')
        );

        INSERT INTO public.net_worth_market_prices AS stored (month, asset, price_vnd, quoted_at, closed_at)
        SELECT DISTINCT ON (asset) target_month, asset, price_vnd, quoted_at, observed_at
        FROM public.net_worth_pnj_gold_quotes(board, true)
        WHERE asset = ANY(pending_assets) AND (quoted_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = quote_day
        ORDER BY asset, quoted_at DESC
        ON CONFLICT (month, asset) DO UPDATE SET
            price_vnd = CASE WHEN EXCLUDED.quoted_at >= stored.quoted_at THEN EXCLUDED.price_vnd ELSE stored.price_vnd END,
            quoted_at = greatest(EXCLUDED.quoted_at, stored.quoted_at),
            closed_at = EXCLUDED.closed_at
        WHERE stored.closed_at IS NULL;

        SELECT array_agg(needed.asset) INTO pending_assets
        FROM unnest(pending_assets) AS needed(asset)
        WHERE NOT EXISTS (
            SELECT FROM public.net_worth_market_prices WHERE month = target_month
                AND asset = needed.asset AND closed_at IS NOT NULL
        );
        EXIT WHEN pending_assets IS NULL;
    END LOOP;

    UPDATE public.net_worth_market_prices SET closed_at = observed_at
    WHERE month = target_month AND asset = ANY(pending_assets) AND closed_at IS NULL
        AND (quoted_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= cutoff_day - 7;
END;
$$;

REVOKE ALL ON FUNCTION public.net_worth_pnj_gold_quotes(jsonb, boolean),
    public.refresh_net_worth_pnj_gold(), public.close_net_worth_pnj_gold()
FROM PUBLIC, anon, authenticated, service_role;

SELECT cron.schedule('net-worth-live-pnj-gold', '3-59/5 * * * *', $$SELECT public.refresh_net_worth_pnj_gold()$$);
SELECT cron.schedule('net-worth-close-pnj-gold', '18 * * * *', $$SELECT public.close_net_worth_pnj_gold()$$);

NOTIFY pgrst, 'reload schema';
COMMIT;
