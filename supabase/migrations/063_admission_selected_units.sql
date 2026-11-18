-- ============================================================================
-- 063: Units selected during the online application
--
-- Applicants choose the units they wish to enroll in when they pick a
-- programme. The selection is stored on the application as a snapshot so it
-- survives curriculum changes and is visible to admissions staff and the
-- applicant.
--
-- Depends on 062_admission_applications.sql. Run 062 first.
-- Safe to re-run.
-- ============================================================================

ALTER TABLE public.admission_applications
  ADD COLUMN IF NOT EXISTS curriculum_id UUID
    REFERENCES public.programme_curricula(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS selected_units JSONB NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'admission_applications_selected_units_check'
  ) THEN
    ALTER TABLE public.admission_applications
      ADD CONSTRAINT admission_applications_selected_units_check
      CHECK (jsonb_typeof(selected_units) = 'array');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_admission_applications_curriculum
  ON public.admission_applications (curriculum_id);

COMMENT ON COLUMN public.admission_applications.curriculum_id IS
  'Curriculum used to resolve the unit list offered at application time.';
COMMENT ON COLUMN public.admission_applications.selected_units IS
  'Snapshot of the units the applicant wishes to enroll in: [{id, code, name, unit_fee, semester}].';
