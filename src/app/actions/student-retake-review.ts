'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserRole } from '@/lib/auth';
import { getRetakeResultSlipSignedUrl } from '@/lib/admissions';
import { logAudit } from '@/lib/audit-logger';
import { enrollAndBillRetakeUnit } from '@/lib/student-retake-enrollment';
import {
  DEFAULT_RETAKE_FEE_PER_UNIT,
  RETAKE_FEE_KEY,
  normalizeRetakeFee,
} from '@/lib/system-settings';

export interface AdminStudentRetakeRequest {
  id: string;
  studentId: string;
  studentName: string;
  admissionNumber: string | null;
  termName: string | null;
  courseId: string;
  courseCode: string;
  courseName: string;
  feePerUnit: number;
  resultSlipName: string | null;
  resultSlipType: string | null;
  resultSlipSize: number | null;
  resultSlipUrl: string | null;
  status: 'pending' | 'approved' | 'declined';
  reviewNotes: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

function parseRelation<T>(value: unknown): T | null {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return value as T;
}

async function requireStaff() {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin' && role !== 'staff') {
    return { error: 'You do not have permission to review retake requests.' as string, role: null };
  }
  return { error: null, role };
}

async function currentProfileId() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const id = (user?.id as string | undefined) ?? null;
    if (!id) return null;

    const admin = createAdminClient();
    const { data: profile } = await admin.from('profiles').select('id').eq('id', id).maybeSingle();
    return (profile?.id as string | undefined) ?? null;
  } catch {
    return null;
  }
}

async function readConfiguredRetakeFee(admin: ReturnType<typeof createAdminClient>) {
  const { data } = await admin
    .from('system_settings')
    .select('value')
    .eq('key', RETAKE_FEE_KEY)
    .maybeSingle();
  return normalizeRetakeFee(data?.value) ?? DEFAULT_RETAKE_FEE_PER_UNIT;
}

export async function getStudentRetakeRequests(): Promise<{
  requests: AdminStudentRetakeRequest[];
  error: string | null;
}> {
  const guard = await requireStaff();
  if (guard.error) return { requests: [], error: guard.error };

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('student_retake_requests')
      .select(
        `id, student_id, term_id, course_id, course_code, course_name, fee_per_unit,
         result_slip_path, result_slip_name, result_slip_type, result_slip_size,
         status, review_notes, reviewed_at, created_at,
         student:students(id, first_name, last_name, admission_number),
         term:academic_terms(name)`
      )
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      if (error.code === '42P01' || error.code === '42703') {
        return {
          requests: [],
          error:
            'Portal retake result slip review is not set up yet. Run migration 084 in Supabase to enable the review queue.',
        };
      }
      return { requests: [], error: error.message };
    }

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const requests = await Promise.all(
      rows.map(async (row) => {
        const student = parseRelation<{
          id?: string;
          first_name?: string;
          last_name?: string | null;
          admission_number?: string | null;
        }>(row.student);
        const term = parseRelation<{ name?: string }>(row.term);
        const slipUrl =
          typeof row.result_slip_path === 'string'
            ? await getRetakeResultSlipSignedUrl(row.result_slip_path)
            : null;

        return {
          id: String(row.id),
          studentId: String(row.student_id),
          studentName: [student?.first_name, student?.last_name].filter(Boolean).join(' ') || 'Student',
          admissionNumber:
            typeof student?.admission_number === 'string' ? student.admission_number : null,
          termName: typeof term?.name === 'string' ? term.name : null,
          courseId: String(row.course_id),
          courseCode: String(row.course_code ?? ''),
          courseName: String(row.course_name ?? ''),
          feePerUnit: Number(row.fee_per_unit ?? 0),
          resultSlipName:
            typeof row.result_slip_name === 'string' ? row.result_slip_name : null,
          resultSlipType:
            typeof row.result_slip_type === 'string' ? row.result_slip_type : null,
          resultSlipSize:
            row.result_slip_size === null || row.result_slip_size === undefined
              ? null
              : Number(row.result_slip_size),
          resultSlipUrl: slipUrl,
          status: 'pending' as const,
          reviewNotes: typeof row.review_notes === 'string' ? row.review_notes : null,
          createdAt: String(row.created_at ?? ''),
          reviewedAt: typeof row.reviewed_at === 'string' ? row.reviewed_at : null,
        };
      })
    );

    return { requests, error: null };
  } catch (error) {
    return {
      requests: [],
      error: error instanceof Error ? error.message : 'Could not load retake requests.',
    };
  }
}

export async function reviewStudentRetakeRequest(
  requestId: string,
  action: 'approve' | 'decline',
  notes?: string
) {
  const guard = await requireStaff();
  if (guard.error) return { error: guard.error };

  const admin = createAdminClient();
  const now = new Date().toISOString();
  const reviewerId = await currentProfileId();

  const { data: request, error: requestError } = await admin
    .from('student_retake_requests')
    .select('*')
    .eq('id', requestId)
    .maybeSingle();

  if (requestError) {
    if (requestError.code === '42P01' || requestError.code === '42703') {
      return {
        error:
          'Portal retake result slip review is not set up yet. Run migration 084 in Supabase.',
      };
    }
    return { error: requestError.message };
  }
  if (!request) return { error: 'Retake request not found.' };
  if (request.status !== 'pending') {
    return { error: 'This retake request has already been reviewed.' };
  }

  const trimmedNotes = notes?.trim() || null;

  if (action === 'approve') {
    if (typeof request.result_slip_path !== 'string' || !request.result_slip_path) {
      return { error: 'This request has no result slip attached, so it cannot be approved.' };
    }

    let feePerUnit = Number(request.fee_per_unit ?? 0);
    if (!Number.isFinite(feePerUnit) || feePerUnit <= 0) {
      feePerUnit = await readConfiguredRetakeFee(admin);
    }

    const enrolled = await enrollAndBillRetakeUnit(admin, {
      studentId: String(request.student_id),
      termId: String(request.term_id),
      courseId: String(request.course_id),
      code: String(request.course_code ?? ''),
      name: String(request.course_name ?? ''),
      feePerUnit,
    });

    if ('error' in enrolled) {
      return { error: `Could not approve the retake request: ${enrolled.error}` };
    }

    const { data: updatedRows, error: updateError } = await admin
      .from('student_retake_requests')
      .update({
        status: 'approved',
        review_notes: trimmedNotes,
        reviewed_by: reviewerId,
        reviewed_at: now,
        enrollment_id: enrolled.enrollmentId,
        fee_payment_id: enrolled.feePaymentId,
      })
      .eq('id', requestId)
      .eq('status', 'pending')
      .select('id');

    if (updateError) return { error: updateError.message };
    if (!updatedRows || updatedRows.length === 0) {
      return { error: 'Retake request status changed. Refresh the page and try again.' };
    }

    await logAudit({
      action: 'update',
      module: 'enrollments',
      entityType: 'retake_request',
      entityId: String(request.student_id),
      entityName: `${request.course_code} - ${request.course_name}`,
      details: `Staff approved portal retake unit ${request.course_code} - ${request.course_name} (KES ${feePerUnit} per unit)`,
      newValue: {
        course: request.course_code,
        name: request.course_name,
        fee_per_unit: feePerUnit,
        status: 'approved',
        enrollment_id: enrolled.enrollmentId,
      },
      actorType: 'STAFF',
    });
  } else if (action === 'decline') {
    if (!trimmedNotes) {
      return {
        error: 'Add a reason explaining why the retake result slip is being declined.',
      };
    }

    const { data: updatedRows, error: updateError } = await admin
      .from('student_retake_requests')
      .update({
        status: 'declined',
        review_notes: trimmedNotes,
        reviewed_by: reviewerId,
        reviewed_at: now,
      })
      .eq('id', requestId)
      .eq('status', 'pending')
      .select('id');

    if (updateError) return { error: updateError.message };
    if (!updatedRows || updatedRows.length === 0) {
      return { error: 'Retake request status changed. Refresh the page and try again.' };
    }

    await logAudit({
      action: 'update',
      module: 'enrollments',
      entityType: 'retake_request',
      entityId: String(request.student_id),
      entityName: `${request.course_code} - ${request.course_name}`,
      details: `Staff declined portal retake unit ${request.course_code} - ${request.course_name}: ${trimmedNotes}`,
      newValue: { status: 'declined' },
      actorType: 'STAFF',
    });
  } else {
    return { error: 'Unsupported review action.' };
  }

  revalidatePath('/dashboard/admissions');
  revalidatePath('/student');
  revalidatePath('/student/retake');
  revalidatePath('/student/enroll');
  revalidatePath('/student/fees');
  revalidatePath('/student/exam-results');

  return { success: true };
}
