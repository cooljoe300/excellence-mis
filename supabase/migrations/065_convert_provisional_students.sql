-- ============================================================================
-- 065: Convert admitted applicants into students when fees are cleared
--
-- An online applicant who has paid the admission fee holds an offer and a
-- provisional student row, but is deliberately kept out of the student
-- register. When the invoice raised from the units chosen on the application
-- is fully paid, this trigger:
--
--   1. registers those units as enrollments for the invoice term, and
--   2. activates the student so they appear in the register.
--
-- Replaces the function created in 064. Safe to re-run.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.activate_provisional_student()
RETURNS TRIGGER AS $$
DECLARE
  v_billed NUMERIC := 0;
  v_balance NUMERIC := 0;
  v_provisional BOOLEAN := FALSE;
BEGIN
  SELECT
    COALESCE(SUM(CASE WHEN status = 'waived' THEN 0 ELSE amount END), 0),
    COALESCE(SUM(CASE WHEN status = 'waived' THEN 0 ELSE GREATEST(amount - amount_paid, 0) END), 0)
  INTO v_billed, v_balance
  FROM public.fee_payments
  WHERE student_id = NEW.student_id;

  SELECT provisional INTO v_provisional
  FROM public.students
  WHERE id = NEW.student_id;

  -- Only provisional students are converted, and only once something has
  -- actually been billed and the whole balance is settled.
  IF v_provisional IS NOT TRUE OR v_billed <= 0 OR v_balance > 0.01 THEN
    RETURN NEW;
  END IF;

  -- Register the units that were billed at admission. Self-registration later
  -- finds these enrollments and will not bill the same courses twice.
  INSERT INTO public.enrollments (student_id, course_id, term_id, status)
  SELECT DISTINCT NEW.student_id, i.course_id, fp.term_id, 'active'::public.enrollment_status
  FROM public.fee_payment_items i
  JOIN public.fee_payments fp ON fp.id = i.fee_payment_id
  WHERE fp.student_id = NEW.student_id
    AND fp.term_id IS NOT NULL
    AND i.course_id IS NOT NULL
  ON CONFLICT (student_id, course_id, term_id) DO NOTHING;

  UPDATE public.students
  SET status = 'active',
      provisional = FALSE,
      updated_at = NOW()
  WHERE id = NEW.student_id
    AND provisional = TRUE;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

COMMENT ON FUNCTION public.activate_provisional_student() IS
  'Activates a provisional online-admitted student and registers the billed units once every invoice for the student is settled.';

DROP TRIGGER IF EXISTS fee_payments_activate_student ON public.fee_payments;
CREATE TRIGGER fee_payments_activate_student
  AFTER INSERT OR UPDATE ON public.fee_payments
  FOR EACH ROW EXECUTE FUNCTION public.activate_provisional_student();

-- One-off repair: re-touch the invoices of provisional students so the
-- trigger above re-evaluates them. Any invoice already cleared converts the
-- student and registers the units; unsettled ones are ignored by the trigger.
UPDATE public.fee_payments fp
SET updated_at = NOW()
WHERE EXISTS (
  SELECT 1
  FROM public.students s
  WHERE s.id = fp.student_id
    AND s.provisional = TRUE
);
