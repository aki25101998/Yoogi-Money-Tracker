BEGIN;

CREATE OR REPLACE FUNCTION public.create_loan_atomic(p_user_id uuid, p_loan jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    loan public.debts%ROWTYPE;
    posting public.transactions%ROWTYPE;
    category text;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    loan := jsonb_populate_record(NULL::public.debts, p_loan);
    IF loan.amount IS NULL OR loan.amount <= 0 OR loan.amount::text IN ('NaN','Infinity')
        OR btrim(COALESCE(loan.person_name, '')) = '' OR loan.date IS NULL THEN
        RAISE EXCEPTION 'Thông tin khoản cho vay không hợp lệ';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.wallets WHERE user_id = p_user_id AND id = loan.wallet_id) THEN
        RAISE EXCEPTION 'Ví cho vay không hợp lệ';
    END IF;
    SELECT id INTO category FROM public.categories
    WHERE user_id = p_user_id AND type = 'loan_given'
    ORDER BY (id = COALESCE(p_loan->>'category_id', '')) DESC, "order", id LIMIT 1;

    INSERT INTO public.debts (user_id, type, amount, remaining_amount, person_id, person_name, note, date, status, wallet_id)
    VALUES (p_user_id, 'loan', loan.amount, loan.amount, loan.person_id, btrim(loan.person_name), loan.note, loan.date, 'active', loan.wallet_id)
    RETURNING * INTO loan;

    INSERT INTO public.transactions (user_id, type, amount, date, note, wallet_id, debt_id, category_id, ai_categorized)
    VALUES (p_user_id, 'loan_given', loan.amount, loan.date,
        loan.person_name || ' mượn' || COALESCE(': ' || NULLIF(loan.note, ''), ''),
        loan.wallet_id, loan.id, category, COALESCE((p_loan->>'ai_categorized')::boolean, false))
    RETURNING * INTO posting;
    RETURN to_jsonb(posting);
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
    saved public.transactions%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    payment := jsonb_populate_record(NULL::public.transactions, p_payment);
    IF payment.wallet_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.wallets WHERE user_id = p_user_id AND id = payment.wallet_id
    ) THEN RAISE EXCEPTION 'Ví thanh toán không hợp lệ'; END IF;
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
        INSERT INTO public.transactions (user_id, type, amount, date, note, wallet_id, debt_id, category_id, debt_allocation_confirmed, ai_categorized)
        VALUES (p_user_id, 'loan_repaid', allocated, COALESCE(payment.date, now()),
            COALESCE(payment.note, debt.person_name || ' trả nợ'), payment.wallet_id, debt.id, payment.category_id, true, COALESCE(payment.ai_categorized, false))
        RETURNING * INTO saved;
        result := result || jsonb_build_array(to_jsonb(saved));
        remaining_payment := remaining_payment - allocated;
        EXIT WHEN remaining_payment = 0;
    END LOOP;
    RETURN result;
END;
$$;


CREATE OR REPLACE FUNCTION public.mark_debt_paid_atomic(p_user_id uuid, p_debt_id text, p_wallet_id text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
    SELECT jsonb_build_object('success', true, 'transactions',
        public.record_debt_repayment(p_user_id, ARRAY[p_debt_id], jsonb_build_object('wallet_id', p_wallet_id,
            'category_id', (SELECT id FROM public.categories WHERE user_id = p_user_id AND type = 'loan_repaid'
                            ORDER BY "order", id LIMIT 1))));
$$;

CREATE OR REPLACE FUNCTION public.undo_installment_month(
    p_user_id uuid, p_installment_id text, p_month text, p_time_zone text
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    IF p_month IS NULL OR p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
        RAISE EXCEPTION 'Kỳ thanh toán không hợp lệ';
    END IF;
    PERFORM 1 FROM public.installments WHERE user_id = p_user_id AND id = p_installment_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy khoản trả góp'; END IF;
    DELETE FROM public.transactions t WHERE t.user_id = p_user_id AND t.installment_id = p_installment_id
        AND t.debt_id IS NULL AND t.type IN ('installment_repaid', 'loan_repaid')
        AND public.transaction_installment_month(t, p_time_zone) = p_month;
    UPDATE public.installments SET paid_months = COALESCE(paid_months, '[]') - p_month,
        partial_payments = COALESCE(partial_payments, '{}') - p_month
    WHERE user_id = p_user_id AND id = p_installment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_recurring_occurrences(
    p_user_id uuid, p_schedule_id text, p_dates timestamptz[], p_next_date timestamptz, p_anchor_day integer
) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    schedule public.recurring_transactions%ROWTYPE;
    occurrence timestamptz;
    previous timestamptz;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    IF COALESCE(cardinality(p_dates), 0) NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Số kỳ định kỳ không hợp lệ';
    END IF;
    SELECT * INTO schedule FROM public.recurring_transactions
    WHERE user_id = p_user_id AND id = p_schedule_id FOR UPDATE;
    IF NOT FOUND OR schedule.next_date IS DISTINCT FROM p_dates[1]
        OR COALESCE(schedule.status, 'active') <> 'active' THEN RETURN 0; END IF;

    FOREACH occurrence IN ARRAY p_dates LOOP
        IF occurrence IS NULL OR occurrence > now() OR occurrence <= previous THEN
            RAISE EXCEPTION 'Ngày giao dịch định kỳ không hợp lệ';
        END IF;
        previous := occurrence;
    END LOOP;
    IF p_next_date IS NULL OR p_next_date <= previous THEN RAISE EXCEPTION 'Kỳ tiếp theo không hợp lệ'; END IF;

    INSERT INTO public.transactions (
        user_id, type, amount, note, category_id, subcategory_id, date, wallet_id,
        is_recurring, recurring_id, occurrence_id
    )
    SELECT p_user_id, schedule.type, schedule.amount, schedule.note, NULLIF(schedule.category_id, ''),
        NULLIF(schedule.subcategory_id, ''), occurrence_date, schedule.wallet_id, true, schedule.id,
        schedule.id || ':' || extract(epoch FROM occurrence_date)::text
    FROM unnest(p_dates) AS due(occurrence_date)
    ON CONFLICT (user_id, occurrence_id) DO NOTHING;

    UPDATE public.recurring_transactions
    SET next_date = p_next_date, anchor_day = COALESCE(anchor_day, p_anchor_day)
    WHERE user_id = p_user_id AND id = p_schedule_id;
    RETURN cardinality(p_dates);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_category_safely(p_user_id uuid, p_id text, p_child_id text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    category public.categories%ROWTYPE;
    fallback_id text;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));
    SELECT * INTO category FROM public.categories WHERE user_id = p_user_id AND id = p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    IF category.type IN ('transfer', 'loan_given', 'loan_repaid', 'installment_repaid')
        OR lower(btrim(category.name)) = 'chưa phân loại' THEN
        RAISE EXCEPTION 'Không thể xóa danh mục hệ thống';
    END IF;

    IF p_child_id IS NOT NULL THEN
        UPDATE public.transactions SET subcategory_id = NULL
        WHERE user_id = p_user_id AND category_id = p_id AND subcategory_id = p_child_id;
        UPDATE public.recurring_transactions SET subcategory_id = NULL
        WHERE user_id = p_user_id AND category_id = p_id AND subcategory_id = p_child_id;
        UPDATE public.categories SET subcategories = (
            SELECT COALESCE(jsonb_agg(child ORDER BY position), '[]')
            FROM jsonb_array_elements(COALESCE(category.subcategories, '[]')) WITH ORDINALITY s(child, position)
            WHERE child->>'id' IS DISTINCT FROM p_child_id
        ) WHERE user_id = p_user_id AND id = p_id;
        RETURN;
    END IF;

    SELECT id INTO fallback_id FROM public.categories WHERE user_id = p_user_id
      AND type = category.type AND lower(btrim(name)) = 'chưa phân loại' ORDER BY id LIMIT 1;
    IF fallback_id IS NULL THEN
        INSERT INTO public.categories (user_id, type, name, icon, "order")
        VALUES (p_user_id, category.type, 'Chưa phân loại', '❓', 99) RETURNING id INTO fallback_id;
    END IF;
    UPDATE public.transactions SET category_id = fallback_id, subcategory_id = NULL
    WHERE user_id = p_user_id AND category_id = p_id;
    UPDATE public.recurring_transactions SET category_id = fallback_id, subcategory_id = NULL
    WHERE user_id = p_user_id AND category_id = p_id;
    DELETE FROM public.categories WHERE user_id = p_user_id AND id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rename_debtor_group(
    p_user_id uuid, p_old_name text, p_new_name text, p_debtor_id text
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    IF COALESCE(btrim(p_new_name), '') = '' THEN RAISE EXCEPTION 'Tên không hợp lệ'; END IF;
    UPDATE public.debts SET person_name = btrim(p_new_name)
    WHERE user_id = p_user_id AND lower(btrim(person_name)) = lower(btrim(p_old_name));
    UPDATE public.debtors SET name = btrim(p_new_name)
    WHERE user_id = p_user_id AND id = p_debtor_id AND lower(btrim(name)) = lower(btrim(p_old_name));

    -- Only rewrite the debtor prefix in historical repayment notes.
    UPDATE public.transactions
    SET note = btrim(p_new_name) || substring(note FROM length(btrim(p_old_name)) + 1)
    WHERE user_id = p_user_id AND type = 'loan_repaid' AND installment_id IS NULL
      AND lower(left(note, length(btrim(p_old_name)) + length(' trả nợ'))) = lower(btrim(p_old_name) || ' trả nợ')
      AND substring(note FROM length(btrim(p_old_name)) + length(' trả nợ') + 1 FOR 1) IN ('', ' ', ':');
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_ai_memory_usage(p_user_id uuid, p_id text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    UPDATE public.ai_memory SET usage_count = COALESCE(usage_count, 0) + 1
    WHERE user_id = p_user_id AND id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_display_order(p_user_id uuid, p_table text, p_ids text[])
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    changed integer;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    IF p_table IS NULL OR p_table NOT IN ('wallets', 'categories') OR p_ids IS NULL THEN
        RAISE EXCEPTION 'Danh sách sắp xếp không hợp lệ';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));
    EXECUTE format('UPDATE public.%I t SET "order" = s.ordinality - 1 '
        || 'FROM unnest($1) WITH ORDINALITY s(id, ordinality) WHERE t.user_id = $2 AND t.id = s.id', p_table)
    USING p_ids, p_user_id;
    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed <> cardinality(p_ids) THEN RAISE EXCEPTION 'Danh sách sắp xếp đã thay đổi'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_budget_configuration(
    p_user_id uuid, p_settings jsonb, p_portfolios jsonb
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    config public.budget_settings%ROWTYPE;
    portfolio public.budget_portfolios%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    config := jsonb_populate_record(NULL::public.budget_settings, p_settings);
    IF jsonb_typeof(config.income_category_ids) IS DISTINCT FROM 'array'
        OR jsonb_typeof(p_portfolios) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Cấu hình ngân quỹ không hợp lệ';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));
    INSERT INTO public.budget_settings (user_id, income_category_ids, wallet_ids)
    VALUES (p_user_id, config.income_category_ids, COALESCE(config.wallet_ids, '{}'))
    ON CONFLICT (user_id) DO UPDATE
    SET income_category_ids = EXCLUDED.income_category_ids, wallet_ids = EXCLUDED.wallet_ids;

    FOR portfolio IN SELECT * FROM jsonb_populate_recordset(NULL::public.budget_portfolios, p_portfolios) LOOP
        IF portfolio.percentage = 0 THEN
            DELETE FROM public.budget_portfolios WHERE user_id = p_user_id AND id = portfolio.id;
        ELSE
            INSERT INTO public.budget_portfolios (id, user_id, name, percentage, expense_category_ids)
            VALUES (portfolio.id, p_user_id, portfolio.name, portfolio.percentage, portfolio.expense_category_ids)
            ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, percentage = EXCLUDED.percentage,
                expense_category_ids = EXCLUDED.expense_category_ids
            WHERE budget_portfolios.user_id = p_user_id;
            IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy nhóm ngân quỹ'; END IF;
        END IF;
    END LOOP;
    IF (SELECT COALESCE(sum(percentage), 0) FROM public.budget_portfolios WHERE user_id = p_user_id) > 100 THEN
        RAISE EXCEPTION 'Tổng tỷ lệ ngân quỹ vượt quá 100%%';
    END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_loan_atomic(uuid, jsonb), public.mark_debt_paid_atomic(uuid, text, text),
    public.undo_installment_month(uuid, text, text, text),
    public.record_recurring_occurrences(uuid, text, timestamptz[], timestamptz, integer),
    public.delete_category_safely(uuid, text, text), public.rename_debtor_group(uuid, text, text, text),
    public.increment_ai_memory_usage(uuid, text), public.save_display_order(uuid, text, text[]),
    public.save_budget_configuration(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_loan_atomic(uuid, jsonb), public.mark_debt_paid_atomic(uuid, text, text),
    public.undo_installment_month(uuid, text, text, text),
    public.record_recurring_occurrences(uuid, text, timestamptz[], timestamptz, integer),
    public.delete_category_safely(uuid, text, text), public.rename_debtor_group(uuid, text, text, text),
    public.increment_ai_memory_usage(uuid, text), public.save_display_order(uuid, text, text[]),
    public.save_budget_configuration(uuid, jsonb, jsonb) TO authenticated;

COMMIT;
