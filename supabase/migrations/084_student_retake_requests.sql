-- ============================================================================
-- 084: Retake result slip upload for portal-added retake units
--
-- Students with an account can add further retake units from the portal. Every
-- added retake unit must include a result slip regardless of whether the unit
-- comes from a previous attempt or an approved retake application. Requests
-- wait for staff review; approving one registers the unit and bills the
-- configured retake fee, while declining one records the reason so the student
-- can upload a valid slip and try again.
--
-- The slip is stored in the private admission-documents bucket (migration 083)
-- and staff view it through short-lived signed URLs.
--
-- Safe to re-run.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.student_retake_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  term_id UUID NOT NULL REFERENCES public.academic_terms(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  course_code TEXT NOT NULL,
  course_name TEXT NOT NULL,
  fee_per_unit NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (fee_per_unit >= 0),
  result_slip_path TEXT NOT NULL,
  result_slip_name TEXT,
  result_slip_type TEXT,
  result_slip_size INTEGER,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'declined')),
  review_notes TEXT,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  enrollment_id UUID REFERENCES public.enrollments(id) ON DELETE SET NULL,
  fee_payment_id UUID REFERENCES public.fee_payments(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.student_retake_requests IS
  'Result-slip-backed requests from logged-in students to add retake units. Staff are notified through the admissions review queue.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_retake_requests_pending_unique
  ON public.student_retake_requests (student_id, term_id, course_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_student_retake_requests_status
  ON public.student_retake_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_retake_requests_student_term
  ON public.student_retake_requests (student_id, term_id, created_at DESC);

ALTER TABLE public.student_retake_requests ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS student_retake_requests_updated_at ON public.student_retake_requests;
CREATE TRIGGER student_retake_requests_updated_at BEFORE UPDATE ON public.student_retake_requests
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

NOTIFY pgrst, 'reload schema';
