-- ============================================================================
-- 064: Provisional students from online admissions
--
-- Paying the KSh 500 admission/application fee and receiving an admission
-- letter does not make an applicant a full student. Students created from an
-- online application start as provisional (inactive) with an invoice for the
-- units chosen on the application. They are activated automatically once the
-- invoice balance is cleared.
--
-- Safe to re-run.
-- ============================================================================

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS provisional BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.students.provisional IS
  'True while an online-admitted student has not yet cleared the billed fees. Cleared students are activated automatically.';

-- Activate provisional students as soon as every invoice for the student has
-- a zero balance. Waived invoices count as settled.
CREATE OR REPLACE FUNCTION public.activate_provisional_student()
RETURNS TRIGGER AS $$
DECLARE
  v_billed NUMERIC := 0;
  v_balance NUMERIC := 0;
BEGIN
  SELECT
    COALESCE(SUM(CASE WHEN status = 'waived' THEN 0 ELSE amount END), 0),
    COALESCE(SUM(CASE WHEN status = 'waived' THEN 0 ELSE GREATEST(amount - amount_paid, 0) END), 0)
  INTO v_billed, v_balance
  FROM public.fee_payments
  WHERE student_id = NEW.student_id;

  IF v_billed > 0 AND v_balance <= 0.01 THEN
    UPDATE public.students
       SET status = 'active',
           provisional = FALSE,
           updated_at = NOW()
     WHERE id = NEW.student_id
       AND provisional = TRUE;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS fee_payments_activate_student ON public.fee_payments;
CREATE TRIGGER fee_payments_activate_student
  AFTER INSERT OR UPDATE ON public.fee_payments
  FOR EACH ROW EXECUTE FUNCTION public.activate_provisional_student();
