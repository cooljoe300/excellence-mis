-- Payment instructions (paybill, account, bank details) are shown to students
-- and applicants, not just admins. system_settings was admin-read-only, so
-- non-admin sessions received no rows and the app silently fell back to its
-- built-in defaults instead of the values saved in Settings.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'system_settings'
      AND policyname = 'Public can read payment settings'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY "Public can read payment settings"
        ON public.system_settings FOR SELECT
        TO anon, authenticated
        USING (
          key IN (
            'mpesa_paybill',
            'mpesa_paybill_account',
            'mpesa_account_label',
            'mpesa_stk_enabled',
            'pesapal_enabled',
            'bank_name',
            'bank_account',
            'bank_branch'
          )
        )
    $policy$;
  END IF;
END $$;
