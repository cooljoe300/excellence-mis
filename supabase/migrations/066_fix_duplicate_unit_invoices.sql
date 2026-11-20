-- Fix duplicate unit invoices and make admission billing idempotent.
--
-- Two invoices were being created for the same student + term when an
-- admission was billed twice (double verification / a retried request). The
-- older guard index from migration 050 is missing in databases where that
-- migration never ran, so this migration:
--   1. merges invoices that bill exactly the same set of units in a term,
--   2. recalculates the surviving invoice from its items,
--   3. reinstates the one-active-invoice-per-term guard,
--   4. adds an atomic billing function used by the admissions workflow.

/* ------------------------------------------------------------------ */
/* 1. Merge duplicate unit invoices                                    */
/* ------------------------------------------------------------------ */

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    WITH signature AS (
      SELECT fp.id,
             fp.student_id,
             fp.term_id,
             fp.created_at,
             COALESCE(string_agg(i.course_id::text, ',' ORDER BY i.course_id), '') AS courses
      FROM public.fee_payments fp
      LEFT JOIN public.fee_payment_items i ON i.fee_payment_id = fp.id
      WHERE fp.term_id IS NOT NULL
      GROUP BY fp.id
    ),
    ranked AS (
      SELECT id,
             student_id,
             term_id,
             row_number() OVER (
               PARTITION BY student_id, term_id, courses
               ORDER BY created_at, id
             ) AS rn,
             first_value(id) OVER (
               PARTITION BY student_id, term_id, courses
               ORDER BY created_at, id
             ) AS keeper_id
      FROM signature
      WHERE courses <> ''
    )
    SELECT id AS duplicate_id, keeper_id
    FROM ranked
    WHERE rn > 1
  LOOP
    -- The keeper already bills the same courses, so the duplicate's items can
    -- be dropped. Payments and submissions must be preserved though.
    DELETE FROM public.fee_payment_items WHERE fee_payment_id = r.duplicate_id;

    UPDATE public.fee_payment_submissions
    SET fee_payment_id = r.keeper_id
    WHERE fee_payment_id = r.duplicate_id;

    BEGIN
      UPDATE public.mpesa_stk_push_requests
      SET fee_payment_id = r.keeper_id
      WHERE fee_payment_id = r.duplicate_id;
    EXCEPTION WHEN undefined_table THEN
      NULL;
    END;

    BEGIN
      UPDATE public.pesapal_payments
      SET fee_payment_id = r.keeper_id
      WHERE fee_payment_id = r.duplicate_id;
    EXCEPTION WHEN undefined_table THEN
      NULL;
    END;

    BEGIN
      UPDATE public.whatsapp_notifications
      SET payment_id = r.keeper_id
      WHERE payment_id = r.duplicate_id;
    EXCEPTION WHEN undefined_table THEN
      NULL;
    END;

    BEGIN
      UPDATE public.fee_discount_history
      SET fee_payment_id = r.keeper_id
      WHERE fee_payment_id = r.duplicate_id;
    EXCEPTION WHEN undefined_table THEN
      NULL;
    END;

    UPDATE public.fee_payments k
    SET amount_paid = k.amount_paid + d.amount_paid,
        receipt_number = COALESCE(k.receipt_number, d.receipt_number),
        receipt_date = COALESCE(k.receipt_date, d.receipt_date),
        paid_date = COALESCE(k.paid_date, d.paid_date),
        payment_method = COALESCE(k.payment_method, d.payment_method),
        reference_number = COALESCE(k.reference_number, d.reference_number),
        invoice_date = COALESCE(k.invoice_date, d.invoice_date),
        notes = CASE
          WHEN d.notes IS NULL OR btrim(d.notes) = '' THEN k.notes
          WHEN k.notes IS NULL OR btrim(k.notes) = '' THEN d.notes
          ELSE k.notes || E'\n' || d.notes
        END,
        updated_at = NOW()
    FROM public.fee_payments d
    WHERE k.id = r.keeper_id
      AND d.id = r.duplicate_id;

    DELETE FROM public.fee_payments WHERE id = r.duplicate_id;

    BEGIN
      PERFORM public.recalculate_fee_payment_totals(r.keeper_id);
    EXCEPTION WHEN undefined_function THEN
      NULL;
    END;
  END LOOP;
END $$;

/* ------------------------------------------------------------------ */
/* 2. Reinstate the one-active-invoice-per-term guard                  */
/* ------------------------------------------------------------------ */

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'fee_payments_student_term_active_unique'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM public.fee_payments
      WHERE term_id IS NOT NULL
        AND status IN ('pending', 'partial')
      GROUP BY student_id, term_id
      HAVING COUNT(*) > 1
    ) THEN
      RAISE NOTICE 'Skipped fee_payments_student_term_active_unique: distinct active invoices remain for one student/term.';
    ELSE
      CREATE UNIQUE INDEX fee_payments_student_term_active_unique
        ON public.fee_payments (student_id, term_id)
        WHERE status IN ('pending', 'partial');
    END IF;
  END IF;
END $$;

/* ------------------------------------------------------------------ */
/* 3. Atomic, idempotent admission billing                             */
/* ------------------------------------------------------------------ */

CREATE OR REPLACE FUNCTION public.bill_admission_units(
  p_student_id UUID,
  p_term_id UUID,
  p_course_ids UUID[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing UUID;
  v_invoice UUID;
  v_total NUMERIC;
  v_labels TEXT;
BEGIN
  IF p_student_id IS NULL
     OR p_term_id IS NULL
     OR p_course_ids IS NULL
     OR array_length(p_course_ids, 1) IS NULL THEN
    RETURN NULL;
  END IF;

  -- Serialise concurrent billing attempts for the same student and term.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_student_id::text || ':' || p_term_id::text, 0)
  );

  SELECT id
    INTO v_existing
  FROM public.fee_payments
  WHERE student_id = p_student_id
    AND term_id = p_term_id
    AND status <> 'waived'
  ORDER BY created_at
  LIMIT 1;

  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  SELECT COALESCE(SUM(unit_fee), 0),
         string_agg(code || ' — ' || name, ', ' ORDER BY code)
    INTO v_total, v_labels
  FROM public.courses
  WHERE id = ANY(p_course_ids)
    AND COALESCE(unit_fee, 0) > 0;

  IF v_total <= 0 OR v_labels IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.fee_payments (
    student_id,
    term_id,
    amount,
    amount_paid,
    status,
    description,
    invoice_date
  )
  VALUES (
    p_student_id,
    p_term_id,
    v_total,
    0,
    'pending',
    'Semester 1 unit fees: ' || v_labels,
    CURRENT_DATE
  )
  RETURNING id INTO v_invoice;

  INSERT INTO public.fee_payment_items (fee_payment_id, course_id, amount)
  SELECT v_invoice, id, unit_fee
  FROM public.courses
  WHERE id = ANY(p_course_ids)
    AND COALESCE(unit_fee, 0) > 0;

  RETURN v_invoice;
END;
$$;

COMMENT ON FUNCTION public.bill_admission_units(UUID, UUID, UUID[]) IS
  'Bills the units chosen on an application once per student and term. Safe to call repeatedly.';

REVOKE ALL ON FUNCTION public.bill_admission_units(UUID, UUID, UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bill_admission_units(UUID, UUID, UUID[]) TO service_role;
