BEGIN;

ALTER TABLE public.net_worth_snapshots
    ADD COLUMN IF NOT EXISTS recorded_on date
    CHECK (recorded_on BETWEEN DATE '1000-01-01' AND DATE '9999-12-31');

NOTIFY pgrst, 'reload schema';
COMMIT;
