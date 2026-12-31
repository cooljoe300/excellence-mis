import type { SupabaseClient } from '@supabase/supabase-js';
import { createRetakeFeeInvoice } from '@/lib/enrollment-fees';

export interface ApproveRetakeEnrollmentParams {
  studentId: string;
  termId: string;
  courseId: string;
  code: string;
  name: string;
  feePerUnit: number;
}

export type ApproveRetakeEnrollmentResult =
  | { enrollmentId: string; feePaymentId: string | null; chargedAmount: number }
  | { error: string };

/**
 * Registers a single approved retake unit and bills it at the configured
 * retake fee. Safe to retry: if the student already has an active retake
 * enrollment or the fee item is already linked, billing is not duplicated.
 */
export async function enrollAndBillRetakeUnit(
  admin: SupabaseClient,
  params: ApproveRetakeEnrollmentParams
): Promise<ApproveRetakeEnrollmentResult> {
  const { studentId, termId, courseId, code, name, feePerUnit } = params;

  const { data: activeRows, error: activeError } = await admin
    .from('enrollments')
    .select('id, status, is_retake')
    .eq('student_id', studentId)
    .eq('term_id', termId)
    .eq('course_id', courseId)
    .in('status', ['active', 'pending']);

  if (activeError) return { error: activeError.message };

  let enrollmentId: string | null = null;
  const existingActive = (activeRows ?? [])[0] as
    | { id: string; status: string; is_retake?: boolean | null }
    | undefined;

  if (existingActive) {
    if (!existingActive.is_retake) {
      return {
        error:
          'The student is already registered for this unit as a first-time unit this term.',
      };
    }
    enrollmentId = existingActive.id;
  } else {
    const { data: deregistered, error: deregisteredError } = await admin
      .from('enrollments')
      .select('id')
      .eq('student_id', studentId)
      .eq('term_id', termId)
      .eq('course_id', courseId)
      .eq('status', 'deregistered')
      .order('enrolled_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (deregisteredError) return { error: deregisteredError.message };

    if (deregistered) {
      const { data: reactivated, error: reactivateError } = await admin
        .from('enrollments')
        .update({
          status: 'active',
          is_retake: true,
          grade: null,
          score: null,
          completed_at: null,
          deregistered_at: null,
          deregistered_by: null,
          deregistration_reason: null,
        })
        .eq('id', deregistered.id as string)
        .select('id')
        .maybeSingle();

      if (reactivateError || !reactivated) {
        return { error: reactivateError?.message ?? 'Could not reactivate the retake unit.' };
      }
      enrollmentId = reactivated.id as string;
    } else {
      const { data: inserted, error: insertError } = await admin
        .from('enrollments')
        .insert({
          student_id: studentId,
          term_id: termId,
          course_id: courseId,
          status: 'active',
          is_retake: true,
        })
        .select('id')
        .maybeSingle();

      if (insertError) {
        if (insertError.code === '23505') {
          const { data: raced } = await admin
            .from('enrollments')
            .select('id, is_retake')
            .eq('student_id', studentId)
            .eq('term_id', termId)
            .eq('course_id', courseId)
            .in('status', ['active', 'pending'])
            .maybeSingle();
          if (!raced) return { error: 'The student is already registered for this unit.' };
          if (!raced.is_retake) {
            return {
              error:
                'The student is already registered for this unit as a first-time unit this term.',
            };
          }
          enrollmentId = raced.id as string;
        } else {
          return { error: insertError.message };
        }
      } else if (inserted) {
        enrollmentId = inserted.id as string;
      }
    }
  }

  if (!enrollmentId) return { error: 'Could not create the retake enrollment.' };

  const invoiceResult = await createRetakeFeeInvoice(admin, {
    studentId,
    termId,
    feePerUnit,
    enrollments: [{ enrollmentId, courseId, code, name }],
  });

  if (invoiceResult && 'error' in invoiceResult) {
    return { error: invoiceResult.error };
  }

  return {
    enrollmentId,
    feePaymentId:
      invoiceResult && 'feePaymentId' in invoiceResult ? invoiceResult.feePaymentId : null,
    chargedAmount:
      invoiceResult && 'chargedAmount' in invoiceResult ? invoiceResult.chargedAmount : 0,
  };
}
