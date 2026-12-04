BEGIN;

ALTER TABLE public.recurring_transactions
    ADD COLUMN IF NOT EXISTS anchor_day integer CHECK (anchor_day BETWEEN 1 AND 31),
    ADD COLUMN IF NOT EXISTS interval_value integer,
    ADD COLUMN IF NOT EXISTS interval_unit text,
    ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE public.transactions
    ADD COLUMN IF NOT EXISTS payment_month text,
    ADD COLUMN IF NOT EXISTS debt_allocation_confirmed boolean;

-- These legacy routines must obey the same row policies as table access.
ALTER FUNCTION public.delete_wallet_safely(uuid, text) SECURITY INVOKER;
ALTER FUNCTION public.update_debt_repayment_atomic(uuid, text, numeric) SECURITY INVOKER;
ALTER FUNCTION public.update_installment_payment_atomic(uuid, text, text, numeric) SECURITY INVOKER;
ALTER FUNCTION public.process_bulk_installment_payment(uuid, text, text, timestamptz, jsonb) SECURITY INVOKER;
REVOKE EXECUTE ON FUNCTION public.delete_wallet_safely(uuid, text),
    public.update_debt_repayment_atomic(uuid, text, numeric),
    public.update_installment_payment_atomic(uuid, text, text, numeric),
    public.process_bulk_installment_payment(uuid, text, text, timestamptz, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_wallet_safely(uuid, text),
    public.update_debt_repayment_atomic(uuid, text, numeric),
    public.update_installment_payment_atomic(uuid, text, text, numeric),
    public.process_bulk_installment_payment(uuid, text, text, timestamptz, jsonb) TO authenticated;

ALTER FUNCTION public.execute_recurring_transaction(uuid, text, text, jsonb, timestamptz, timestamptz) SECURITY INVOKER;
REVOKE EXECUTE ON FUNCTION public.execute_recurring_transaction(uuid, text, text, jsonb, timestamptz, timestamptz)
    FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.execute_recurring_occurrence(
    p_user_id uuid, p_recurring_id text, p_expected_next_date timestamptz,
    p_new_next_date timestamptz, p_anchor_day integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    schedule public.recurring_transactions%ROWTYPE;
    transaction_id text;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO schedule FROM public.recurring_transactions
    WHERE user_id = p_user_id AND id = p_recurring_id FOR UPDATE;
    IF NOT FOUND OR schedule.next_date IS DISTINCT FROM p_expected_next_date
        OR COALESCE(schedule.status, 'active') <> 'active' THEN
        RETURN jsonb_build_object('success', false, 'reason', 'Schedule changed');
    END IF;
    IF schedule.next_date > now() OR p_new_next_date IS NULL OR p_new_next_date <= schedule.next_date THEN
        RAISE EXCEPTION 'Invalid recurring date';
    END IF;

    INSERT INTO public.transactions (
        user_id, type, amount, note, category_id, subcategory_id, date, wallet_id,
        is_recurring, recurring_id, occurrence_id
    ) VALUES (
        p_user_id, schedule.type, schedule.amount, schedule.note, NULLIF(schedule.category_id, ''),
        NULLIF(schedule.subcategory_id, ''), now(), schedule.wallet_id, true, schedule.id,
        schedule.id || ':' || extract(epoch FROM schedule.next_date)::text
    ) RETURNING id INTO transaction_id;

    UPDATE public.recurring_transactions
    SET next_date = p_new_next_date, anchor_day = COALESCE(anchor_day, p_anchor_day)
    WHERE user_id = p_user_id AND id = p_recurring_id;
    RETURN jsonb_build_object('success', true, 'transaction_id', transaction_id);
END;
$$;

-- Table order follows foreign key dependencies. Include all user-owned app data
-- except version history itself, which would recursively contain older backups.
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
        'transactions', 'ai_chat_history', 'budget_settings', 'budget_portfolios', 'daily_budget_settings'
    ] LOOP
        EXECUTE format(
            'SELECT COALESCE(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) FROM public.%I t WHERE user_id = $1',
            table_name
        ) INTO rows USING p_user_id;
        tables := tables || jsonb_build_object(table_name, rows);
        counts := counts || jsonb_build_object(table_name, jsonb_array_length(rows));
    END LOOP;
    RETURN jsonb_build_object('version', 2, 'tables', tables, 'counts', counts);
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
        'transactions', 'ai_chat_history', 'budget_settings', 'budget_portfolios', 'daily_budget_settings'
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
    ELSIF p_payload->'version' = '2'::jsonb THEN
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
                OR (table_name <> 'daily_budget_settings' AND COALESCE(row_data->>'id', '') = '') THEN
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

CREATE OR REPLACE FUNCTION public.apply_category_template_atomic(p_user_id uuid, p_categories jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    template jsonb;
    child_template jsonb;
    existing public.categories%ROWTYPE;
    children jsonb;
    child_index integer;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_categories) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Invalid category template';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));
    FOR template IN SELECT value FROM jsonb_array_elements(p_categories) LOOP
        SELECT * INTO existing FROM public.categories
        WHERE user_id = p_user_id AND name = template->>'name' AND type = template->>'type'
        ORDER BY id LIMIT 1 FOR UPDATE;
        children := COALESCE(existing.subcategories, '[]');
        FOR child_template IN
            SELECT value FROM jsonb_array_elements(COALESCE(template->'subcategories', '[]'))
        LOOP
            SELECT (entry.ordinality - 1)::integer INTO child_index
            FROM jsonb_array_elements(children) WITH ORDINALITY AS entry(child, ordinality)
            WHERE child->>'name' = child_template->>'name' ORDER BY entry.ordinality LIMIT 1;
            IF child_index IS NULL THEN
                IF COALESCE(child_template->>'id', '') = '' OR EXISTS (
                    SELECT 1 FROM jsonb_array_elements(children) child WHERE child->>'id' = child_template->>'id'
                ) THEN
                    child_template := child_template || jsonb_build_object('id', gen_random_uuid()::text);
                END IF;
                children := children || jsonb_build_array(child_template);
            ELSE
                children := jsonb_set(children, ARRAY[child_index::text],
                    (children->child_index) || (child_template - 'id'));
            END IF;
        END LOOP;
        IF existing.id IS NULL THEN
            INSERT INTO public.categories (user_id, name, type, icon, "order", subcategories)
            VALUES (p_user_id, template->>'name', template->>'type', template->>'icon',
                (template->>'order')::integer, children);
        ELSE
            UPDATE public.categories
            SET icon = template->>'icon', "order" = (template->>'order')::integer, subcategories = children
            WHERE user_id = p_user_id AND id = existing.id;
        END IF;
    END LOOP;
    RETURN jsonb_array_length(p_categories);
END;
$$;

CREATE OR REPLACE FUNCTION public.transaction_installment_month(
    transaction_row public.transactions, time_zone text
) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
    SELECT COALESCE(
        transaction_row.payment_month,
        substring(transaction_row.installment_payment_key FROM '([0-9]{4}-[0-9]{2})$'),
        substring(transaction_row.note FROM '[(]T[0-9]{2}/([0-9]{4})[)]$')
            || '-' || substring(transaction_row.note FROM '[(]T([0-9]{2})/[0-9]{4}[)]$'),
        to_char(transaction_row.date AT TIME ZONE time_zone, 'YYYY-')
            || substring(transaction_row.note FROM '[(]T([0-9]{2})[)]$'),
        to_char(transaction_row.date AT TIME ZONE time_zone, 'YYYY-MM')
    );
$$;

CREATE OR REPLACE FUNCTION public.refresh_installment_month(
    p_user_id uuid, p_installment_id text, payment_period text, time_zone text
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    installment public.installments%ROWTYPE;
    paid numeric;
    updated_months jsonb;
BEGIN
    SELECT * INTO installment FROM public.installments
    WHERE id = p_installment_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Installment not found';
    END IF;
    SELECT COALESCE(sum(t.amount), 0) INTO paid FROM public.transactions t
    WHERE t.user_id = p_user_id AND t.installment_id = p_installment_id AND t.debt_id IS NULL
        AND t.type IN ('loan_repaid', 'installment_repaid')
        AND public.transaction_installment_month(t, time_zone) = payment_period;

    updated_months := COALESCE(installment.paid_months, '[]') - payment_period;
    IF paid >= installment.monthly_payment AND installment.monthly_payment > 0 THEN
        updated_months := updated_months || jsonb_build_array(payment_period);
    END IF;
    UPDATE public.installments
    SET paid_months = updated_months,
        partial_payments = jsonb_set(COALESCE(installment.partial_payments, '{}'), ARRAY[payment_period], to_jsonb(paid))
    WHERE id = p_installment_id AND user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_recorded_debt_payment(
    p_user_id uuid, linked_debt text, previous public.transactions, amount_delta numeric
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    debt public.debts%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO debt FROM public.debts WHERE user_id = p_user_id AND id = linked_debt FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Debt not found'; END IF;
    IF previous.debt_allocation_confirmed IS DISTINCT FROM true AND (
        previous.amount > debt.amount OR EXISTS (
            SELECT 1 FROM public.debts other
            WHERE other.user_id = p_user_id AND other.id <> linked_debt
              AND lower(btrim(other.person_name)) = lower(btrim(debt.person_name))
              AND other.created_at <= previous.created_at
        )
    ) THEN
        RAISE EXCEPTION 'Khoản trả nợ cũ thiếu chi tiết phân bổ; cần đối chiếu trước khi sửa hoặc xóa';
    END IF;
    IF debt.remaining_amount - amount_delta > debt.amount THEN
        RAISE EXCEPTION 'Khoản đảo lớn hơn số tiền đã trả';
    END IF;
    IF NOT public.update_debt_repayment_atomic(p_user_id, linked_debt, amount_delta) THEN
        RAISE EXCEPTION 'Debt not found';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_transaction_atomic(
    p_user_id uuid, p_id text, p_updates jsonb, p_time_zone text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    previous public.transactions%ROWTYPE;
    updated public.transactions%ROWTYPE;
    linked_debt text;
    linked_installment text;
    payment_period text;
    amount_delta numeric;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO STRICT previous FROM public.transactions
    WHERE id = p_id AND user_id = p_user_id FOR UPDATE;
    updated := jsonb_populate_record(previous, p_updates);
    IF updated.amount IS NULL OR updated.amount < 0 THEN
        RAISE EXCEPTION 'Invalid amount';
    END IF;
    IF updated.type IS DISTINCT FROM previous.type
        AND (previous.installment_id IS NOT NULL OR previous.debt_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot change the type of a linked payment';
    END IF;
    amount_delta := updated.amount - previous.amount;
    IF previous.type IN ('loan_given', 'loan_repaid') THEN
        linked_debt := previous.debt_id;
        IF linked_debt IS NULL AND EXISTS (
            SELECT 1 FROM public.debts WHERE user_id = p_user_id AND id = previous.installment_id
        ) THEN
            linked_debt := previous.installment_id;
        END IF;
    END IF;
    IF linked_debt IS NULL AND previous.type IN ('loan_repaid', 'installment_repaid') THEN
        linked_installment := previous.installment_id;
    END IF;
    IF linked_installment IS NOT NULL THEN
        payment_period := public.transaction_installment_month(previous, p_time_zone);
        PERFORM 1 FROM public.installments WHERE id = linked_installment AND user_id = p_user_id FOR UPDATE;
        IF NOT FOUND THEN linked_installment := NULL; END IF;
    END IF;

    UPDATE public.transactions
    SET amount = updated.amount, type = updated.type, date = updated.date, note = updated.note,
        category_id = updated.category_id, subcategory_id = updated.subcategory_id,
        wallet_id = updated.wallet_id, to_wallet_id = updated.to_wallet_id, payer_id = updated.payer_id,
        fee = updated.fee, ai_categorized = updated.ai_categorized,
        payment_month = COALESCE(payment_period, previous.payment_month)
    WHERE id = p_id AND user_id = p_user_id RETURNING * INTO updated;

    IF linked_debt IS NOT NULL THEN
        IF previous.type = 'loan_repaid' THEN
            IF amount_delta <> 0 THEN
                PERFORM public.adjust_recorded_debt_payment(p_user_id, linked_debt, previous, amount_delta);
            END IF;
        ELSE
            UPDATE public.debts
            SET amount = amount + amount_delta, remaining_amount = remaining_amount + amount_delta,
                status = CASE WHEN remaining_amount + amount_delta <= 0 THEN 'paid' ELSE 'active' END,
                note = CASE WHEN p_updates ? 'debt_note' THEN p_updates->>'debt_note' ELSE note END,
                date = CASE WHEN p_updates ? 'date' THEN updated.date ELSE date END,
                wallet_id = CASE WHEN p_updates ? 'wallet_id' THEN updated.wallet_id ELSE wallet_id END
            WHERE user_id = p_user_id AND id = linked_debt;
            IF NOT FOUND THEN RAISE EXCEPTION 'Debt not found'; END IF;
        END IF;
    ELSIF amount_delta <> 0 AND linked_installment IS NOT NULL THEN
        PERFORM public.refresh_installment_month(p_user_id, linked_installment, payment_period, p_time_zone);
    END IF;
    RETURN to_jsonb(updated);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_debt_atomic(p_user_id uuid, p_debt_id text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    DELETE FROM public.transactions WHERE user_id = p_user_id AND (
        debt_id = p_debt_id OR (
            debt_id IS NULL AND installment_id = p_debt_id AND type IN ('loan_given', 'loan_repaid', 'debt')
        )
    );
    DELETE FROM public.debts WHERE user_id = p_user_id AND id = p_debt_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_transactions_atomic(p_user_id uuid, p_ids text[], p_time_zone text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    transaction_id text;
    previous public.transactions%ROWTYPE;
    linked_debt text;
    has_installment boolean;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;

    FOR transaction_id IN SELECT DISTINCT value FROM unnest(p_ids) AS value ORDER BY value LOOP
        SELECT * INTO previous FROM public.transactions
        WHERE id = transaction_id AND user_id = p_user_id FOR UPDATE;
        IF NOT FOUND THEN CONTINUE; END IF;

        linked_debt := NULL;
        IF previous.type IN ('loan_given', 'loan_repaid') THEN
            linked_debt := previous.debt_id;
            IF linked_debt IS NULL AND EXISTS (
                SELECT 1 FROM public.debts WHERE user_id = p_user_id AND id = previous.installment_id
            ) THEN
                linked_debt := previous.installment_id;
            END IF;
        END IF;
        IF previous.type = 'loan_given' AND linked_debt IS NOT NULL THEN
            PERFORM public.delete_debt_atomic(p_user_id, linked_debt);
            CONTINUE;
        END IF;

        has_installment := false;
        IF linked_debt IS NULL AND previous.installment_id IS NOT NULL
            AND previous.type IN ('installment_repaid', 'loan_repaid') THEN
            PERFORM 1 FROM public.installments
            WHERE id = previous.installment_id AND user_id = p_user_id FOR UPDATE;
            has_installment := FOUND;
        END IF;
        DELETE FROM public.transactions WHERE user_id = p_user_id AND id = transaction_id;
        IF linked_debt IS NOT NULL AND previous.type = 'loan_repaid' THEN
            PERFORM public.adjust_recorded_debt_payment(p_user_id, linked_debt, previous, -previous.amount);
        ELSIF has_installment THEN
            PERFORM public.refresh_installment_month(p_user_id, previous.installment_id,
                public.transaction_installment_month(previous, p_time_zone), p_time_zone);
        END IF;
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_installment_payment_atomic(
    p_user_id uuid, p_transaction jsonb, p_time_zone text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    entry public.transactions%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    entry := jsonb_populate_record(NULL::public.transactions, p_transaction);
    IF entry.type NOT IN ('installment_repaid', 'loan_repaid') OR entry.amount IS NULL OR entry.amount <= 0
        OR entry.payment_month IS NULL OR entry.payment_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
        RAISE EXCEPTION 'Invalid installment payment';
    END IF;

    PERFORM 1 FROM public.installments WHERE id = entry.installment_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Installment not found'; END IF;
    INSERT INTO public.transactions (
        user_id, type, amount, date, note, wallet_id, installment_id, category_id, subcategory_id, payment_month
    ) VALUES (
        p_user_id, entry.type, entry.amount, entry.date, entry.note, entry.wallet_id,
        entry.installment_id, entry.category_id, entry.subcategory_id, entry.payment_month
    ) RETURNING * INTO entry;
    PERFORM public.refresh_installment_month(p_user_id, entry.installment_id, entry.payment_month, p_time_zone);
    RETURN to_jsonb(entry);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_debt_repayment(
    p_user_id uuid, p_debt_ids text[], p_payment jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    debt public.debts%ROWTYPE;
    payment public.transactions%ROWTYPE;
    outstanding numeric;
    remaining_payment numeric;
    allocated numeric;
    result jsonb := '[]';
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    payment := jsonb_populate_record(NULL::public.transactions, p_payment);
    PERFORM 1 FROM public.debts WHERE user_id = p_user_id AND id = ANY(p_debt_ids) ORDER BY id FOR UPDATE;
    SELECT COALESCE(sum(GREATEST(remaining_amount, 0)), 0) INTO outstanding
    FROM public.debts WHERE user_id = p_user_id AND id = ANY(p_debt_ids);
    remaining_payment := COALESCE(payment.amount, outstanding);
    IF payment.amount IS NULL AND outstanding = 0 THEN RETURN result; END IF;
    IF remaining_payment <= 0 OR remaining_payment > outstanding THEN
        RAISE EXCEPTION 'Payment exceeds the current outstanding balance or is invalid';
    END IF;

    FOR debt IN SELECT * FROM public.debts WHERE user_id = p_user_id AND id = ANY(p_debt_ids)
        AND remaining_amount > 0 ORDER BY created_at, id
    LOOP
        allocated := LEAST(remaining_payment, debt.remaining_amount);
        UPDATE public.debts SET remaining_amount = remaining_amount - allocated,
            status = CASE WHEN remaining_amount = allocated THEN 'paid' ELSE 'active' END
        WHERE user_id = p_user_id AND id = debt.id;
        INSERT INTO public.transactions (user_id, type, amount, date, note, wallet_id, debt_id, category_id, debt_allocation_confirmed)
        VALUES (p_user_id, 'loan_repaid', allocated, COALESCE(payment.date, now()),
            COALESCE(payment.note, debt.person_name || ' trả nợ'), payment.wallet_id, debt.id, payment.category_id, true);
        result := result || jsonb_build_array(debt.id);
        remaining_payment := remaining_payment - allocated;
        EXIT WHEN remaining_payment = 0;
    END LOOP;
    RETURN result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.execute_recurring_occurrence(uuid, text, timestamptz, timestamptz, integer),
    public.export_user_backup(uuid), public.create_version_snapshot(uuid, text),
    public.restore_user_data_atomic(uuid, jsonb), public.apply_category_template_atomic(uuid, jsonb),
    public.transaction_installment_month(public.transactions, text), public.refresh_installment_month(uuid, text, text, text),
    public.adjust_recorded_debt_payment(uuid, text, public.transactions, numeric),
    public.update_transaction_atomic(uuid, text, jsonb, text), public.delete_debt_atomic(uuid, text),
    public.delete_transactions_atomic(uuid, text[], text), public.create_installment_payment_atomic(uuid, jsonb, text),
    public.record_debt_repayment(uuid, text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.execute_recurring_occurrence(uuid, text, timestamptz, timestamptz, integer),
    public.export_user_backup(uuid), public.create_version_snapshot(uuid, text),
    public.restore_user_data_atomic(uuid, jsonb), public.apply_category_template_atomic(uuid, jsonb),
    public.transaction_installment_month(public.transactions, text), public.refresh_installment_month(uuid, text, text, text),
    public.adjust_recorded_debt_payment(uuid, text, public.transactions, numeric),
    public.update_transaction_atomic(uuid, text, jsonb, text), public.delete_debt_atomic(uuid, text),
    public.delete_transactions_atomic(uuid, text[], text), public.create_installment_payment_atomic(uuid, jsonb, text),
    public.record_debt_repayment(uuid, text[], jsonb) TO authenticated;

COMMIT;
