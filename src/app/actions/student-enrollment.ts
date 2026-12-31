'use server';

import { after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';
import {
  getCurrentAcademicTermId,
  getStudentCourseIdsForTerm,
  getDeregisteredCourseIdsForTerm,
} from '@/app/actions/enrollments';
import {
  getCurriculumUnitOptions,
  resolveStudentCurriculum,
} from '@/lib/curriculum';
import {
  createFeeInvoiceForEnrollments,
  getUnbilledEnrollmentsForCourses,
} from '@/lib/enrollment-fees';
import { adjustFeesForDroppedEnrollments } from '@/lib/student-deregistration-fees';
import { logAudit } from '@/lib/audit-logger';
import { findAndLinkStudentByVerifiedEmail } from '@/lib/student-email-link';
import { syncAdmissionSelectedEnrollments } from '@/lib/admission-enrollments';

export interface UnitOption {
  id: string;
  code: string;
  name: string;
  unit_fee: number;
  credits: number;
}

function getProgramName(program: unknown): string | null {
  if (!program || typeof program !== 'object') return null;
  if (Array.isArray(program)) {
    const first = program[0];
    return first && typeof first === 'object' && 'name' in first
      ? String((first as { name: string }).name)
      : null;
  }
  return 'name' in program ? String((program as { name: string }).name) : null;
}

export async function getMyUnitEnrollmentData() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return null;

  let student;
  let studentError: { message: string } | null = null;

  // First try to find student by profile_id (for self-registered students)
  const { data: studentByProfile, error: profileError } = await supabase
    .from('students')
    .select('id, program_id, program:programs(id, name, code), profile_id')
    .eq('profile_id', user.id)
    .maybeSingle();

  if (profileError) {
    studentError = profileError;
  } else {
    student = studentByProfile;
  }

  // Fallback: Try to find an admin-registered student by verified email.
  if (!student) {
    const linked = await findAndLinkStudentByVerifiedEmail(
      user,
      'id, program_id, program:programs(id, name, code), profile_id'
    );

    if (linked.error) {
      studentError = { message: linked.error };
    } else {
      student = linked.data;
    }
  }

  if (studentError) throw new Error(studentError.message);
  if (!student) return { needsRegistration: true as const };

  const termId = await getCurrentAcademicTermId();
  if (!termId) {
    return {
      needsRegistration: false as const,
      student,
      termId: null,
      programName: getProgramName(student.program),
      units: [] as UnitOption[],
      enrolledUnitIds: [] as string[],
      deregisteredUnitIds: [] as string[],
      admissionSelectedUnits: [] as Array<{ id: string; code: string; name: string; unit_fee: number }>,
      error: 'No current academic term is set. Please contact the college.',
    };
  }

  if (!student.program_id) {
    return {
      needsRegistration: false as const,
      student,
      termId,
      programName: null,
      units: [] as UnitOption[],
      enrolledUnitIds: [] as string[],
      deregisteredUnitIds: [] as string[],
      admissionSelectedUnits: [] as Array<{ id: string; code: string; name: string; unit_fee: number }>,
      error: 'Please select your program under My Details before registering units.',
    };
  }

  const curriculumContext = await resolveStudentCurriculum(supabase, student.id);
  const curriculum = curriculumContext?.curriculum;

  if (!curriculum || curriculum.semesters.length === 0) {
    return {
      needsRegistration: false as const,
      student,
      termId,
      programName: getProgramName(student.program),
      curriculumName: curriculum?.name ?? null,
      semester: null,
      semesters: [] as number[],
      units: [] as UnitOption[],
      enrolledUnitIds: [] as string[],
      deregisteredUnitIds: [] as string[],
      admissionSelectedUnits: [] as Array<{ id: string; code: string; name: string; unit_fee: number }>,
      error:
        'No curriculum is configured for your programme yet. Please contact the college administration.',
    };
  }

  const currentSemester = Number(curriculumContext?.student.current_semester ?? 1);
  const semester = curriculum.semesters.includes(currentSemester)
    ? currentSemester
    : curriculum.semesters[0];

  // Units chosen during the admission application are already registered (and
  // billed) for the term. Make sure they exist as enrollments, then hide them
  // from the units the student can register on this page.
  let admissionSelectedUnits: Array<{ id: string; code: string; name: string; unit_fee: number }> = [];
  let admissionSelectedIds = new Set<string>();
  try {
    const admin = createAdminClient();
    const selection = await syncAdmissionSelectedEnrollments(admin, student.id, termId);
    admissionSelectedUnits = selection.selectedUnits.map((unit) => ({
      id: unit.id,
      code: unit.code,
      name: unit.name,
      unit_fee: unit.unit_fee,
    }));
    admissionSelectedIds = new Set(selection.selectedByCourse.keys());
  } catch (error) {
    console.error('Failed to sync admission-selected units:', error);
  }

  const [units, enrolledUnitIds, deregisteredUnitIds] = await Promise.all([
    getCurriculumUnitOptions(supabase, curriculum.id, semester),
    getStudentCourseIdsForTerm(student.id, termId),
    getDeregisteredCourseIdsForTerm(student.id, termId),
  ]);

  return {
    needsRegistration: false as const,
    student,
    termId,
    programName: getProgramName(student.program),
    curriculumName: curriculum.name,
    semester,
    semesters: curriculum.semesters,
    units: (units as UnitOption[]).filter((unit) => !admissionSelectedIds.has(unit.id)),
    enrolledUnitIds,
    deregisteredUnitIds: deregisteredUnitIds || [],
    admissionSelectedUnits,
    error: null,
  };
}

export async function enrollMyUnits(courseIds: string[]) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return { error: 'You must be signed in.' };

  let student;
  let studentError;

  // First try to find student by profile_id (for self-registered students)
  const { data: studentByProfile, error: profileError } = await supabase
    .from('students')
    .select('id, program_id, first_name, last_name, profile_id')
    .eq('profile_id', user.id)
    .maybeSingle();

  if (profileError) {
    studentError = profileError;
  } else {
    student = studentByProfile;
  }

  // Fallback: Try to find an admin-registered student by verified email.
  if (!student) {
    const linked = await findAndLinkStudentByVerifiedEmail(
      user,
      'id, program_id, first_name, last_name, profile_id'
    );

    if (linked.error) {
      studentError = { message: linked.error };
    } else {
      student = linked.data;
    }
  }

  if (studentError) return { error: studentError.message };
  if (!student) return { error: 'Complete your student registration first.' };
  if (!student.program_id) return { error: 'Select your program under My Details first.' };

  const termId = await getCurrentAcademicTermId();
  if (!termId) return { error: 'No current academic term is set. Please contact the college.' };

  const admin = createAdminClient();

  // Units selected during admission are already registered and billed. Keep
  // them locked server-side so they cannot be registered a second time.
  let admissionLockedIds = new Set<string>();
  try {
    const selection = await syncAdmissionSelectedEnrollments(admin, student.id, termId);
    admissionLockedIds = new Set(selection.selectedByCourse.keys());
  } catch (error) {
    console.error('Failed to sync admission-selected units:', error);
  }

  const normalized = Array.from(new Set(courseIds.filter(Boolean)));

  const lockedSelection = normalized.filter((id) => admissionLockedIds.has(id));
  if (lockedSelection.length > 0) {
    return {
      error:
        'Units selected during admission are already registered and billed. They cannot be registered again here.',
    };
  }

  const curriculumContext = await resolveStudentCurriculum(supabase, student.id);
  const curriculum = curriculumContext?.curriculum;

  if (!curriculum || curriculum.semesters.length === 0) {
    return {
      error:
        'No curriculum is configured for your programme yet. Please contact the college administration.',
    };
  }

  const currentSemester = Number(curriculumContext?.student.current_semester ?? 1);
  const semester = curriculum.semesters.includes(currentSemester)
    ? currentSemester
    : curriculum.semesters[0];

  const curriculumUnits = await getCurriculumUnitOptions(supabase, curriculum.id, semester);
  const validCourseMap = new Map(
    curriculumUnits.map((unit) => [
      unit.id,
      { id: unit.id, code: unit.code, name: unit.name, unit_fee: unit.unit_fee },
    ])
  );

  const invalid = normalized.filter((id) => !validCourseMap.has(id));
  if (invalid.length > 0) {
    return {
      error: `One or more selected units are not part of semester ${semester} in your curriculum.`,
    };
  }

  const { data: existing, error: existingError } = await supabase
    .from('enrollments')
    .select('id, course_id, grade, score')
    .eq('student_id', student.id)
    .eq('term_id', termId)
    .in('status', ['active', 'pending']);

  if (existingError) return { error: existingError.message };

  const existingByCourse = new Map((existing ?? []).map((e) => [e.course_id as string, e]));
  const desiredSet = new Set(normalized);

  const toAdd = normalized.filter(
    (id) => !existingByCourse.has(id) && !admissionLockedIds.has(id)
  );

  // Only compare against units in the student's current curriculum semester.
  // Enrollments carried over from another semester or a previous programme are
  // preserved and must not be treated as attempted deregistrations. Admission
  // selected units are also excluded because they stay registered while the
  // student adds other units.
  const currentSemesterCourseIds = new Set(validCourseMap.keys());
  const attemptedRemoval = (existing ?? [])
    .filter((e) => !desiredSet.has(e.course_id as string))
    .filter((e) => !admissionLockedIds.has(e.course_id as string))
    .filter((e) => currentSemesterCourseIds.has(e.course_id as string))
    .map((e) => e.course_id as string);

  if (attemptedRemoval.length > 0) {
    return {
      error: 'You cannot deregister units yourself. Please contact the college administration.',
    };
  }

  if (toAdd.length === 0) {
    return { error: 'You are already registered for all selected units.' };
  }

  // Check if any of the courses to add were previously deregistered
  const { data: deregisteredEnrollments } = await supabase
    .from('enrollments')
    .select('id, course_id')
    .eq('student_id', student.id)
    .eq('term_id', termId)
    .in('course_id', toAdd)
    .eq('status', 'deregistered');

  const reactivatedIds = new Set(
    (deregisteredEnrollments ?? []).map((e) => e.course_id as string)
  );
  
  // Student sessions have no UPDATE policy on enrollments, fee_payments or
  // fee_payment_items. The admin client was created earlier for the admission
  // selection sync and is reused for these validated writes so reactivating a
  // deregistered unit and re-billing update reliably.

  // Reactivate deregistered enrollments instead of creating new ones
  if (reactivatedIds.size > 0) {
    const { error: reactivateError } = await admin
      .from('enrollments')
      .update({
        status: 'active',
        deregistered_at: null,
        deregistered_by: null,
        deregistration_reason: null,
      })
      .eq('student_id', student.id)
      .eq('term_id', termId)
      .in('course_id', Array.from(reactivatedIds));
    
    if (reactivateError) return { error: reactivateError.message };
  }

  // Only insert new enrollments for courses that weren't previously deregistered
  const trulyNew = toAdd.filter((id) => !reactivatedIds.has(id));
  
  if (trulyNew.length > 0) {
    const { error: insertError } = await admin.from('enrollments').insert(
      trulyNew.map((courseId) => ({
        student_id: student.id,
        term_id: termId,
        course_id: courseId,
        status: 'active',
      }))
    );

    if (insertError) {
      // Check if it's a duplicate key error
      if (insertError.code === '23505') {
        return { error: 'You are already registered for one or more of these units.' };
      }
      return { error: insertError.message };
    }
  }

  const unbilledEnrollments = await getUnbilledEnrollmentsForCourses(
    admin,
    student.id,
    termId,
    normalized
  );

  let feePaymentId: string | null = null;
  let totalFee = 0;

  if (unbilledEnrollments.length > 0) {
    const invoiceResult = await createFeeInvoiceForEnrollments(admin, {
      studentId: student.id,
      termId,
      enrollments: unbilledEnrollments,
    });

    if (invoiceResult && 'error' in invoiceResult) return { error: invoiceResult.error };
    if (invoiceResult && 'feePaymentId' in invoiceResult) {
      feePaymentId = invoiceResult.feePaymentId;
      totalFee = invoiceResult.totalFee;
    }
  }

  revalidatePath('/student');
  revalidatePath('/student/enroll');
  revalidatePath('/student/fees');

  after(() => {
    revalidatePath('/dashboard/enrollments');
    revalidatePath('/dashboard/fees');
    revalidatePath(`/dashboard/students/${student.id}`);
  });

  // Log student unit registration
  for (const courseId of toAdd) {
    const course = validCourseMap.get(courseId);
    if (course) {
      await logAudit({
        action: 'create',
        module: 'enrollments',
        entityType: 'enrollment',
        entityId: student.id,
        entityName: `${student.first_name} ${student.last_name}`,
        details: `Student registered unit: ${course.code} - ${course.name}`,
        newValue: { course: course.code, name: course.name },
        actorType: 'STUDENT',
      });
    }
  }

  const selectedCourses = normalized.map((id) => validCourseMap.get(id)!);
  const selectedTotal = selectedCourses.reduce((sum, c) => sum + Number(c.unit_fee ?? 0), 0);

  return {
    success: true,
    addedCount: toAdd.length,
    newUnitsFee: totalFee,
    selectedTotal,
    feePaymentId,
    units: selectedCourses.map((c) => ({
      code: c.code,
      name: c.name,
      unit_fee: Number(c.unit_fee ?? 0),
    })),
  };
}

export async function getMyEnrollmentsWithFees() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return null;

  const { data: student } = await supabase
    .from('students')
    .select('id')
    .eq('profile_id', user.id)
    .maybeSingle();

  if (!student) return null;

  const termId = await getCurrentAcademicTermId();

  let enrollmentsQuery = supabase
    .from('enrollments')
    .select('*, course:courses(id, code, name, unit_fee), term:academic_terms(name)')
    .eq('student_id', student.id)
    .order('enrolled_at', { ascending: false });

  if (termId) {
    enrollmentsQuery = enrollmentsQuery.eq('term_id', termId);
  }

  const { data: enrollments } = await enrollmentsQuery;

  const { data: fees } = await supabase
    .from('fee_payments')
    .select('*, items:fee_payment_items(*, course:courses(code, name))')
    .eq('student_id', student.id)
    .order('created_at', { ascending: false })
    .limit(5);

  return { enrollments: enrollments ?? [], fees: fees ?? [] };
}

export async function deregisterMyUnit(courseId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return { error: 'You must be signed in.' };

  let student;
  let studentError;

  // Find student by profile_id
  const { data: studentByProfile, error: profileError } = await supabase
    .from('students')
    .select('id, first_name, last_name, status')
    .eq('profile_id', user.id)
    .maybeSingle();

  if (profileError) {
    studentError = profileError;
  } else {
    student = studentByProfile;
  }

  // Fallback: Try to find an admin-registered student by verified email.
  if (!student) {
    const linked = await findAndLinkStudentByVerifiedEmail(
      user,
      'id, first_name, last_name, status'
    );

    if (linked.error) {
      studentError = { message: linked.error };
    } else {
      student = linked.data;
    }
  }

  if (studentError) return { error: studentError.message };
  if (!student) return { error: 'Student record not found.' };

  // Check student status
  if (student.status !== 'active') {
    return { error: 'Your account is not active. Contact the college administration.' };
  }

  const termId = await getCurrentAcademicTermId();
  if (!termId) return { error: 'No current academic term is set. Contact the college.' };

  // Get the enrollment record
  const { data: enrollment, error: enrollmentError } = await supabase
    .from('enrollments')
    .select('id, course_id, grade, score, course:courses(code, name)')
    .eq('student_id', student.id)
    .eq('term_id', termId)
    .eq('course_id', courseId)
    .in('status', ['active', 'pending'])
    .maybeSingle();

  if (enrollmentError) return { error: enrollmentError.message };
  if (!enrollment) return { error: 'This unit is not on your current registration.' };

  // Check if grades are recorded
  if (enrollment.grade != null || enrollment.score != null) {
    return { error: 'Units with grades recorded cannot be deregistered. Contact the college administration.' };
  }

  // Get current user ID for tracking
  const currentUserId = user?.id;
  const admin = createAdminClient();

  // Adjust fees before deregistering
  const feeResult = await adjustFeesForDroppedEnrollments(
    admin,
    [enrollment.id as string],
    currentUserId,
    'Student self-deregistration'
  );
  if ('error' in feeResult) return { error: feeResult.error };

  // Mark enrollment as deregistered
  const { error: updateError } = await admin
    .from('enrollments')
    .update({
      status: 'deregistered',
      deregistered_at: new Date().toISOString(),
      deregistered_by: currentUserId,
      deregistration_reason: 'Student self-deregistration',
    })
    .eq('id', enrollment.id);

  if (updateError) return { error: updateError.message };

  // Log the deregistration
  const course = enrollment.course as { code: string; name: string } | { code: string; name: string }[] | null;
  const courseData = Array.isArray(course) ? course[0] : course;
  if (courseData) {
    await logAudit({
      action: 'deregister',
      module: 'enrollments',
      entityType: 'enrollment',
      entityId: enrollment.id,
      entityName: `${student.first_name} ${student.last_name} - ${courseData.code}: ${courseData.name}`,
      details: `Student self-deregistered unit: ${courseData.code} - ${courseData.name}`,
      previousValue: { status: 'active' },
      newValue: { status: 'deregistered' },
      actorType: 'STUDENT',
    });
  }

  revalidatePath('/student');
  revalidatePath('/student/enroll');
  revalidatePath('/student/fees');
  revalidatePath('/dashboard/enrollments');
  revalidatePath('/dashboard/fees');
  revalidatePath(`/dashboard/students/${student.id}`);

  return { success: true };
}
