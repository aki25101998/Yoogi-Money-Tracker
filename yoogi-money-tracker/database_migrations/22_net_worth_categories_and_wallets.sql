BEGIN;

CREATE OR REPLACE FUNCTION public.valid_net_worth_coin_holdings(holdings jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
    IF jsonb_typeof(holdings) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
    IF jsonb_array_length(holdings) > 30 THEN RETURN false; END IF;
    RETURN NOT EXISTS (
        SELECT FROM jsonb_array_elements(holdings) AS coin
        WHERE jsonb_typeof(coin) IS DISTINCT FROM 'object'
            OR COALESCE(coin->>'id', '') !~ '^[a-z0-9_-]{1,128}$'
            OR COALESCE(coin->>'quantity', '') !~ '^[0-9]{1,15}(\.[0-9]{1,8})?$'
            OR COALESCE(char_length(coin->>'name'), 0) NOT BETWEEN 1 AND 200
            OR COALESCE(char_length(coin->>'symbol'), 0) NOT BETWEEN 1 AND 50
    ) AND (
        SELECT count(DISTINCT coin->>'id') = count(*) FROM jsonb_array_elements(holdings) AS coin
    );
END;
$$;

ALTER TABLE public.net_worth_snapshots
    ADD COLUMN IF NOT EXISTS gold_value bigint CHECK (gold_value BETWEEN 0 AND 999999999999999),
    ADD COLUMN IF NOT EXISTS gold_mode text CHECK (gold_mode IN ('vnd', 'quantity')),
    ADD COLUMN IF NOT EXISTS coin_mode text CHECK (coin_mode IN ('vnd', 'quantity')),
    ADD COLUMN IF NOT EXISTS coin_holdings jsonb CHECK (coin_holdings IS NULL OR public.valid_net_worth_coin_holdings(coin_holdings)),
    ADD COLUMN IF NOT EXISTS disabled_fields text[] CHECK (
        disabled_fields <@ ARRAY['cash', 'emergencyFund', 'crypto', 'goldValue', 'otherAssets', 'installmentDebt', 'otherDebt']
    ),
    ADD COLUMN IF NOT EXISTS cash_mode text CHECK (cash_mode IN ('vnd', 'wallets')),
    ADD COLUMN IF NOT EXISTS cash_wallet_ids text[],
    ADD COLUMN IF NOT EXISTS linked_cash_vnd bigint,
    ADD COLUMN IF NOT EXISTS cash_closed_at timestamptz;

ALTER TABLE public.net_worth_market_prices
    DROP CONSTRAINT IF EXISTS net_worth_market_prices_asset_check,
    ALTER COLUMN price_vnd TYPE numeric(28,18),
    DROP CONSTRAINT IF EXISTS net_worth_market_prices_price_vnd_check;

ALTER TABLE public.net_worth_market_prices
    ADD CONSTRAINT net_worth_market_prices_asset_check CHECK (asset IN ('gold', 'bitcoin') OR asset ~ '^coin:[a-z0-9_-]{1,128}$'),
    ADD CONSTRAINT net_worth_market_prices_price_vnd_check CHECK (price_vnd > 0 AND price_vnd <= 9999999999);

DROP POLICY IF EXISTS read_net_worth_market_prices ON public.net_worth_market_prices;
CREATE POLICY read_net_worth_market_prices ON public.net_worth_market_prices FOR SELECT TO authenticated USING (
    asset IN ('gold', 'bitcoin') OR EXISTS (
        SELECT FROM public.net_worth_snapshots AS holdings
        WHERE holdings.user_id = (SELECT auth.uid()) AND holdings.month = net_worth_market_prices.month
            AND holdings.coin_holdings @> jsonb_build_array(jsonb_build_object('id', substring(asset FROM 6)))
    )
);

CREATE OR REPLACE FUNCTION public.net_worth_tracked_coins(first_month date, last_month date)
RETURNS TABLE (month date, asset text, coin_id text)
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT DISTINCT snapshots.month,
        CASE WHEN coins.id = 'bitcoin' THEN 'bitcoin' ELSE 'coin:' || coins.id END,
        coins.id
    FROM public.net_worth_snapshots AS snapshots
    CROSS JOIN LATERAL (
        SELECT value->>'id' AS id
        FROM jsonb_array_elements(snapshots.coin_holdings)
        WHERE (value->>'quantity')::numeric > 0
        UNION ALL
        SELECT 'bitcoin' WHERE snapshots.coin_holdings IS NULL AND snapshots.bitcoin > 0
    ) AS coins
    WHERE snapshots.month BETWEEN first_month AND last_month
        AND (snapshots.coin_mode = 'quantity' OR (snapshots.coin_mode IS NULL AND snapshots.bitcoin > 0))
        AND NOT COALESCE('crypto' = ANY(snapshots.disabled_fields), false);
$$;

CREATE OR REPLACE FUNCTION public.refresh_net_worth_coins()
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    observed_at timestamptz := clock_timestamp();
    active_month date := date_trunc('month', observed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
    month_start timestamptz := active_month::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh';
    month_end timestamptz := (active_month + INTERVAL '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh';
    ids text[];
    quotes jsonb;
BEGIN
    SELECT array_agg(candidate.coin_id) INTO ids FROM (
        SELECT tracked.coin_id FROM public.net_worth_tracked_coins(active_month, active_month) AS tracked
        LEFT JOIN public.net_worth_market_prices AS stored USING (month, asset)
        ORDER BY stored.quoted_at NULLS FIRST, tracked.coin_id
        LIMIT 100
    ) AS candidate;
    IF ids IS NULL THEN RETURN; END IF;

    quotes := public.read_net_worth_market_json(
        'https://api.coingecko.com/api/v3/simple/price?vs_currencies=vnd&include_last_updated_at=true&precision=full&ids='
        || array_to_string(ids, ',')
    );

    INSERT INTO public.net_worth_market_prices AS stored (month, asset, price_vnd, quoted_at)
    SELECT active_month, CASE WHEN id = 'bitcoin' THEN 'bitcoin' ELSE 'coin:' || id END, price, published_at
    FROM (
        SELECT item.key AS id, round((item.value->>'vnd')::numeric, 18) AS price,
            to_timestamp((item.value->>'last_updated_at')::double precision) AS published_at
        FROM jsonb_each(quotes) AS item WHERE item.key = ANY(ids)
    ) AS accepted
    WHERE price BETWEEN 0.000000000000000001 AND 9999999999
        AND published_at >= month_start AND published_at < month_end AND published_at <= clock_timestamp()
    ON CONFLICT (month, asset) DO UPDATE SET price_vnd = EXCLUDED.price_vnd, quoted_at = EXCLUDED.quoted_at
    WHERE stored.closed_at IS NULL AND EXCLUDED.quoted_at > stored.quoted_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_net_worth_coin()
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    observed_at timestamptz := clock_timestamp();
    active_month date := date_trunc('month', observed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
    candidate record;
    cutoff timestamptz;
    prices jsonb;
    price numeric;
    published_at timestamptz;
BEGIN
    -- Rotate through missing closes so a delisted coin cannot block other holdings.
    SELECT pending.month, pending.asset, pending.coin_id INTO candidate FROM (
        SELECT tracked.*, row_number() OVER (ORDER BY tracked.month DESC, tracked.asset) AS position,
            count(*) OVER () AS total
        FROM public.net_worth_tracked_coins((active_month - INTERVAL '11 months')::date, active_month - 1) AS tracked
        LEFT JOIN public.net_worth_market_prices AS stored USING (month, asset)
        WHERE stored.closed_at IS NULL AND
            ((tracked.month + INTERVAL '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh') <= observed_at - INTERVAL '12 minutes'
    ) AS pending
    WHERE pending.position = 1 + floor(extract(epoch FROM observed_at) / 60)::bigint % pending.total;
    IF NOT FOUND THEN RETURN; END IF;
    cutoff := (candidate.month + INTERVAL '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh';

    prices := public.read_net_worth_market_json(format(
        'https://api.coingecko.com/api/v3/coins/%s/market_chart/range?vs_currency=vnd&from=%s&to=%s',
        candidate.coin_id,
        floor(extract(epoch FROM cutoff - INTERVAL '2 hours'))::bigint,
        floor(extract(epoch FROM CASE WHEN observed_at < cutoff + INTERVAL '21 hours' THEN observed_at ELSE cutoff END))::bigint
    ))->'prices';

    SELECT accepted.price, accepted.published_at INTO price, published_at
    FROM (
        SELECT round((point->>1)::numeric, 18) AS price, to_timestamp((point->>0)::double precision / 1000) AS published_at
        FROM jsonb_array_elements(prices) AS point
        UNION ALL
        SELECT price_vnd, quoted_at FROM public.net_worth_market_prices
        WHERE month = candidate.month AND asset = candidate.asset
    ) AS accepted
    WHERE accepted.price BETWEEN 0.000000000000000001 AND 9999999999
        AND accepted.published_at >= cutoff - INTERVAL '1 hour' AND accepted.published_at < cutoff
    ORDER BY accepted.published_at DESC
    LIMIT 1;

    IF price IS NULL THEN RAISE EXCEPTION 'Missing closing quote for % in %', candidate.asset, candidate.month; END IF;
    INSERT INTO public.net_worth_market_prices AS stored (month, asset, price_vnd, quoted_at, closed_at)
    VALUES (candidate.month, candidate.asset, price, published_at, observed_at)
    ON CONFLICT (month, asset) DO UPDATE SET price_vnd = EXCLUDED.price_vnd,
        quoted_at = EXCLUDED.quoted_at, closed_at = EXCLUDED.closed_at
    WHERE stored.closed_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_net_worth_wallet_cash()
RETURNS void LANGUAGE sql SET search_path = '' AS $$
    WITH pending AS (
        SELECT snapshots.user_id, snapshots.month, snapshots.cash_wallet_ids,
            (snapshots.month + INTERVAL '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh' AS cutoff
        FROM public.net_worth_snapshots AS snapshots
        WHERE snapshots.cash_mode = 'wallets' AND snapshots.cash_closed_at IS NULL
            AND snapshots.month < date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    ),
    balances AS (
        SELECT pending.*, round(COALESCE(initial.total, 0) + COALESCE(movements.total, 0))::bigint AS balance
        FROM pending
        CROSS JOIN LATERAL (
            SELECT array_agg(wallet.id) AS ids, sum(wallet.initial_balance) AS total FROM public.wallets AS wallet
            WHERE wallet.user_id = pending.user_id AND wallet.id = ANY(pending.cash_wallet_ids)
        ) AS initial
        CROSS JOIN LATERAL (
            SELECT sum(
                CASE WHEN txn.wallet_id = ANY(initial.ids) THEN CASE
                    WHEN txn.type IN ('income', 'loan_repaid') THEN txn.amount
                    WHEN txn.type IN ('expense', 'loan_given', 'installment_repaid', 'transfer') THEN -txn.amount
                    ELSE 0 END ELSE 0 END
                + CASE WHEN txn.type = 'transfer' AND txn.to_wallet_id = ANY(initial.ids) THEN txn.amount ELSE 0 END
            ) AS total
            FROM public.transactions AS txn
            WHERE txn.user_id = pending.user_id AND txn.date < pending.cutoff
                AND (txn.created_at IS NULL OR txn.created_at < pending.cutoff)
                AND (txn.wallet_id = ANY(initial.ids) OR txn.to_wallet_id = ANY(initial.ids))
        ) AS movements
    )
    UPDATE public.net_worth_snapshots AS snapshots SET
        linked_cash_vnd = balances.balance, cash_closed_at = statement_timestamp(), updated_at = statement_timestamp()
    FROM balances
    WHERE snapshots.user_id = balances.user_id AND snapshots.month = balances.month
        AND snapshots.cash_mode = 'wallets' AND snapshots.cash_closed_at IS NULL
        AND snapshots.cash_wallet_ids IS NOT DISTINCT FROM balances.cash_wallet_ids;
$$;

REVOKE ALL ON FUNCTION public.net_worth_tracked_coins(date, date), public.refresh_net_worth_coins(),
    public.close_net_worth_coin(), public.close_net_worth_wallet_cash() FROM PUBLIC, anon, authenticated, service_role;

SELECT cron.unschedule(jobid) FROM cron.job
WHERE jobname IN ('net-worth-live-bitcoin', 'net-worth-close-bitcoin') AND username = current_user;
SELECT cron.schedule('net-worth-live-coins', '*/5 * * * *', $$SELECT public.refresh_net_worth_coins()$$);
SELECT cron.schedule('net-worth-close-coins', '* * * * *', $$SELECT public.close_net_worth_coin()$$);
SELECT cron.schedule('net-worth-close-wallet-cash', '0 * * * *', $$SELECT public.close_net_worth_wallet_cash()$$);

NOTIFY pgrst, 'reload schema';
COMMIT;
