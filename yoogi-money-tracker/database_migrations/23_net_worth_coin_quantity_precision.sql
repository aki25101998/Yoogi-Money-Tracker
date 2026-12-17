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
            OR COALESCE(coin->>'quantity', '') !~ '^[0-9]{1,15}(\.[0-9]{1,18})?$'
            OR COALESCE(char_length(coin->>'name'), 0) NOT BETWEEN 1 AND 200
            OR COALESCE(char_length(coin->>'symbol'), 0) NOT BETWEEN 1 AND 50
    ) AND (
        SELECT count(DISTINCT coin->>'id') = count(*) FROM jsonb_array_elements(holdings) AS coin
    );
END;
$$;

COMMIT;
