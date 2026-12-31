-- ============================================================================
-- 083: Retake result slip verification
--
-- Retake applicants pay the configured per-unit retake fee instead of the
-- full unit fee, so they must prove a prior attempt. When an applicant selects
-- "retake" they now upload a result slip (JPG/PNG/WebP/PDF). The application
-- stays pending until admissions staff either approve it (finalising the
-- admission and issuing the letter) or decline it with a reason.
--
-- The slip is stored in a private bucket and is only accessible to staff via
-- short-lived signed URLs generated on the server.
--
-- Safe to re-run.
-- ============================================================================

ALTER TABLE public.admission_applications
  ADD COLUMN IF NOT EXISTS retake_result_slip_path TEXT,
  ADD COLUMN IF NOT EXISTS retake_result_slip_name TEXT,
  ADD COLUMN IF NOT EXISTS retake_result_slip_type TEXT,
  ADD COLUMN IF NOT EXISTS retake_result_slip_size INTEGER,
  ADD COLUMN IF NOT EXISTS retake_review_status TEXT NOT NULL DEFAULT 'not_required'
    CHECK (retake_review_status IN ('not_required', 'pending', 'approved', 'declined')),
  ADD COLUMN IF NOT EXISTS retake_reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS retake_reviewed_at TIMESTAMPTZ;

COMMENT ON COLUMN public.admission_applications.retake_result_slip_path IS
  'Private storage object path for the result slip uploaded by a retake applicant.';
COMMENT ON COLUMN public.admission_applications.retake_review_status IS
  'Staff verification state for retake result slips: not_required, pending, approved or declined.';

-- Preserve the state of applications created before this migration:
--   * first-time applications never need review
--   * already-admitted retake applications are treated as approved
--   * any other retake applications wait for staff review
UPDATE public.admission_applications
SET retake_review_status = CASE
      WHEN applicant_type = 'retake' AND (status = 'admitted' OR student_id IS NOT NULL) THEN 'approved'
      WHEN applicant_type = 'retake' THEN 'pending'
      ELSE 'not_required'
    END
WHERE retake_review_status IS NULL
   OR (applicant_type = 'retake' AND retake_review_status = 'not_required')
   OR (applicant_type <> 'retake' AND retake_review_status <> 'not_required');

CREATE INDEX IF NOT EXISTS idx_admission_applications_retake_review
  ON public.admission_applications (retake_review_status, created_at DESC)
  WHERE applicant_type = 'retake';

-- Private bucket: uploads happen server-side with the service role, and staff
-- view slips through short-lived signed URLs. No public storage policies.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'admission-documents',
  'admission-documents',
  false,
  4194304,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

NOTIFY pgrst, 'reload schema';
