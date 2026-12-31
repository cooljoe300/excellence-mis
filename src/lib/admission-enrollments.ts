import type { createAdminClient } from '@/lib/supabase/admin';

type AdminClient = ReturnType<typeof createAdminClient>;

export interface AdmissionSelectedUnitInfo {
  id: string;
  code: string;
  name: string;
  unit_fee: number;
  isRetake: boolean;
}

interface ApplicationRow {
  selected_units?: unknown;
  applicant_type?: string | null;
}

interface EnrollmentRow {
  id: string;
  course_id: string;
  status: string;
  is_retake?: boolean | null;
}

function extractSelectedUnits(value: unknown): Array<{
  id: string;
  code: string;
  name: string;
  unit_fee: number;
}> {
  if (!Array.isArray(value)) return [];
  const units: Array<{ id: string; code: string; name: string; unit_fee: number }> = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !row.id) continue;
    units.push({
      id: row.id,
      code: typeof row.code === 'string' ? row.code : '',
      name: typeof row.name === 'string' ? row.name : '',
      unit_fee: Number(row.unit_fee ?? 0),
    });
  }
  return units;
}

/**
 * Units an admitted student chose on their online admission application.
 * These are already billed on the admission invoice, so the student portal
 * treats them as registered instead of offering them again on the register
 * units page.
 */
export async function getAdmissionSelectedUnits(
  admin: AdminClient,
  studentId: string
): Promise<{ selectedUnits: AdmissionSelectedUnitInfo[]; selectedByCourse: Map<string, AdmissionSelectedUnitInfo> }> {
  const selectedByCourse = new Map<string, AdmissionSelectedUnitInfo>();

  const first = await admin
    .from('admission_applications')
    .select('selected_units, applicant_type')
    .eq('student_id', studentId)
    .eq('status', 'admitted');

  let rows: ApplicationRow[] = [];
  if (first.error?.code === '42703') {
    // applicant_type column (migration 081) not applied yet.
    const fallback = await admin
      .from('admission_applications')
      .select('selected_units')
      .eq('student_id', studentId)
      .eq('status', 'admitted');
    if (fallback.error) return { selectedUnits: [], selectedByCourse };
    rows = (fallback.data ?? []) as ApplicationRow[];
  } else {
    if (first.error) return { selectedUnits: [], selectedByCourse };
    rows = (first.data ?? []) as ApplicationRow[];
  }

  for (const row of rows) {
    const isRetake = row.applicant_type === 'retake';
    for (const unit of extractSelectedUnits(row.selected_units)) {
      const existing = selectedByCourse.get(unit.id);
      if (!existing) {
        selectedByCourse.set(unit.id, { ...unit, isRetake });
        continue;
      }
      // Keep the richer snapshot and never downgrade a retake unit.
      selectedByCourse.set(unit.id, {
        id: existing.id,
        code: unit.code || existing.code,
        name: unit.name || existing.name,
        unit_fee: unit.unit_fee > 0 ? unit.unit_fee : existing.unit_fee,
        isRetake: existing.isRetake || isRetake,
      });
    }
  }

  return {
    selectedUnits: Array.from(selectedByCourse.values()),
    selectedByCourse,
  };
}

function enrollmentPriority(status: string): number {
  if (status === 'active' || status === 'pending') return 3;
  if (status === 'deregistered') return 2;
  return 1;
}

/**
 * Make sure the units chosen during admission exist as enrollments for the
 * current term and that their already-raised invoice items are linked to those
 * enrollments. Safe to call repeatedly.
 */
export async function syncAdmissionSelectedEnrollments(
  admin: AdminClient,
  studentId: string,
  termId: string
): Promise<{
  selectedUnits: AdmissionSelectedUnitInfo[];
  selectedByCourse: Map<string, AdmissionSelectedUnitInfo>;
}> {
  const admissionSelection = await getAdmissionSelectedUnits(admin, studentId);
  if (admissionSelection.selectedUnits.length === 0) {
    return admissionSelection;
  }

  const allCourseIds = admissionSelection.selectedUnits.map((unit) => unit.id);

  // Admission-selected units are billed into the term that was current when
  // the admission was finalised. Only lock/sync units billed for this term so
  // an old admission does not leak into a later academic term.
  const { data: invoices, error: invoiceError } = await admin
    .from('fee_payments')
    .select('id')
    .eq('student_id', studentId)
    .eq('term_id', termId);
  const invoiceIds = (invoices ?? []).map((invoice) => invoice.id as string);
  if (invoiceError || invoiceIds.length === 0) {
    return { selectedUnits: [], selectedByCourse: new Map() };
  }

  const { data: billedItems, error: billedError } = await admin
    .from('fee_payment_items')
    .select('course_id')
    .in('fee_payment_id', invoiceIds)
    .in('course_id', allCourseIds);
  if (billedError) {
    return { selectedUnits: [], selectedByCourse: new Map() };
  }

  const billedCourseIds = new Set(
    (billedItems ?? []).map((item) => item.course_id as string)
  );
  const selectedUnits = admissionSelection.selectedUnits.filter((unit) =>
    billedCourseIds.has(unit.id)
  );
  const selectedByCourse = new Map(
    selectedUnits.map((unit) => [unit.id, unit] as const)
  );
  if (selectedUnits.length === 0) {
    return { selectedUnits, selectedByCourse };
  }

  const courseIds = selectedUnits.map((unit) => unit.id);

  let enrollmentRows: EnrollmentRow[] = [];
  const enrollmentQuery = await admin
    .from('enrollments')
    .select('id, course_id, status, is_retake')
    .eq('student_id', studentId)
    .eq('term_id', termId)
    .in('course_id', courseIds);

  if (enrollmentQuery.error?.code === '42703') {
    // is_retake column (migration 080) not applied yet.
    const fallback = await admin
      .from('enrollments')
      .select('id, course_id, status')
      .eq('student_id', studentId)
      .eq('term_id', termId)
      .in('course_id', courseIds);
    if (fallback.error) return { selectedUnits, selectedByCourse };
    enrollmentRows = (fallback.data ?? []) as EnrollmentRow[];
  } else if (enrollmentQuery.error) {
    return { selectedUnits, selectedByCourse };
  } else {
    enrollmentRows = (enrollmentQuery.data ?? []) as EnrollmentRow[];
  }

  const enrollmentByCourse = new Map<string, EnrollmentRow>();
  for (const row of enrollmentRows) {
    const existing = enrollmentByCourse.get(row.course_id);
    if (!existing || enrollmentPriority(row.status) > enrollmentPriority(existing.status)) {
      enrollmentByCourse.set(row.course_id, row);
    }
  }

  const enrollmentIdByCourse = new Map<string, string>();

  for (const unit of selectedUnits) {
    const existing = enrollmentByCourse.get(unit.id);

    if (existing) {
      // Do not fight an explicit deregistration or completed attempt.
      if (existing.status !== 'active' && existing.status !== 'pending') continue;

      if (unit.isRetake && existing.is_retake !== true) {
        const { error } = await admin
          .from('enrollments')
          .update({ is_retake: true })
          .eq('id', existing.id);
        // Ignore a missing is_retake column; the admission billing already
        // charged the unit at the retake fee.
        if (error && error.code !== '42703') continue;
      }

      enrollmentIdByCourse.set(unit.id, existing.id);
      continue;
    }

    const insertPayload: Record<string, unknown> = {
      student_id: studentId,
      term_id: termId,
      course_id: unit.id,
      status: 'active',
    };
    if (unit.isRetake) insertPayload.is_retake = true;

    let inserted = await admin
      .from('enrollments')
      .insert(insertPayload)
      .select('id')
      .maybeSingle();

    if (inserted.error?.code === '42703' && unit.isRetake) {
      delete insertPayload.is_retake;
      inserted = await admin
        .from('enrollments')
        .insert(insertPayload)
        .select('id')
        .maybeSingle();
    }

    if (!inserted.error && inserted.data?.id) {
      enrollmentIdByCourse.set(unit.id, inserted.data.id as string);
      continue;
    }

    // Lost a race or a row already existed — use it if it is still current.
    const { data: again } = await admin
      .from('enrollments')
      .select('id, status')
      .eq('student_id', studentId)
      .eq('term_id', termId)
      .eq('course_id', unit.id)
      .maybeSingle();
    const againRow = again as { id: string; status: string } | null;
    if (againRow && (againRow.status === 'active' || againRow.status === 'pending')) {
      enrollmentIdByCourse.set(unit.id, againRow.id);
    }
  }

  if (enrollmentIdByCourse.size > 0) {
    for (const [courseId, enrollmentId] of enrollmentIdByCourse) {
      await admin
        .from('fee_payment_items')
        .update({ enrollment_id: enrollmentId })
        .in('fee_payment_id', invoiceIds)
        .eq('course_id', courseId)
        .is('enrollment_id', null);
    }
  }

  return { selectedUnits, selectedByCourse };
}
