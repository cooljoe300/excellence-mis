-- Student unit retakes
--
-- Students who failed a unit or did not sit for its exam can register to
-- retake it in the current term. Retakes are tracked on enrollments.is_retake so
-- they are billed at the configurable retake fee instead of the normal course
-- unit fee, and so the regular enrollment billing never bills them twice.
--
-- The fee per unit is stored in system_settings so admins can change it from
-- Settings without a code deployment. Seeded here at KES 1000.

ALTER TABLE public.enrollments
  ADD COLUMN IF NOT EXISTS is_retake BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.enrollments.is_retake IS
  'True when the enrollment is a repeat attempt of a previously attempted unit; billed at system_settings.retake_fee_per_unit.';

CREATE INDEX IF NOT EXISTS enrollments_student_retake_idx
  ON public.enrollments (student_id, is_retake, term_id);

INSERT INTO public.system_settings (key, value)
VALUES ('retake_fee_per_unit', '1000')
ON CONFLICT (key) DO NOTHING;

-- Students read the configured fee to preview their retake bill. This key is
-- non-sensitive; all other system settings remain admin-only.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'system_settings'
      AND policyname = 'Public can read retake fee setting'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY "Public can read retake fee setting"
        ON public.system_settings FOR SELECT
        TO anon, authenticated
        USING (key = 'retake_fee_per_unit')
    $policy$;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
