-- ============================================================================
-- 086: Correct unit fees and track admission fees separately
--
-- 1. recalculate_fee_payment_totals() now recognises every generated unit
--    invoice description ("Unit registration: ...", "Unit retake fees: ..." and
--    "Semester N unit fees: ..."). Previously invoices created by the admission
--    billing RPC ("Semester 1 unit fees") were ignored by the item trigger.
-- 2. Pending/partial unit invoices for the current academic term are repriced
--    from the live courses.unit_fee schedule. Paid/waived invoices, old-term
--    invoices and retake invoices are left untouched.
-- 3. Provisional-student activation ignores the separate admission fee row.
-- 4. Existing admitted first-time applications get a separate, already-paid
--    admission fee invoice in fee_payments (no term, no unit items) so the
--    admission/application fee is reported separately from tuition.
--
-- Safe to re-run.
-- ============================================================================

/* ------------------------------------------------------------------ */
/* 1. Keep all generated unit invoices in sync with their items       */
/* ------------------------------------------------------------------ */

CREATE OR REPLACE FUNCTION public.recalculate_fee_payment_totals(p_fee_payment_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_amount_paid NUMERIC;
  v_discount NUMERIC;
  v_description TEXT;
  v_paid_date DATE;
  v_item_count INTEGER;
  v_items_total NUMERIC;
  v_amount NUMERIC;
  v_status public.payment_status;
  v_labels TEXT;
  v_note TEXT;
  v_prefix TEXT;
  v_is_generated BOOLEAN;
BEGIN
  SELECT amount_paid,
         COALESCE(discount_amount, 0),
         description,
         paid_date
    INTO v_amount_paid, v_discount, v_description, v_paid_date
  FROM public.fee_payments
  WHERE id = p_fee_payment_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT COUNT(*), COALESCE(SUM(amount), 0)
    INTO v_item_count, v_items_total
  FROM public.fee_payment_items
  WHERE fee_payment_id = p_fee_payment_id;

  -- Generated invoices carry their unit list in the description. Manual
  -- invoices (including the separate paid admission fee receipt) have no
  -- items and keep their fixed amount.
  v_is_generated := COALESCE(v_description, '') ~
    '^(Unit registration|Unit retake fees|Semester [0-9]+ unit fees)';

  IF v_item_count = 0 AND NOT v_is_generated THEN
    RETURN;
  END IF;

  v_amount := GREATEST(v_items_total - v_discount, 0);

  IF v_amount = 0 AND COALESCE(v_amount_paid, 0) = 0 THEN
    v_status := 'waived';
  ELSIF COALESCE(v_amount_paid, 0) >= v_amount THEN
    v_status := 'paid';
  ELSIF COALESCE(v_amount_paid, 0) > 0 THEN
    v_status := 'partial';
  ELSE
    v_status := 'pending';
  END IF;

  -- Keep the generated unit list aligned with the units actually billed.
  IF v_is_generated AND v_item_count > 0 THEN
    SELECT string_agg(c.code || ' — ' || c.name, ', ' ORDER BY c.code)
      INTO v_labels
    FROM public.fee_payment_items i
    JOIN public.courses c ON c.id = i.course_id
    WHERE i.fee_payment_id = p_fee_payment_id;

    IF v_labels IS NOT NULL AND btrim(v_labels) <> '' THEN
      v_note := CASE
        WHEN v_description LIKE '%[Units deregistered%'
          THEN ' [Units deregistered — balance adjusted]'
        ELSE ''
      END;
      v_prefix := substring(v_description from '^(Unit registration|Unit retake fees|Semester [0-9]+ unit fees)');
      IF v_prefix IS NOT NULL THEN
        v_description := v_prefix || ': ' || v_labels || v_note;
      END IF;
    END IF;
  END IF;

  UPDATE public.fee_payments
  SET amount = v_amount,
      original_amount = v_items_total,
      status = v_status,
      description = v_description,
      paid_date = CASE
        WHEN v_status = 'paid' THEN COALESCE(paid_date, CURRENT_DATE)
        WHEN COALESCE(v_amount_paid, 0) > 0 THEN paid_date
        ELSE NULL
      END
  WHERE id = p_fee_payment_id;
END;
$$;

COMMENT ON FUNCTION public.recalculate_fee_payment_totals(UUID) IS
  'Derive a generated unit invoice amount, status and description from its fee_payment_items.';

REVOKE ALL ON FUNCTION public.recalculate_fee_payment_totals(UUID) FROM PUBLIC;

/* ------------------------------------------------------------------ */
/* 2. Reprice current-term pending/partial unit invoices from courses  */
/* ------------------------------------------------------------------ */

DO $$
DECLARE
  v_invoice RECORD;
BEGIN
  FOR v_invoice IN
    SELECT fp.id
    FROM public.fee_payments fp
    JOIN public.academic_terms t
      ON t.id = fp.term_id
     AND t.is_current = TRUE
    WHERE fp.status IN ('pending', 'partial')
      AND COALESCE(fp.description, '') ~ '^(Unit registration|Semester [0-9]+ unit fees)'
      AND EXISTS (
        SELECT 1
        FROM public.fee_payment_items i
        WHERE i.fee_payment_id = fp.id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.admission_applications a
        WHERE a.student_id = fp.student_id
          AND a.applicant_type = 'retake'
      )
  LOOP
    -- Use the live course fee schedule; keep the same units and discounts.
    UPDATE public.fee_payment_items i
    SET amount = c.unit_fee
    FROM public.courses c
    WHERE i.fee_payment_id = v_invoice.id
      AND i.course_id = c.id
      AND c.unit_fee IS NOT NULL
      AND c.unit_fee > 0
      AND i.amount IS DISTINCT FROM c.unit_fee;

    PERFORM public.recalculate_fee_payment_totals(v_invoice.id);
  END LOOP;
END $$;

/* ------------------------------------------------------------------ */
/* 3. Admission fee receipts must not activate provisional students    */
/* ------------------------------------------------------------------ */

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
  WHERE student_id = NEW.student_id
    AND COALESCE(description, '') NOT LIKE 'Admission / Application Fee%';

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

/* ------------------------------------------------------------------ */
/* 4. Backfill separate paid admission fee receipts                    */
/* ------------------------------------------------------------------ */

INSERT INTO public.fee_payments (
  student_id,
  term_id,
  amount,
  original_amount,
  discount_amount,
  amount_paid,
  status,
  description,
  payment_method,
  reference_number,
  paid_date,
  invoice_date,
  receipt_date,
  created_at
)
SELECT
  a.student_id,
  NULL,
  a.admission_fee,
  a.admission_fee,
  0,
  a.admission_fee,
  'paid',
  'Admission / Application Fee — ' || a.application_number,
  'M-Pesa',
  COALESCE(p.mpesa_receipt_number, a.mpesa_receipt_number, p.claimed_reference),
  COALESCE(
    (a.paid_at AT TIME ZONE 'Africa/Nairobi')::date,
    (p.verified_at AT TIME ZONE 'Africa/Nairobi')::date,
    (a.created_at AT TIME ZONE 'Africa/Nairobi')::date
  ),
  COALESCE(
    (a.paid_at AT TIME ZONE 'Africa/Nairobi')::date,
    (p.verified_at AT TIME ZONE 'Africa/Nairobi')::date,
    (a.created_at AT TIME ZONE 'Africa/Nairobi')::date
  ),
  COALESCE(
    (a.paid_at AT TIME ZONE 'Africa/Nairobi')::date,
    (p.verified_at AT TIME ZONE 'Africa/Nairobi')::date,
    (a.created_at AT TIME ZONE 'Africa/Nairobi')::date
  ),
  COALESCE(a.paid_at, p.verified_at, a.created_at)
FROM public.admission_applications a
LEFT JOIN LATERAL (
  SELECT
    ap.mpesa_receipt_number,
    ap.claimed_reference,
    ap.verified_at
  FROM public.admission_application_payments ap
  WHERE ap.application_id = a.id
    AND ap.status = 'completed'
  ORDER BY ap.created_at ASC
  LIMIT 1
) p ON TRUE
WHERE a.student_id IS NOT NULL
  AND COALESCE(a.applicant_type, 'first_time') <> 'retake'
  AND a.admission_fee > 0
  AND a.status = 'admitted'
  AND (a.payment_status = 'paid' OR a.mpesa_receipt_number IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1
    FROM public.fee_payments fp
    WHERE fp.student_id = a.student_id
      AND fp.description = 'Admission / Application Fee — ' || a.application_number
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'fee_payments_admission_fee_unique'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM public.fee_payments
      WHERE description LIKE 'Admission / Application Fee%'
      GROUP BY student_id, description
      HAVING COUNT(*) > 1
    ) THEN
      RAISE NOTICE 'Skipped fee_payments_admission_fee_unique: duplicate admission fee rows already exist.';
    ELSE
      CREATE UNIQUE INDEX fee_payments_admission_fee_unique
        ON public.fee_payments (student_id, description)
        WHERE description LIKE 'Admission / Application Fee%';
    END IF;
  END IF;
END $$;
