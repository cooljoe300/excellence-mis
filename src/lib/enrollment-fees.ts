import type { SupabaseClient } from '@supabase/supabase-js';

export interface UnbilledEnrollment {
  enrollmentId: string;
  courseId: string;
  code: string;
  name: string;
  unitFee: number;
}

function parseCourse(course: unknown): { code: string; name: string; unit_fee: number } | null {
  if (!course || typeof course !== 'object') return null;
  const c = Array.isArray(course) ? course[0] : course;
  if (!c || typeof c !== 'object') return null;
  const row = c as { code?: string; name?: string; unit_fee?: number };
  if (!row.code || !row.name) return null;
  return { code: row.code, name: row.name, unit_fee: Number(row.unit_fee ?? 0) };
}

export async function getUnbilledEnrollmentsForCourses(
  supabase: SupabaseClient,
  studentId: string,
  termId: string,
  courseIds: string[]
): Promise<UnbilledEnrollment[]> {
  if (courseIds.length === 0) return [];

  let enrollments: any[] | null = null;
  let error: any = null;

  const firstAttempt = await supabase
    .from('enrollments')
    .select('id, course_id, is_retake, course:courses(code, name, unit_fee)')
    .eq('student_id', studentId)
    .eq('term_id', termId)
    .in('course_id', courseIds)
    .in('status', ['active', 'pending']); // Only include active/pending, not deregistered

  if (firstAttempt.error?.code === '42703') {
    // Migration 080 (is_retake) has not been applied yet.
    const fallback = await supabase
      .from('enrollments')
      .select('id, course_id, course:courses(code, name, unit_fee)')
      .eq('student_id', studentId)
      .eq('term_id', termId)
      .in('course_id', courseIds)
      .in('status', ['active', 'pending']);
    enrollments = fallback.data;
    error = fallback.error;
  } else {
    enrollments = firstAttempt.data;
    error = firstAttempt.error;
  }

  if (error || !enrollments?.length) return [];

  const enrollmentIds = enrollments.map((e) => e.id as string);
  const { data: billedItems } = await supabase
    .from('fee_payment_items')
    .select('enrollment_id, course_id')
    .in('enrollment_id', enrollmentIds);

  const billedEnrollmentIds = new Set<string>();
  const billedCourseIds = new Set<string>();

  for (const item of billedItems ?? []) {
    if (item.enrollment_id) billedEnrollmentIds.add(item.enrollment_id as string);
    if (item.course_id) billedCourseIds.add(item.course_id as string);
  }

  // Admission invoices bill the chosen units before they are registered, so
  // match on course too and never charge the same unit twice in a term.
  const { data: termInvoices } = await supabase
    .from('fee_payments')
    .select('id')
    .eq('student_id', studentId)
    .eq('term_id', termId);

  const invoiceIds = (termInvoices ?? []).map((invoice) => invoice.id as string);
  if (invoiceIds.length > 0) {
    const { data: courseItems } = await supabase
      .from('fee_payment_items')
      .select('course_id')
      .in('fee_payment_id', invoiceIds)
      .in('course_id', courseIds);

    for (const item of courseItems ?? []) {
      if (item.course_id) billedCourseIds.add(item.course_id as string);
    }
  }

  const unbilled: UnbilledEnrollment[] = [];

  for (const enrollment of enrollments) {
    // Retake units are billed separately at the configured retake fee.
    if (enrollment.is_retake === true) continue;
    if (billedEnrollmentIds.has(enrollment.id as string)) continue;
    if (billedCourseIds.has(enrollment.course_id as string)) continue;

    const course = parseCourse(enrollment.course);
    if (!course) continue;

    const unitFee = Number(course.unit_fee ?? 0);
    if (unitFee <= 0) continue;

    unbilled.push({
      enrollmentId: enrollment.id as string,
      courseId: enrollment.course_id as string,
      code: course.code,
      name: course.name,
      unitFee,
    });
  }

  return unbilled;
}

export async function createFeeInvoiceForEnrollments(
  supabase: SupabaseClient,
  params: {
    studentId: string;
    termId: string;
    enrollments: UnbilledEnrollment[];
    descriptionPrefix?: string;
  }
): Promise<{ feePaymentId: string; totalFee: number } | { error: string } | null> {
  const { studentId, termId, enrollments, descriptionPrefix = 'Unit registration' } = params;

  if (enrollments.length === 0) return null;

  const totalFee = enrollments.reduce((sum, e) => sum + e.unitFee, 0);
  if (totalFee <= 0) return null;

  const courseLabels = enrollments.map((e) => `${e.code} — ${e.name}`).join(', ');

  // Reuse only an unsettled invoice for the term. A retake student adding a
  // first-time unit may already have a settled retake invoice; never mutate a
  // paid/waived receipt — create a fresh pending invoice instead.
  const { data: existingInvoices, error: existingError } = await supabase
    .from('fee_payments')
    .select('id, amount, amount_paid, status, description, discount_amount')
    .eq('student_id', studentId)
    .eq('term_id', termId)
    .order('created_at', { ascending: true });

  if (existingError) return { error: existingError.message };
  const existingFeePayment =
    ((existingInvoices ?? []) as Array<{
      id: string;
      amount: number | null;
      amount_paid: number | null;
      status: string;
      description: string | null;
      discount_amount: number | null;
    }>).find((invoice) => invoice.status === 'pending' || invoice.status === 'partial') ??
    null;

  let feePaymentId: string;
  let finalAmount: number;

  if (existingFeePayment) {
    // Update existing fee payment
    feePaymentId = existingFeePayment.id as string;
    
    // Get current items to calculate new total
    const { data: existingItems } = await supabase
      .from('fee_payment_items')
      .select('amount')
      .eq('fee_payment_id', feePaymentId);
    
    const existingItemsTotal = (existingItems ?? []).reduce((sum, item) => sum + Number(item.amount ?? 0), 0);
    const discount = Number(existingFeePayment.discount_amount ?? 0);
    finalAmount = Math.max(existingItemsTotal + totalFee - discount, 0);

    // Update the fee payment with new amount and description
    const { error: updateError } = await supabase
      .from('fee_payments')
      .update({
        amount: finalAmount,
        description: existingFeePayment.description 
          ? `${existingFeePayment.description}, ${courseLabels}`
          : `${descriptionPrefix}: ${courseLabels}`,
      })
      .eq('id', feePaymentId);

    if (updateError) return { error: updateError.message };
  } else {
    // Create new fee payment
    const { data: feePayment, error: feeError } = await supabase
      .from('fee_payments')
      .insert({
        student_id: studentId,
        term_id: termId,
        amount: totalFee,
        amount_paid: 0,
        status: 'pending',
        description: `${descriptionPrefix}: ${courseLabels}`,
      })
      .select('id')
      .single();

    if (feeError) return { error: feeError.message };
    feePaymentId = feePayment.id as string;
    finalAmount = totalFee;
  }

  // Add new fee payment items
  const { error: itemsError } = await supabase.from('fee_payment_items').insert(
    enrollments.map((e) => ({
      fee_payment_id: feePaymentId,
      course_id: e.courseId,
      enrollment_id: e.enrollmentId,
      amount: e.unitFee,
    }))
  );

  if (itemsError) return { error: itemsError.message };

  return { feePaymentId, totalFee: finalAmount };
}

export interface RetakeBillableEnrollment {
  enrollmentId: string;
  courseId: string;
  code: string;
  name: string;
}

function isRetakeInvoiceDescription(description: string | null | undefined): boolean {
  return typeof description === 'string' && description.toLowerCase().includes('retake fees');
}

/**
 * Bill retake units at the configured per-unit retake fee. Retakes share the
 * student's active pending/partial term invoice when one exists (the database
 * allows only one pending/partial invoice per student and term). If the retake
 * invoice has already been settled, adding another unit creates a fresh pending
 * invoice instead of changing the settled receipt.
 *
 * Units billed by an approved retake application have no enrollment_id yet.
 * When those units are registered they are linked to their existing billed
 * items instead of being charged twice.
 */
export async function createRetakeFeeInvoice(
  supabase: SupabaseClient,
  params: {
    studentId: string;
    termId: string;
    feePerUnit: number;
    enrollments: RetakeBillableEnrollment[];
  }
): Promise<{ feePaymentId: string; chargedAmount: number } | { error: string } | null> {
  const { studentId, termId, feePerUnit, enrollments } = params;

  if (enrollments.length === 0) return null;
  const unitFee = Number(feePerUnit);
  if (!Number.isFinite(unitFee) || unitFee <= 0) return null;

  const { data: termInvoices, error: invoicesError } = await supabase
    .from('fee_payments')
    .select('id, description, discount_amount, status, amount_paid, created_at')
    .eq('student_id', studentId)
    .eq('term_id', termId)
    .order('created_at', { ascending: true });

  if (invoicesError) return { error: invoicesError.message };

  const invoices = (termInvoices ?? []) as Array<{
    id: string;
    description: string | null;
    discount_amount: number | null;
    status: string;
    amount_paid: number | null;
  }>;
  const invoiceIds = invoices.map((invoice) => invoice.id);

  const existingItems = invoiceIds.length
    ? (
        await supabase
          .from('fee_payment_items')
          .select('id, fee_payment_id, enrollment_id, course_id, amount')
          .in('fee_payment_id', invoiceIds)
      )
    : { data: [], error: null };

  if (existingItems.error) return { error: existingItems.error.message };

  const items = (existingItems.data ?? []) as Array<{
    id: string;
    fee_payment_id: string;
    enrollment_id: string | null;
    course_id: string | null;
    amount: number | null;
  }>;
  const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));

  const billedEnrollmentIds = new Set(
    items
      .map((item) => item.enrollment_id)
      .filter((id): id is string => Boolean(id))
  );

  // Retake application invoices are raised per course before the student
  // registers the units, so they have no enrollment_id yet. Match those items
  // by course so registration links them rather than billing again.
  const billedRetakeItemsByCourse = new Map<string, (typeof items)[number]>();
  for (const item of items) {
    const invoice = invoiceById.get(item.fee_payment_id);
    if (!isRetakeInvoiceDescription(invoice?.description)) continue;
    if (!item.course_id) continue;
    if (!billedRetakeItemsByCourse.has(item.course_id)) {
      billedRetakeItemsByCourse.set(item.course_id, item);
    }
  }

  const unbilled: RetakeBillableEnrollment[] = [];

  for (const enrollment of enrollments) {
    if (billedEnrollmentIds.has(enrollment.enrollmentId)) continue;

    const existingRetakeItem = billedRetakeItemsByCourse.get(enrollment.courseId);
    if (existingRetakeItem) {
      billedEnrollmentIds.add(enrollment.enrollmentId);
      if (!existingRetakeItem.enrollment_id) {
        const { error: linkError } = await supabase
          .from('fee_payment_items')
          .update({ enrollment_id: enrollment.enrollmentId })
          .eq('id', existingRetakeItem.id);
        if (linkError) return { error: linkError.message };
        existingRetakeItem.enrollment_id = enrollment.enrollmentId;
      }
      continue;
    }

    unbilled.push(enrollment);
  }

  if (unbilled.length === 0) return null;

  const chargedAmount = Math.round(unbilled.length * unitFee * 100) / 100;
  const courseLabels = unbilled.map((e) => `${e.code} — ${e.name}`).join(', ');
  const descriptionPrefix = 'Unit retake fees';

  // Only reuse an unsettled invoice. Never mutate a paid/waived invoice when
  // the student adds another retake unit later.
  const existingFeePayment =
    invoices.find((invoice) => invoice.status === 'pending' || invoice.status === 'partial') ??
    null;

  let feePaymentId: string;

  if (existingFeePayment) {
    feePaymentId = existingFeePayment.id;

    const existingItemsTotal = items
      .filter((item) => item.fee_payment_id === feePaymentId)
      .reduce((sum, item) => sum + Number(item.amount ?? 0), 0);
    const discount = Number(existingFeePayment.discount_amount ?? 0);
    const finalAmount = Math.max(existingItemsTotal + chargedAmount - discount, 0);

    const { error: updateError } = await supabase
      .from('fee_payments')
      .update({
        amount: finalAmount,
        description: existingFeePayment.description
          ? `${existingFeePayment.description}, ${courseLabels}`
          : `${descriptionPrefix}: ${courseLabels}`,
      })
      .eq('id', feePaymentId);

    if (updateError) return { error: updateError.message };
  } else {
    const { data: feePayment, error: feeError } = await supabase
      .from('fee_payments')
      .insert({
        student_id: studentId,
        term_id: termId,
        amount: chargedAmount,
        amount_paid: 0,
        status: 'pending',
        description: `${descriptionPrefix}: ${courseLabels}`,
      })
      .select('id')
      .single();

    if (feeError) return { error: feeError.message };
    feePaymentId = feePayment.id as string;
  }

  const { error: itemsError } = await supabase.from('fee_payment_items').insert(
    unbilled.map((e) => ({
      fee_payment_id: feePaymentId,
      course_id: e.courseId,
      enrollment_id: e.enrollmentId,
      amount: unitFee,
    }))
  );

  if (itemsError) return { error: itemsError.message };

  return { feePaymentId, chargedAmount };
}
