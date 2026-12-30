-- ============================================================================
-- 081: Admission applicant type (first-time vs retake)
--
-- Lets applicants tell us whether they are applying for the first time or are
-- retaking a unit. Retake applications carry no admission/application fee;
-- the application flow already stores admission_fee = 0, and this flag keeps
-- that distinction visible to staff and on the applicant's status page.
--
-- Safe to re-run.
-- ============================================================================

ALTER TABLE public.admission_applications
  ADD COLUMN IF NOT EXISTS applicant_type TEXT NOT NULL DEFAULT 'first_time'
    CHECK (applicant_type IN ('first_time', 'retake'));

COMMENT ON COLUMN public.admission_applications.applicant_type IS
  'Whether the application is from a first-time student or a retake applicant. Retake applications never carry an admission fee.';

CREATE INDEX IF NOT EXISTS idx_admission_applications_applicant_type
  ON public.admission_applications (applicant_type);

-- Existing applications were all first-time applications; make sure the
-- default is in place for any row created before this migration.
UPDATE public.admission_applications
  SET applicant_type = 'first_time'
  WHERE applicant_type IS NULL OR applicant_type NOT IN ('first_time', 'retake');

NOTIFY pgrst, 'reload schema';
