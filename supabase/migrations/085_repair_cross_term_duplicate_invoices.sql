-- Repair cross-term duplicate invoices.
--
-- Newly admitted students could self-register against a past academic term by
-- picking an old intake from the semester dropdown. That created a second
-- pending invoice (and duplicate enrollments) in the old term even though the
-- admission invoice in the current term already billed the same units.
--
-- This migration removes those duplicate pending old-term invoices and cleans
-- up their enrollments: if the unit is already enrolled in the current term the
-- old-term duplicate is deleted, otherwise the enrollment is moved to the
-- current term. Only unpaid duplicate invoices (amount_paid = 0) whose courses
-- are all already on a current-term invoice are touched.

DO $$
DECLARE
  v_current_term UUID;
  r RECORD;
  v_course UUID;
  v_has_current BOOLEAN;
BEGIN
  SELECT id INTO v_current_term
  FROM public.academic_terms
  WHERE is_current = TRUE
  ORDER BY start_date DESC
  LIMIT 1;

  IF v_current_term IS NULL THEN
    SELECT id INTO v_current_term
    FROM public.academic_terms
    ORDER BY start_date DESC
    LIMIT 1;
  END IF;

  IF v_current_term IS NULL THEN
    RETURN;
  END IF;

  FOR r IN
    SELECT old.id AS old_invoice_id,
           old.student_id,
           old.term_id AS old_term_id,
           ARRAY(
             SELECT oi.course_id
             FROM public.fee_payment_items oi
             WHERE oi.fee_payment_id = old.id
           ) AS course_ids
    FROM public.fee_payments old
    WHERE old.term_id IS NOT NULL
      AND old.term_id <> v_current_term
      AND old.status IN ('pending', 'partial')
      AND COALESCE(old.amount_paid, 0) = 0
      AND EXISTS (
        SELECT 1
        FROM public.fee_payment_items oi
        WHERE oi.fee_payment_id = old.id
      )
      AND EXISTS (
        SELECT 1
        FROM public.fee_payments cur
        WHERE cur.student_id = old.student_id
          AND cur.term_id = v_current_term
          AND cur.status <> 'waived'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.fee_payment_items oi
        WHERE oi.fee_payment_id = old.id
          AND NOT EXISTS (
            SELECT 1
            FROM public.fee_payments cur
            JOIN public.fee_payment_items ci ON ci.fee_payment_id = cur.id
            WHERE cur.student_id = old.student_id
              AND cur.term_id = v_current_term
              AND cur.status <> 'waived'
              AND ci.course_id = oi.course_id
          )
      )
    ORDER BY old.created_at
  LOOP
    -- Remove the duplicate old-term invoice; its items cascade with it.
    DELETE FROM public.fee_payments WHERE id = r.old_invoice_id;

    FOREACH v_course IN ARRAY r.course_ids
    LOOP
      SELECT EXISTS (
        SELECT 1
        FROM public.enrollments
        WHERE student_id = r.student_id
          AND term_id = v_current_term
          AND course_id = v_course
      ) INTO v_has_current;

      IF v_has_current THEN
        DELETE FROM public.enrollments
        WHERE student_id = r.student_id
          AND term_id = r.old_term_id
          AND course_id = v_course
          AND grade IS NULL
          AND score IS NULL;
      ELSE
        UPDATE public.enrollments
        SET term_id = v_current_term
        WHERE student_id = r.student_id
          AND term_id = r.old_term_id
          AND course_id = v_course
          AND grade IS NULL
          AND score IS NULL;
      END IF;
    END LOOP;
  END LOOP;
END $$;
