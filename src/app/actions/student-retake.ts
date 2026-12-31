'use server';

import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentAcademicTermId } from '@/app/actions/enrollments';
import { findAndLinkStudentByVerifiedEmail } from '@/lib/student-email-link';
import { logAudit } from '@/lib/audit-logger';
import {
  getCurriculumUnitOptions,
  resolveStudentCurriculum,
} from '@/lib/curriculum';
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
  /** Where this retake option comes from. */
  source?: 'attempt' | 'approved_application' | 'programme';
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
  provisional?: boolean | null;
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
    'id, first_name, last_name, status, program_id, profile_id, provisional';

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

interface ApprovedRetakeApplication {
  id: string;
  application_number: string | null;
  selected_units: unknown;
  program_id: string | null;
  curriculum_id: string | null;
}

interface SelectedUnitSnapshot {
  id: string;
  semester: number | null;
}

function extractSelectedUnitSnapshots(value: unknown): SelectedUnitSnapshot[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const units: SelectedUnitSnapshot[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const id = (entry as { id?: unknown }).id;
    if (typeof id !== 'string' || !id.trim() || seen.has(id)) continue;
    const rawSemester = (entry as { semester?: unknown }).semester;
    const semester = Number(rawSemester);
    seen.add(id);
    units.push({
      id,
      semester: Number.isFinite(semester) && semester > 0 ? semester : null,
    });
  }
  return units;
}

/**
 * Find the student's latest approved retake application. Students admitted
 * through a retake application can add further retake units from their portal
 * account without submitting a new application.
 */
async function loadApprovedRetakeApplication(
  admin: ReturnType<typeof createAdminClient>,
  studentId: string
): Promise<ApprovedRetakeApplication | null> {
  const baseSelect = 'id, application_number, selected_units, program_id, curriculum_id';

  const primary = await admin
    .from('admission_applications')
    .select(`${baseSelect}, retake_review_status`)
    .eq('student_id', studentId)
    .eq('applicant_type', 'retake')
    .eq('status', 'admitted')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let data: Record<string, unknown> | null = null;
  if (!primary.error) {
    data = (primary.data as Record<string, unknown> | null) ?? null;
  } else {
    // Support databases where migration 083 has not been applied yet.
    const fallback = await admin
      .from('admission_applications')
      .select(baseSelect)
      .eq('student_id', studentId)
      .eq('applicant_type', 'retake')
      .eq('status', 'admitted')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (fallback.error) return null;
    data = (fallback.data as Record<string, unknown> | null) ?? null;
  }

  if (!data) return null;

  const reviewStatus =
    typeof data.retake_review_status === 'string' ? data.retake_review_status : null;
  if (reviewStatus && reviewStatus !== 'approved') return null;

  return {
    id: String(data.id),
    application_number:
      typeof data.application_number === 'string' ? data.application_number : null,
    selected_units: data.selected_units ?? null,
    program_id: typeof data.program_id === 'string' ? data.program_id : null,
    curriculum_id: typeof data.curriculum_id === 'string' ? data.curriculum_id : null,
  };
}

function isRetakeFeeInvoice(description: unknown): boolean {
  return (
    typeof description === 'string' &&
    description.toLowerCase().includes('retake fees')
  );
}

/**
 * Retake units from an approved application are billed immediately, before
 * the student has an enrollment row. When the student opens the retake page
 * (or registers another unit) make sure those billed units exist as current
 * retake enrollments and link their existing fee items, so they are not
 * charged twice and show up under "Retakes registered this term".
 */
async function syncApprovedRetakeApplicationUnits(
  admin: ReturnType<typeof createAdminClient>,
  studentId: string,
  termId: string,
  application: ApprovedRetakeApplication | null
): Promise<void> {
  if (!application) return;
  const courseIds = extractSelectedUnitSnapshots(application.selected_units).map(
    (unit) => unit.id
  );
  if (courseIds.length === 0) return;

  try {
    const { data: invoices } = await admin
      .from('fee_payments')
      .select('id, description')
      .eq('student_id', studentId)
      .eq('term_id', termId);

    const retakeInvoiceIds = (invoices ?? [])
      .filter((invoice) => isRetakeFeeInvoice(invoice.description))
      .map((invoice) => invoice.id as string);
    if (retakeInvoiceIds.length === 0) return;

    const { data: items } = await admin
      .from('fee_payment_items')
      .select('id, course_id, enrollment_id')
      .in('fee_payment_id', retakeInvoiceIds)
      .in('course_id', courseIds);
    if (!items || items.length === 0) return;

    const { data: termEnrollments } = await admin
      .from('enrollments')
      .select('id, course_id, status, is_retake')
      .eq('student_id', studentId)
      .eq('term_id', termId)
      .in('course_id', courseIds);

    const enrollmentByCourse = new Map<
      string,
      { id: string; course_id: string; status: string; is_retake?: boolean | null }
    >();
    for (const row of (termEnrollments ?? []) as Array<{
      id: string;
      course_id: string;
      status: string;
      is_retake?: boolean | null;
    }>) {
      const existing = enrollmentByCourse.get(row.course_id);
      if (!existing || (existing.status === 'deregistered' && row.status !== 'deregistered')) {
        enrollmentByCourse.set(row.course_id, row);
      }
    }

    for (const item of items) {
      const courseId = typeof item.course_id === 'string' ? item.course_id : null;
      if (!courseId) continue;
      const enrollment = enrollmentByCourse.get(courseId);
      let enrollmentId: string | null = enrollment?.id ?? null;

      if (enrollment && (enrollment.status === 'active' || enrollment.status === 'pending')) {
        if (!enrollment.is_retake) {
          const { error } = await admin
            .from('enrollments')
            .update({ is_retake: true })
            .eq('id', enrollment.id);
          if (error) continue;
          enrollment.is_retake = true;
        }
      } else if (enrollment && enrollment.status === 'deregistered') {
        const { data: reactivated, error } = await admin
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
          .eq('id', enrollment.id)
          .select('id')
          .maybeSingle();
        if (error || !reactivated) continue;
        enrollmentId = reactivated.id as string;
      } else {
        const { data: inserted, error } = await admin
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
        if (error || !inserted) continue;
        enrollmentId = inserted.id as string;
        enrollmentByCourse.set(courseId, {
          id: enrollmentId,
          course_id: courseId,
          status: 'active',
          is_retake: true,
        });
      }

      if (enrollmentId && !item.enrollment_id) {
        await admin
          .from('fee_payment_items')
          .update({ enrollment_id: enrollmentId })
          .eq('id', item.id as string);
      }
    }
  } catch {
    // Best-effort repair; the page still renders and registration can retry.
  }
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
  termId: string,
  approvedApplication: ApprovedRetakeApplication | null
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
      source: 'attempt',
    });
  }

  // A student admitted through an approved retake application may add further
  // retake units in their account. Their application units are eligible even
  // when no previous enrollment records exist, and other units in the same
  // curriculum semester can be added without submitting another application.
  if (approvedApplication) {
    const snapshots = extractSelectedUnitSnapshots(approvedApplication.selected_units);
    const snapshotIds = snapshots.map((unit) => unit.id);
    const existingIds = new Set(eligibleUnits.map((unit) => unit.id));

    if (snapshotIds.length > 0) {
      const { data: appCourses } = await admin
        .from('courses')
        .select('id, code, name, credits')
        .in('id', snapshotIds);
      const courseById = new Map(
        (appCourses ?? []).map((course) => [
          course.id as string,
          course as { id: string; code: string; name: string; credits?: number | null },
        ])
      );

      for (const id of snapshotIds) {
        if (currentCourseIds.has(id) || existingIds.has(id)) continue;
        const course = courseById.get(id);
        if (!course) continue;
        eligibleUnits.push({
          id,
          code: String(course.code),
          name: String(course.name),
          credits: Number(course.credits ?? 0),
          lastGrade: null,
          lastScore: null,
          lastStatus: 'approved',
          lastTermName: null,
          source: 'approved_application',
        });
        existingIds.add(id);
      }
    }

    try {
      const context = await resolveStudentCurriculum(admin, studentId);
      const curriculum = context?.curriculum;
      if (curriculum && curriculum.semesters.length > 0) {
        const snapshotSemesters = Array.from(
          new Set(
            snapshots
              .map((unit) => unit.semester)
              .filter((semester): semester is number => semester !== null)
          )
        ).filter((semester) => curriculum.semesters.includes(semester));
        const studentSemester = Number(context?.student.current_semester ?? 0);
        const fallbackSemester = curriculum.semesters.includes(studentSemester)
          ? studentSemester
          : curriculum.semesters[0];
        const semesters =
          snapshotSemesters.length > 0 ? snapshotSemesters : [fallbackSemester];

        for (const semester of semesters) {
          const programmeUnits = await getCurriculumUnitOptions(
            admin,
            curriculum.id,
            semester
          );
          for (const unit of programmeUnits) {
            if (currentCourseIds.has(unit.id) || existingIds.has(unit.id)) continue;
            eligibleUnits.push({
              id: unit.id,
              code: unit.code,
              name: unit.name,
              credits: Number(unit.credits ?? 0),
              lastGrade: null,
              lastScore: null,
              lastStatus: 'approved',
              lastTermName: null,
              source: 'programme',
            });
            existingIds.add(unit.id);
          }
        }
      }
    } catch {
      // Programme units are optional; eligible application/attempt units still load.
    }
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

  const approvedApplication = await loadApprovedRetakeApplication(admin, resolved.student.id);
  if (approvedApplication) {
    await syncApprovedRetakeApplicationUnits(admin, resolved.student.id, termId, approvedApplication);
  }

  const overview = await loadRetakeOverview(
    admin,
    resolved.student.id,
    termId,
    approvedApplication
  );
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

  const termId = await getCurrentAcademicTermId();
  if (!termId) return { error: 'No current academic term is set. Please contact the college.' };

  const admin = createAdminClient();
  const approvedApplication = await loadApprovedRetakeApplication(admin, student.id);
  const isProvisionalRetakeAccount =
    approvedApplication !== null &&
    student.provisional === true &&
    student.status === 'inactive';

  if (student.status !== 'active' && !isProvisionalRetakeAccount) {
    return { error: 'Your account is not active. Contact the college administration.' };
  }

  const normalized = Array.from(
    new Set((courseIds ?? []).filter(Boolean).map(String))
  );
  if (normalized.length === 0) {
    return { error: 'Select at least one unit to retake.' };
  }

  const feePerUnit = await readRetakeFee(admin);

  if (approvedApplication) {
    await syncApprovedRetakeApplicationUnits(admin, student.id, termId, approvedApplication);
  }

  const overview = await loadRetakeOverview(admin, student.id, termId, approvedApplication);
  if (overview.error) return { error: overview.error };

  const eligibleMap = new Map(overview.eligibleUnits.map((unit) => [unit.id, unit]));
  const invalid = normalized.filter((id) => !eligibleMap.has(id));
  if (invalid.length > 0) {
    return {
      error:
        'One or more selected units are not eligible for retake. Select a previously attempted unit, an approved retake application unit, or a programme unit available under your approved retake application.',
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
