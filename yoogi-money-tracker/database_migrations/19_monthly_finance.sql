BEGIN;

CREATE TABLE IF NOT EXISTS public.monthly_daily_budget_settings (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    month date NOT NULL CHECK (extract(day FROM month) = 1),
    enabled boolean NOT NULL DEFAULT true,
    daily_limit numeric NOT NULL CHECK (daily_limit > 0 AND daily_limit < 'Infinity'::numeric),
    category_ids text[] NOT NULL DEFAULT '{}',
    wallet_ids text[] NOT NULL DEFAULT '{}',
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, month)
);

CREATE TABLE IF NOT EXISTS public.net_worth_snapshots (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    month date NOT NULL CHECK (extract(day FROM month) = 1),
    cash bigint NOT NULL CHECK (cash BETWEEN 0 AND 999999999999999),
    emergency_fund bigint NOT NULL CHECK (emergency_fund BETWEEN 0 AND 999999999999999),
    crypto bigint NOT NULL CHECK (crypto BETWEEN 0 AND 999999999999999),
    other_assets bigint NOT NULL CHECK (other_assets BETWEEN 0 AND 999999999999999),
    installment_debt bigint NOT NULL CHECK (installment_debt BETWEEN 0 AND 999999999999999),
    other_debt bigint NOT NULL CHECK (other_debt BETWEEN 0 AND 999999999999999),
    note text CHECK (char_length(note) <= 2000),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, month)
);

ALTER TABLE public.monthly_daily_budget_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.net_worth_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.monthly_daily_budget_settings, public.net_worth_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.monthly_daily_budget_settings, public.net_worth_snapshots TO authenticated;
GRANT SELECT ON TABLE public.monthly_daily_budget_settings, public.net_worth_snapshots TO service_role;

DROP POLICY IF EXISTS manage_own_monthly_budget ON public.monthly_daily_budget_settings;
CREATE POLICY manage_own_monthly_budget ON public.monthly_daily_budget_settings
    FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS manage_own_net_worth ON public.net_worth_snapshots;
CREATE POLICY manage_own_net_worth ON public.net_worth_snapshots
    FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DO $$
DECLARE
    monthly_table text;
BEGIN
    FOREACH monthly_table IN ARRAY ARRAY['monthly_daily_budget_settings', 'net_worth_snapshots'] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = monthly_table
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', monthly_table);
        END IF;
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.export_user_backup(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    table_name text;
    rows jsonb;
    tables jsonb := '{}';
    counts jsonb := '{}';
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    FOREACH table_name IN ARRAY ARRAY[
        'settings', 'abbreviations', 'ai_memory', 'lenders', 'debtors', 'payers',
        'categories', 'wallets', 'installments', 'debts', 'recurring_transactions',
        'transactions', 'ai_chat_history', 'budget_settings', 'budget_portfolios', 'daily_budget_settings',
        'monthly_daily_budget_settings', 'net_worth_snapshots'
    ] LOOP
        EXECUTE format(
            'SELECT COALESCE(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) FROM public.%I t WHERE user_id = $1',
            table_name
        ) INTO rows USING p_user_id;
        tables := tables || jsonb_build_object(table_name, rows);
        counts := counts || jsonb_build_object(table_name, jsonb_array_length(rows));
    END LOOP;
    RETURN jsonb_build_object('version', 3, 'tables', tables, 'counts', counts);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_version_snapshot(p_user_id uuid, p_name text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    INSERT INTO public.version_history (user_id, name, data)
    VALUES (p_user_id, p_name, public.export_user_backup(p_user_id));
    RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_user_data_atomic(p_user_id uuid, p_payload jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    table_names text[] := ARRAY[
        'settings', 'abbreviations', 'ai_memory', 'lenders', 'debtors', 'payers',
        'categories', 'wallets', 'installments', 'debts', 'recurring_transactions',
        'transactions', 'ai_chat_history', 'budget_settings', 'budget_portfolios', 'daily_budget_settings',
        'monthly_daily_budget_settings', 'net_worth_snapshots'
    ];
    table_count integer := cardinality(table_names);
    backup_tables jsonb;
    rows jsonb;
    table_name text;
    row_data jsonb;
    position integer;
    is_legacy boolean;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Invalid backup';
    END IF;
    is_legacy := NOT (p_payload ? 'version');
    IF is_legacy THEN
        table_count := 12;
        backup_tables := p_payload;
    ELSIF p_payload->'version' IN ('2'::jsonb, '3'::jsonb) THEN
        -- Old backups predate the monthly tables. Leave those rows in place.
        IF p_payload->'version' = '2'::jsonb THEN
            table_count := 16;
        END IF;
        backup_tables := p_payload->'tables';
    ELSE
        RAISE EXCEPTION 'Unsupported backup version';
    END IF;

    FOR position IN 1..table_count LOOP
        table_name := table_names[position];
        rows := backup_tables->table_name;
        IF jsonb_typeof(rows) IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Missing or invalid backup table: %', table_name;
        END IF;
        IF NOT is_legacy AND p_payload->'counts'->table_name IS DISTINCT FROM to_jsonb(jsonb_array_length(rows)) THEN
            RAISE EXCEPTION 'Incomplete backup table: %', table_name;
        END IF;
        FOR row_data IN SELECT value FROM jsonb_array_elements(rows) LOOP
            IF jsonb_typeof(row_data) <> 'object'
                OR (position < 16 AND COALESCE(row_data->>'id', '') = '')
                OR (position > 16 AND COALESCE(row_data->>'month', '') !~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])-01$') THEN
                RAISE EXCEPTION 'Invalid backup row in %', table_name;
            END IF;
        END LOOP;
    END LOOP;

    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));

    -- Keep wallet rows in place so accounts with existing chat can restore legacy backups.
    -- If a legacy backup omits a wallet with chat, do not silently delete that history.
    IF is_legacy AND EXISTS (
        SELECT 1 FROM public.ai_chat_history chat
        WHERE chat.user_id = p_user_id AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(backup_tables->'wallets') AS saved
            WHERE saved->>'id' = chat.wallet_id
        )
    ) THEN
        RAISE EXCEPTION 'Legacy backup omits a wallet that has chat history';
    END IF;

    FOR position IN REVERSE table_count..1 LOOP
        table_name := table_names[position];
        IF table_name <> 'wallets' THEN
            EXECUTE format('DELETE FROM public.%I WHERE user_id = $1', table_name) USING p_user_id;
        END IF;
    END LOOP;

    FOR position IN 1..table_count LOOP
        table_name := table_names[position];
        rows := backup_tables->table_name;
        IF table_name = 'wallets' THEN
            DELETE FROM public.wallets wallet WHERE wallet.user_id = p_user_id AND NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements(rows) AS saved WHERE saved->>'id' = wallet.id
            );

            -- Update only columns that exist in the deployed wallet schema.
            EXECUTE (
                SELECT 'INSERT INTO public.wallets SELECT * FROM jsonb_populate_recordset(NULL::public.wallets, $1) '
                    || 'ON CONFLICT (id) DO UPDATE SET ' || string_agg(format('%I = EXCLUDED.%I', attname, attname), ', ')
                FROM pg_attribute WHERE attrelid = 'public.wallets'::regclass
                    AND attnum > 0 AND NOT attisdropped AND attgenerated = '' AND attname NOT IN ('id', 'user_id')
            ) USING (
                SELECT COALESCE(jsonb_agg(value || jsonb_build_object('user_id', p_user_id)), '[]'::jsonb)
                FROM jsonb_array_elements(rows)
            );
        ELSE
            EXECUTE format(
                'INSERT INTO public.%I SELECT * FROM jsonb_populate_recordset(NULL::public.%I, $1)',
                table_name, table_name
            ) USING (
                SELECT COALESCE(jsonb_agg(value || jsonb_build_object('user_id', p_user_id)), '[]'::jsonb)
                FROM jsonb_array_elements(rows)
            );
        END IF;
    END LOOP;
    RETURN true;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
