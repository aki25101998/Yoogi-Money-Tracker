BEGIN;

-- Validate new amounts while letting unchanged legacy rows be annotated or deleted.
CREATE OR REPLACE FUNCTION public.validate_transaction_amount()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    linked_debt public.debts%ROWTYPE;
    outstanding numeric;
    delta numeric;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.amount IS NOT DISTINCT FROM OLD.amount THEN
        RETURN NEW;
    END IF;
    IF NEW.amount IS NULL OR NEW.amount < 0 OR NEW.amount::text IN ('NaN', 'Infinity', '-Infinity') THEN
        RAISE EXCEPTION 'Số tiền giao dịch phải là số hữu hạn và không được âm' USING ERRCODE = '23514';
    END IF;

    -- Cached clients can still edit the ledger before applying the debt update.
    IF TG_OP = 'UPDATE' AND OLD.type IN ('loan_given', 'loan_repaid') THEN
        SELECT * INTO linked_debt FROM public.debts
        WHERE user_id = OLD.user_id AND id = COALESCE(OLD.debt_id, OLD.installment_id) FOR UPDATE;
        IF FOUND THEN
            outstanding := COALESCE(linked_debt.remaining_amount,
                CASE WHEN linked_debt.status = 'paid' THEN 0 ELSE linked_debt.amount END);
            delta := NEW.amount - OLD.amount;
            IF (OLD.type = 'loan_given' AND outstanding + delta < 0)
                OR (OLD.type = 'loan_repaid' AND (outstanding - delta < 0 OR outstanding - delta > linked_debt.amount)) THEN
                RAISE EXCEPTION 'Số tiền giao dịch vượt quá giới hạn của khoản nợ' USING ERRCODE = '23514';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS transactions_validate_amount ON public.transactions;
CREATE TRIGGER transactions_validate_amount BEFORE INSERT OR UPDATE OF amount ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.validate_transaction_amount();

CREATE OR REPLACE FUNCTION public.validate_debt_amounts()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.amount IS NOT DISTINCT FROM OLD.amount
        AND NEW.remaining_amount IS NOT DISTINCT FROM OLD.remaining_amount THEN
        RETURN NEW;
    END IF;
    IF NEW.amount IS NULL OR NEW.amount < 0 OR NEW.amount::text IN ('NaN', 'Infinity', '-Infinity')
        OR NEW.remaining_amount < 0 OR NEW.remaining_amount > NEW.amount
        OR NEW.remaining_amount::text IN ('NaN', 'Infinity', '-Infinity') THEN
        RAISE EXCEPTION 'Tổng nợ phải lớn hơn hoặc bằng số đã trả và dư nợ không được âm' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS debts_validate_amounts ON public.debts;
CREATE TRIGGER debts_validate_amounts BEFORE INSERT OR UPDATE OF amount, remaining_amount ON public.debts
FOR EACH ROW EXECUTE FUNCTION public.validate_debt_amounts();

CREATE OR REPLACE FUNCTION public.process_bulk_installment_payment(
    p_user_id uuid, p_wallet_id text, p_payment_batch_id text, p_date timestamptz, p_items jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    item jsonb;
    plan public.installments%ROWTYPE;
    period text;
    requested numeric;
    paid numeric;
    outstanding numeric;
    charged numeric;
    months jsonb;
    partials jsonb;
    payment_key text;
    already_processed boolean := false;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0
        OR NULLIF(btrim(p_payment_batch_id), '') IS NULL OR p_date IS NULL THEN
        RAISE EXCEPTION 'Thông tin đợt thanh toán không hợp lệ';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.wallets WHERE id = p_wallet_id AND user_id = p_user_id) THEN
        RAISE EXCEPTION 'Ví thanh toán không hợp lệ';
    END IF;

    -- Lock multiple plans in a consistent order before looking at the payment ledger.
    PERFORM 1 FROM public.installments
    WHERE user_id = p_user_id AND id IN (SELECT value->>'id' FROM jsonb_array_elements(p_items))
    ORDER BY id FOR UPDATE;

    FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
        period := item->>'month_str';
        requested := (item->>'amount')::numeric;
        IF period IS NULL OR period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR requested IS NULL
            OR requested <= 0 OR requested::text IN ('NaN', 'Infinity', '-Infinity') THEN
            RAISE EXCEPTION 'Số tiền hoặc kỳ thanh toán trả góp không hợp lệ';
        END IF;

        SELECT * INTO plan FROM public.installments WHERE id = item->>'id' AND user_id = p_user_id;
        IF NOT FOUND OR plan.monthly_payment IS NULL OR plan.monthly_payment <= 0
            OR plan.monthly_payment::text IN ('NaN', 'Infinity', '-Infinity') THEN
            RAISE EXCEPTION 'Không tìm thấy khoản trả góp có mức thanh toán hợp lệ';
        END IF;

        months := CASE WHEN jsonb_typeof(plan.paid_months) = 'array' THEN plan.paid_months ELSE '[]' END;
        partials := CASE WHEN jsonb_typeof(plan.partial_payments) = 'object' THEN plan.partial_payments ELSE '{}' END;
        payment_key := p_user_id::text || ':' || plan.id || ':' || period;

        SELECT SUM(t.amount) INTO paid
        FROM public.transactions t
        WHERE t.user_id = p_user_id AND t.installment_id = plan.id AND t.debt_id IS NULL
            AND t.type IN ('installment_repaid', 'loan_repaid')
            AND public.transaction_installment_month(t, 'Asia/Ho_Chi_Minh') = period;

        -- Older plans can have payment markers without any ledger entry.
        IF paid IS NULL THEN
            paid := GREATEST(COALESCE((partials->>period)::numeric, 0),
                CASE WHEN months ? period THEN plan.monthly_payment ELSE 0 END);
        ELSE
            paid := GREATEST(paid, COALESCE((partials->>period)::numeric, 0));
        END IF;
        outstanding := GREATEST(0, plan.monthly_payment - paid);

        IF outstanding = 0 OR EXISTS (
            SELECT 1 FROM public.transactions t
            WHERE t.user_id = p_user_id AND t.installment_id = plan.id AND t.debt_id IS NULL
                AND t.payment_batch_id = p_payment_batch_id
                AND public.transaction_installment_month(t, 'Asia/Ho_Chi_Minh') = period
        ) THEN
            already_processed := true;
        ELSE
            charged := LEAST(requested, outstanding);
            -- A previously completed payment can be edited down after the fact.
            -- Move the completion key to the new payment and keep the old entry's period.
            IF charged = outstanding THEN
                UPDATE public.transactions SET installment_payment_key = NULL, payment_month = period
                WHERE user_id = p_user_id AND installment_payment_key = payment_key;
            END IF;

            INSERT INTO public.transactions (
                user_id, type, amount, date, category_id, subcategory_id, wallet_id, installment_id,
                note, payment_batch_id, installment_payment_key, payment_month, ai_categorized
            ) VALUES (
                p_user_id, CASE WHEN COALESCE(plan.owner, 'Tôi') = 'Tôi' THEN 'installment_repaid' ELSE 'loan_repaid' END,
                charged, p_date, NULLIF(item->>'category_id', ''), NULLIF(item->>'subcategory_id', ''),
                p_wallet_id, plan.id, item->>'description', p_payment_batch_id,
                CASE WHEN charged = outstanding THEN payment_key END, period, false
            );
            paid := paid + charged;
        END IF;

        months := months - period;
        IF paid >= plan.monthly_payment THEN
            months := months || jsonb_build_array(period);
        END IF;
        UPDATE public.installments SET paid_months = months,
            partial_payments = jsonb_set(partials, ARRAY[period], to_jsonb(paid))
        WHERE user_id = p_user_id AND id = plan.id;
    END LOOP;

    RETURN jsonb_build_object('success', true, 'already_processed', already_processed);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.process_bulk_installment_payment(uuid, text, text, timestamptz, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_bulk_installment_payment(uuid, text, text, timestamptz, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
