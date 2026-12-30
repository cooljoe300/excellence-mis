'use server';

import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentAcademicTermId } from '@/app/actions/enrollments';
import { findAndLinkStudentByVerifiedEmail } from '@/lib/student-email-link';
import { logAudit } from '@/lib/audit-logger';
import {
  createRetakeFeeInvoice,
  type RetakeBillableEnrollment,
} from '@/lib/enrollment-fees';
import {
  DEFAULT_RETAKE_FEE_PER_UNIT,
  RETAKE_FEE_KEY,
  normalizeRetakeFee,
} from '@/lib/system-settings';

export interface RetakeUnitOption {
  id: string;
  code: string;
  name: string;
  credits: number;
  lastGrade: string | null;
  lastScore: number | null;
  lastStatus: string;
  lastTermName: string | null;
}

export interface CurrentRetakeUnit {
  enrollmentId: string;
  courseId: string;
  code: string;
  name: string;
  status: string;
}

export type StudentRetakeData =
  | { needsRegistration: true }
  | {
      needsRegistration: false;
      termId: string | null;
      termName: string | null;
      feePerUnit: number;
      eligibleUnits: RetakeUnitOption[];
      currentRetakes: CurrentRetakeUnit[];
      error: string | null;
    };

interface PortalStudent {
  id: string;
  first_name: string;
  last_name: string;
  status: string;
  program_id: string | null;
  profile_id: string | null;
}

function parseRelation<T>(value: unknown): T | null {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return value as T;
}

async function resolvePortalStudent(
  supabase: Awaited<ReturnType<typeof createClient>>,
  user: { id: string; email?: string | null; email_confirmed_at?: string | null; confirmed_at?: string | null }
): Promise<{ student: PortalStudent | null; error: string | null }> {
  const select =
    'id, first_name, last_name, status, program_id, profile_id';

  const { data: byProfile, error: profileError } = await supabase
    .from('students')
    .select(select)
    .eq('profile_id', user.id)
    .maybeSingle();

  if (profileError) return { student: null, error: profileError.message };
  if (byProfile) return { student: byProfile as PortalStudent, error: null };

  const linked = await findAndLinkStudentByVerifiedEmail<PortalStudent>(user, select);
  if (linked.error) return { student: null, error: linked.error };
  return { student: linked.data, error: null };
}

async function readRetakeFee(
  admin: ReturnType<typeof createAdminClient>
): Promise<number> {
  const { data } = await admin
    .from('system_settings')
    .select('value')
    .eq('key', RETAKE_FEE_KEY)
    .maybeSingle();

  return normalizeRetakeFee(data?.value) ?? DEFAULT_RETAKE_FEE_PER_UNIT;
}

interface HistoryRow {
  id: string;
  course_id: string;
  term_id: string | null;
  status: string;
  grade: string | null;
  score: number | null;
  enrolled_at: string | null;
  is_retake?: boolean | null;
  course: unknown;
  term: unknown;
}

interface RetakeOverview {
  error: string | null;
  termName: string | null;
  eligibleUnits: RetakeUnitOption[];
  currentRetakes: CurrentRetakeUnit[];
}

async function loadRetakeOverview(
  admin: ReturnType<typeof createAdminClient>,
  studentId: string,
  termId: string
): Promise<RetakeOverview> {
  const [termResult, historyResult] = await Promise.all([
    admin.from('academic_terms').select('id, name').eq('id', termId).maybeSingle(),
    admin
      .from('enrollments')
      .select(
        'id, course_id, term_id, status, grade, score, enrolled_at, is_retake, course:courses(id, code, name, credits), term:academic_terms(id, name, start_date)'
      )
      .eq('student_id', studentId)
      .order('enrolled_at', { ascending: false }),
  ]);

  if (historyResult.error) {
    const message =
      historyResult.error.code === '42703'
        ? 'Retake registration has not been enabled yet. Please contact the college administration.'
        : historyResult.error.message;
    return { error: message, termName: null, eligibleUnits: [], currentRetakes: [] };
  }

  const rows = (historyResult.data ?? []) as unknown as HistoryRow[];
  const termName = (termResult.data?.name as string | undefined) ?? null;

  const currentCourseIds = new Set<string>();
  const currentRetakes: CurrentRetakeUnit[] = [];
  const latestAttemptByCourse = new Map<string, HistoryRow>();

  for (const row of rows) {
    const course = parseRelation<{ id: string; code: string; name: string; credits: number }>(
      row.course
    );
    if (!course) continue;

    const isCurrentTerm = row.term_id === termId;
    const isCurrentActive = isCurrentTerm && (row.status === 'active' || row.status === 'pending');

    if (isCurrentActive) {
      currentCourseIds.add(row.course_id);
      if (row.is_retake) {
        currentRetakes.push({
          enrollmentId: row.id,
          courseId: row.course_id,
          code: course.code,
          name: course.name,
          status: row.status,
        });
      }
      continue;
    }

    // Previous attempts live in other terms. Skip deregistered rows and keep
    // only the most recent attempt per course (rows are newest first).
    if (isCurrentTerm) continue;
    if (row.status === 'deregistered' || row.status === 'dropped') continue;
    if (row.status !== 'active' && row.status !== 'pending' && row.status !== 'completed') {
      continue;
    }

    if (!latestAttemptByCourse.has(row.course_id)) {
      latestAttemptByCourse.set(row.course_id, row);
    }
  }

  const eligibleUnits: RetakeUnitOption[] = [];
  for (const [courseId, row] of latestAttemptByCourse.entries()) {
    if (currentCourseIds.has(courseId)) continue;

    const course = parseRelation<{ id: string; code: string; name: string; credits: number }>(
      row.course
    );
    const term = parseRelation<{ name: string }>(row.term);
    if (!course) continue;

    eligibleUnits.push({
      id: courseId,
      code: course.code,
      name: course.name,
      credits: Number(course.credits ?? 0),
      lastGrade: row.grade ?? null,
      lastScore: row.score === null || row.score === undefined ? null : Number(row.score),
      lastStatus: row.status,
      lastTermName: term?.name ?? null,
    });
  }

  eligibleUnits.sort((a, b) => a.code.localeCompare(b.code));
  currentRetakes.sort((a, b) => a.code.localeCompare(b.code));

  return { error: null, termName, eligibleUnits, currentRetakes };
}

export async function getMyRetakeData(): Promise<StudentRetakeData> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return { needsRegistration: true };

  const resolved = await resolvePortalStudent(supabase, user);
  if (resolved.error) {
    return {
      needsRegistration: false,
      termId: null,
      termName: null,
      feePerUnit: DEFAULT_RETAKE_FEE_PER_UNIT,
      eligibleUnits: [],
      currentRetakes: [],
      error: resolved.error,
    };
  }
  if (!resolved.student) return { needsRegistration: true };

  const admin = createAdminClient();
  const feePerUnit = await readRetakeFee(admin);
  const termId = await getCurrentAcademicTermId();

  if (!termId) {
    return {
      needsRegistration: false,
      termId: null,
      termName: null,
      feePerUnit,
      eligibleUnits: [],
      currentRetakes: [],
      error: 'No current academic term is set. Please contact the college.',
    };
  }

  const overview = await loadRetakeOverview(admin, resolved.student.id, termId);
  if (overview.error) {
    return {
      needsRegistration: false,
      termId,
      termName: null,
      feePerUnit,
      eligibleUnits: [],
      currentRetakes: [],
      error: overview.error,
    };
  }

  return {
    needsRegistration: false,
    termId,
    termName: overview.termName,
    feePerUnit,
    eligibleUnits: overview.eligibleUnits,
    currentRetakes: overview.currentRetakes,
    error: null,
  };
}

export async function registerRetakeUnits(courseIds: string[]) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return { error: 'You must be signed in.' };

  const resolved = await resolvePortalStudent(supabase, user);
  if (resolved.error) return { error: resolved.error };
  if (!resolved.student) return { error: 'Complete your student registration first.' };

  const student = resolved.student;
  if (student.status !== 'active') {
    return { error: 'Your account is not active. Contact the college administration.' };
  }

  const termId = await getCurrentAcademicTermId();
  if (!termId) return { error: 'No current academic term is set. Please contact the college.' };

  const normalized = Array.from(
    new Set((courseIds ?? []).filter(Boolean).map(String))
  );
  if (normalized.length === 0) {
    return { error: 'Select at least one unit to retake.' };
  }

  const admin = createAdminClient();
  const feePerUnit = await readRetakeFee(admin);

  const overview = await loadRetakeOverview(admin, student.id, termId);
  if (overview.error) return { error: overview.error };

  const eligibleMap = new Map(overview.eligibleUnits.map((unit) => [unit.id, unit]));
  const invalid = normalized.filter((id) => !eligibleMap.has(id));
  if (invalid.length > 0) {
    return {
      error:
        'One or more selected units are not eligible for retake. Only previously attempted units that are not already on your current registration can be retaken.',
    };
  }

  // Re-check for an in-flight duplicate registration.
  const { data: existingActive, error: existingError } = await admin
    .from('enrollments')
    .select('id, course_id')
    .eq('student_id', student.id)
    .eq('term_id', termId)
    .in('course_id', normalized)
    .in('status', ['active', 'pending']);

  if (existingError) return { error: existingError.message };

  const activeCourseIds = new Set(
    (existingActive ?? []).map((row) => row.course_id as string)
  );
  const toAdd = normalized.filter((id) => !activeCourseIds.has(id));
  if (toAdd.length === 0) {
    return { error: 'You are already registered to retake the selected units.' };
  }

  // A unit deregistered earlier in this term can be reactivated as a retake.
  const { data: deregisteredRows, error: deregisteredError } = await admin
    .from('enrollments')
    .select('id, course_id')
    .eq('student_id', student.id)
    .eq('term_id', termId)
    .in('course_id', toAdd)
    .eq('status', 'deregistered');

  if (deregisteredError) return { error: deregisteredError.message };

  const deregisteredByCourse = new Map(
    (deregisteredRows ?? []).map((row) => [row.course_id as string, row.id as string])
  );

  if (deregisteredByCourse.size > 0) {
    const { error: reactivateError } = await admin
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
      .in('id', Array.from(deregisteredByCourse.values()));

    if (reactivateError) return { error: reactivateError.message };
  }

  const trulyNew = toAdd.filter((id) => !deregisteredByCourse.has(id));
  if (trulyNew.length > 0) {
    const { error: insertError } = await admin.from('enrollments').insert(
      trulyNew.map((courseId) => ({
        student_id: student.id,
        term_id: termId,
        course_id: courseId,
        status: 'active',
        is_retake: true,
      }))
    );

    if (insertError) {
      if (insertError.code === '23505') {
        return { error: 'You are already registered for one or more of these units.' };
      }
      return { error: insertError.message };
    }
  }

  // Load the saved retake enrollments so each billing item references its row.
  const { data: savedRows, error: savedError } = await admin
    .from('enrollments')
    .select('id, course_id, status, course:courses(code, name)')
    .eq('student_id', student.id)
    .eq('term_id', termId)
    .in('course_id', toAdd)
    .in('status', ['active', 'pending'])
    .eq('is_retake', true);

  if (savedError) return { error: savedError.message };

  const billable: RetakeBillableEnrollment[] = [];
  for (const row of savedRows ?? []) {
    const courseId = row.course_id as string;
    const option = eligibleMap.get(courseId);
    const course = parseRelation<{ code: string; name: string }>(row.course);
    const code = course?.code ?? option?.code;
    const name = course?.name ?? option?.name;
    if (!code || !name) continue;

    billable.push({
      enrollmentId: row.id as string,
      courseId,
      code,
      name,
    });
  }

  let feePaymentId: string | null = null;
  let newUnitsFee = 0;

  if (billable.length > 0 && feePerUnit > 0) {
    const invoiceResult = await createRetakeFeeInvoice(admin, {
      studentId: student.id,
      termId,
      feePerUnit,
      enrollments: billable,
    });

    if (invoiceResult && 'error' in invoiceResult) {
      return {
        error: `Your retake units were registered, but the fee invoice could not be created: ${invoiceResult.error}. Please contact the college administration.`,
      };
    }
    if (invoiceResult && 'feePaymentId' in invoiceResult) {
      feePaymentId = invoiceResult.feePaymentId;
      newUnitsFee = invoiceResult.chargedAmount;
    }
  }

  revalidatePath('/student');
  revalidatePath('/student/retake');
  revalidatePath('/student/fees');
  revalidatePath('/student/enroll');
  revalidatePath('/student/exam-results');

  after(() => {
    revalidatePath('/dashboard/enrollments');
    revalidatePath('/dashboard/fees');
    revalidatePath(`/dashboard/students/${student.id}`);
  });

  for (const courseId of toAdd) {
    const option = eligibleMap.get(courseId);
    if (!option) continue;
    await logAudit({
      action: 'create',
      module: 'enrollments',
      entityType: 'enrollment',
      entityId: student.id,
      entityName: `${student.first_name} ${student.last_name}`,
      details: `Student registered unit retake: ${option.code} - ${option.name} (KES ${feePerUnit} per unit)`,
      newValue: {
        course: option.code,
        name: option.name,
        is_retake: true,
        fee_per_unit: feePerUnit,
      },
      actorType: 'STUDENT',
    });
  }

  return {
    success: true,
    addedCount: toAdd.length,
    feePerUnit,
    newUnitsFee,
    feePaymentId,
    units: toAdd.map((id) => {
      const option = eligibleMap.get(id)!;
      return { code: option.code, name: option.name, fee: feePerUnit };
    }),
  };
}
