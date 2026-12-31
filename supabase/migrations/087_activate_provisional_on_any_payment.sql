-- ============================================================================
-- 087: Activate provisional students on any unit-fee payment
--
-- Applicants admitted online hold an offer and a provisional student record
-- until they start paying their billed unit fees. Students rarely pay the
-- full invoice in one go, so activation must not wait for a zero balance:
-- recording ANY amount against a non-admission invoice moves the applicant
-- into the Student List immediately. The unpaid balance stays on the invoice.
--
-- The admission fee receipt row ("Admission / Application Fee%") is ignored so
-- paying the KSh 500 application fee alone never activates the student.
--
-- The activation also registers the units billed at admission (restoring the
-- enrolment step that migration 065 performed) so the new student can access
-- their units straight away.
--
-- Safe to re-run.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.activate_provisional_student()
RETURNS TRIGGER AS $$
DECLARE
  v_billed NUMERIC := 0;
  v_paid NUMERIC := 0;
  v_balance NUMERIC := 0;
  v_provisional BOOLEAN := FALSE;
BEGIN
  SELECT provisional INTO v_provisional
  FROM public.students
  WHERE id = NEW.student_id;

  IF v_provisional IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  -- Only tuition/unit invoices count. The separate admission-fee receipt has
  -- no term and no unit items and must never trigger registration.
  SELECT
    COALESCE(SUM(CASE WHEN status = 'waived' THEN 0 ELSE amount END), 0),
    COALESCE(SUM(CASE WHEN status = 'waived' THEN 0 ELSE GREATEST(amount_paid, 0) END), 0),
    COALESCE(SUM(CASE WHEN status = 'waived' THEN 0 ELSE GREATEST(amount - amount_paid, 0) END), 0)
  INTO v_billed, v_paid, v_balance
  FROM public.fee_payments
  WHERE student_id = NEW.student_id
    AND COALESCE(description, '') NOT LIKE 'Admission / Application Fee%';

  -- Activate once something has been billed and either any payment has been
  -- recorded or the balance is settled (e.g. waived/full discount).
  IF v_billed <= 0 THEN
    RETURN NEW;
  END IF;
  IF v_paid <= 0.01 AND v_balance > 0.01 THEN
    RETURN NEW;
  END IF;

  -- Register the units that were billed at admission. Existing enrolments
  -- (for example from earlier partial flows) are left untouched.
  INSERT INTO public.enrollments (student_id, course_id, term_id, status)
  SELECT DISTINCT NEW.student_id, i.course_id, fp.term_id, 'active'::public.enrollment_status
  FROM public.fee_payment_items i
  JOIN public.fee_payments fp ON fp.id = i.fee_payment_id
  WHERE fp.student_id = NEW.student_id
    AND fp.term_id IS NOT NULL
    AND i.course_id IS NOT NULL
    AND COALESCE(fp.description, '') NOT LIKE 'Admission / Application Fee%'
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
  'Activates a provisional online-admitted student and registers their billed units as soon as any payment is recorded against a unit-fee invoice.';

DROP TRIGGER IF EXISTS fee_payments_activate_student ON public.fee_payments;
CREATE TRIGGER fee_payments_activate_student
  AFTER INSERT OR UPDATE ON public.fee_payments
  FOR EACH ROW EXECUTE FUNCTION public.activate_provisional_student();

-- One-off repair: re-evaluate every provisional student's tuition invoices so
-- anyone who has already paid any amount moves into the Student List now.
UPDATE public.fee_payments fp
SET updated_at = NOW()
WHERE COALESCE(fp.description, '') NOT LIKE 'Admission / Application Fee%'
  AND EXISTS (
    SELECT 1
    FROM public.students s
    WHERE s.id = fp.student_id
      AND s.provisional = TRUE
  );
