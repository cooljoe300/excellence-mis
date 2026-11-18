-- ============================================================================
-- 062: Public admissions applications
--
-- Stores applications submitted from the public admissions website, the
-- M-Pesa payment attempts that fund the KSh 500 admission/application fee,
-- and the link to the student record created once payment is verified.
--
-- Security model:
--   * RLS is enabled and NO policies are created. Only the service-role key
--     (used exclusively in server code) can read/write these tables.
--   * The public website never talks to these tables directly; every access
--     goes through server actions / route handlers that validate input and
--     verify a signed access token.
--
-- Safe to re-run.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admission_applications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  application_number TEXT NOT NULL UNIQUE,

  -- Applicant identity
  first_name TEXT NOT NULL,
  middle_name TEXT,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  gender TEXT,
  date_of_birth DATE,
  nationality TEXT DEFAULT 'Kenyan',
  id_number TEXT,

  -- Contact
  county TEXT,
  town TEXT,
  address TEXT,

  -- Academic background
  education_level TEXT,
  education_institution TEXT,
  education_year TEXT,
  education_grade TEXT,

  -- Programme choice
  program_id UUID NOT NULL REFERENCES public.programs(id) ON DELETE RESTRICT,
  intake_id UUID REFERENCES public.intakes(id) ON DELETE SET NULL,
  study_mode TEXT DEFAULT 'Online',
  personal_statement TEXT,

  -- Application lifecycle
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'payment_pending', 'paid', 'admitted', 'rejected', 'deferred', 'withdrawn')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed')),
  admission_fee NUMERIC(12, 2) NOT NULL DEFAULT 500 CHECK (admission_fee >= 0),
  paid_at TIMESTAMPTZ,
  mpesa_receipt_number TEXT,
  mpesa_checkout_request_id TEXT,

  -- Populated after a verified payment
  student_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
  admission_number TEXT,
  letter_issued_at TIMESTAMPTZ,

  -- Staff review
  admin_notes TEXT,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admission_applications_email
  ON public.admission_applications (lower(email));

-- One live application per applicant (email) per programme. Rejected or
-- withdrawn applications leave the index, so a fresh attempt is allowed.
CREATE UNIQUE INDEX IF NOT EXISTS idx_admission_applications_unique_live
  ON public.admission_applications (lower(email), program_id)
  WHERE status NOT IN ('rejected', 'withdrawn');
CREATE INDEX IF NOT EXISTS idx_admission_applications_phone
  ON public.admission_applications (phone);
CREATE INDEX IF NOT EXISTS idx_admission_applications_program
  ON public.admission_applications (program_id);
CREATE INDEX IF NOT EXISTS idx_admission_applications_status
  ON public.admission_applications (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admission_applications_student
  ON public.admission_applications (student_id);

DROP TRIGGER IF EXISTS admission_applications_updated_at ON public.admission_applications;
CREATE TRIGGER admission_applications_updated_at BEFORE UPDATE ON public.admission_applications
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TABLE IF NOT EXISTS public.admission_application_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  application_id UUID NOT NULL REFERENCES public.admission_applications(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  phone_number TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'stk' CHECK (method IN ('stk', 'manual')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'failed', 'cancelled')),
  merchant_request_id TEXT,
  checkout_request_id TEXT,
  result_code INTEGER,
  result_desc TEXT,
  mpesa_receipt_number TEXT,
  claimed_reference TEXT,
  raw_callback JSONB,
  verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admission_payments_checkout
  ON public.admission_application_payments (checkout_request_id)
  WHERE checkout_request_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_admission_payments_receipt
  ON public.admission_application_payments (mpesa_receipt_number)
  WHERE mpesa_receipt_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_admission_payments_application
  ON public.admission_application_payments (application_id, created_at DESC);

DROP TRIGGER IF EXISTS admission_application_payments_updated_at ON public.admission_application_payments;
CREATE TRIGGER admission_application_payments_updated_at BEFORE UPDATE ON public.admission_application_payments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.admission_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admission_application_payments ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.admission_applications IS
  'Public admissions applications. Service-role access only; reached through server actions with signed access tokens.';
COMMENT ON TABLE public.admission_application_payments IS
  'M-Pesa STK attempts and manually claimed payments for admission applications. Service-role access only.';

-- Keep the application payment status in step with the latest attempt.
CREATE OR REPLACE FUNCTION public.sync_admission_payment_status()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'completed' AND (OLD.status IS DISTINCT FROM 'completed') THEN
    UPDATE public.admission_applications
       SET payment_status = 'paid',
           paid_at = COALESCE(paid_at, NOW()),
           mpesa_receipt_number = COALESCE(NEW.mpesa_receipt_number, mpesa_receipt_number),
           mpesa_checkout_request_id = COALESCE(NEW.checkout_request_id, mpesa_checkout_request_id),
           status = CASE WHEN status IN ('submitted', 'payment_pending') THEN 'paid' ELSE status END,
           updated_at = NOW()
     WHERE id = NEW.application_id;
  ELSIF NEW.status = 'failed' AND (OLD.status IS DISTINCT FROM 'failed') THEN
    UPDATE public.admission_applications
       SET payment_status = CASE
             WHEN EXISTS (
               SELECT 1 FROM public.admission_application_payments p
                WHERE p.application_id = NEW.application_id
                  AND p.id <> NEW.id
                  AND p.status = 'completed'
             ) THEN 'paid'
             ELSE 'failed'
           END,
           updated_at = NOW()
     WHERE id = NEW.application_id
       AND payment_status <> 'paid';
  ELSIF NEW.status = 'pending' AND (OLD.status IS DISTINCT FROM 'pending') THEN
    UPDATE public.admission_applications
       SET payment_status = 'pending', updated_at = NOW()
     WHERE id = NEW.application_id
       AND payment_status IN ('unpaid', 'failed');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS admission_payments_sync_status ON public.admission_application_payments;
CREATE TRIGGER admission_payments_sync_status
  AFTER UPDATE ON public.admission_application_payments
  FOR EACH ROW EXECUTE FUNCTION public.sync_admission_payment_status();
