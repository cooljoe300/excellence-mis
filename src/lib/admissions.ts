import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeKenyanPhone } from '@/lib/mpesa';
import { normalizeEmail } from '@/lib/email';
import { findStudentsByEmail } from '@/lib/student-email';
import { getCurriculaForProgramIds } from '@/lib/curriculum';
import type { Intake, Program, Student } from '@/lib/types';
import {
  ADMISSION_FEE,
  ADMISSION_FEE_LABEL,
  ADMISSION_RESULT_SLIP_BUCKET,
  resolveRetakeReviewStatus,
  type AdmissionApplication,
  type AdmissionPayment,
  type AdmissionSelectedUnit,
  type AdmissionUnitOption,
} from '@/lib/admissions-constants';
import { isAdmissionFeeInvoice } from '@/lib/fee-money';
import {
  DEFAULT_RETAKE_FEE_PER_UNIT,
  RETAKE_FEE_KEY,
  normalizeRetakeFee,
} from '@/lib/system-settings';
import { syncAdmissionSelectedEnrollments } from '@/lib/admission-enrollments';

export * from '@/lib/admissions-constants';

export type {
  AdmissionApplication,
  AdmissionPayment,
  AdmissionSelectedUnit,
  AdmissionStatus,
  AdmissionPaymentStatus,
  AdmissionUnitOption,
} from '@/lib/admissions-constants';

/* ------------------------------------------------------------------ */
/* Signed access tokens                                                */
/* ------------------------------------------------------------------ */

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 14;

// The service-role key is already a server-only secret and is required for
// admissions to work at all, so it is a safe fallback when a dedicated
// signing secret has not been configured.
function tokenSecret() {
  return (
    process.env.ADMISSIONS_TOKEN_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    'admissions-development-secret'
  );
}

function signPayload(payload: string) {
  return createHmac('sha256', tokenSecret()).update(payload).digest('base64url');
}

export function createApplicationToken(applicationId: string) {
  const payload = Buffer.from(
    JSON.stringify({ a: applicationId, e: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS })
  ).toString('base64url');
  return `${payload}.${signPayload(payload)}`;
}

export function verifyApplicationToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;

  const expected = signPayload(payload);
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      a?: string;
      e?: number;
    };
    if (!decoded.a || !decoded.e) return null;
    if (decoded.e < Math.floor(Date.now() / 1000)) return null;
    return decoded.a;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* References and formatting                                           */
/* ------------------------------------------------------------------ */

const APPLICATION_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateApplicationNumber() {
  let suffix = '';
  for (let index = 0; index < 6; index += 1) {
    suffix += APPLICATION_ALPHABET[randomInt(0, APPLICATION_ALPHABET.length)];
  }
  // 12 characters: safe for M-Pesa Paybill account fields.
  return `EOC${String(new Date().getFullYear()).slice(-2)}-${suffix}`;
}

export function normalizePhoneForMatch(value: string) {
  return normalizeKenyanPhone(value) ?? value.replace(/[\s()-]/g, '').trim();
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export async function getPublicProgrammes(): Promise<Program[]> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('programs')
      .select('*')
      .eq('is_active', true)
      .order('name');
    return (data ?? []) as Program[];
  } catch {
    return [];
  }
}

export async function getPublicIntakes(): Promise<Intake[]> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('intakes')
      .select('*')
      .eq('is_active', true)
      .order('is_current', { ascending: false })
      .order('start_date', { ascending: false });
    return (data ?? []) as Intake[];
  } catch {
    return [];
  }
}

export type ProgrammeUnitMap = Record<string, AdmissionUnitOption[]>;

/**
 * First-semester units for each programme's active curriculum. New applicants
 * start in that semester, which matches how unit registration works once they
 * are admitted.
 */
export async function getPublicProgrammeUnits(
  programIds?: string[]
): Promise<ProgrammeUnitMap> {
  try {
    const requested = (programIds ?? []).filter(Boolean);
    const ids =
      requested.length > 0
        ? Array.from(new Set(requested))
        : (await getPublicProgrammes()).map((program) => program.id);
    if (ids.length === 0) return {};

    const admin = createAdminClient();
    const curricula = await getCurriculaForProgramIds(admin, ids, true);

    const byProgram = new Map<string, typeof curricula>();
    for (const curriculum of curricula) {
      const list = byProgram.get(curriculum.program_id) ?? [];
      list.push(curriculum);
      byProgram.set(curriculum.program_id, list);
    }

    const map: ProgrammeUnitMap = {};
    for (const [programId, versions] of byProgram) {
      // Prefer the newest curriculum that actually has units configured.
      const curriculum = versions.find((version) => version.semesters.length > 0);
      if (!curriculum) continue;

      const semester = curriculum.semesters[0];
      map[programId] = curriculum.units
        .filter((unit) => unit.semester === semester && unit.course)
        .map((unit) => ({
          id: unit.course!.id,
          curriculum_id: curriculum.id,
          code: unit.course!.code,
          name: unit.course!.name,
          credits: Number(unit.course!.credits ?? 0),
          unit_fee: Number(unit.course!.unit_fee ?? 0),
          semester: unit.semester,
        }));
    }

    return map;
  } catch {
    return {};
  }
}

/**
 * Unit fees are billed from the live course schedule, so any selected-unit
 * snapshots returned to the UI must show the current course fee/name too.
 */
async function hydrateSelectedUnitsWithLiveFees(
  admin: ReturnType<typeof createAdminClient>,
  units: AdmissionSelectedUnit[] | null | undefined
): Promise<AdmissionSelectedUnit[]> {
  const list = Array.isArray(units) ? units : [];
  const courseIds = Array.from(new Set(list.map((unit) => unit.id).filter(Boolean)));
  if (courseIds.length === 0) return list;

  try {
    const { data: courses, error } = await admin
      .from('courses')
      .select('id, code, name, unit_fee')
      .in('id', courseIds);
    if (error || !courses?.length) return list;

    const courseById = new Map(
      courses.map((course) => [
        course.id as string,
        course as { id: string; code: string; name: string; unit_fee: number | null },
      ])
    );

    return list.map((unit) => {
      const course = courseById.get(unit.id);
      if (!course) return unit;
      return {
        ...unit,
        code: course.code ?? unit.code,
        name: course.name ?? unit.name,
        unit_fee: Number(course.unit_fee ?? unit.unit_fee ?? 0),
      };
    });
  } catch {
    return list;
  }
}

export async function getApplicationByNumber(
  applicationNumber: string
): Promise<AdmissionApplication | null> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('admission_applications')
      .select(
        '*, program:programs(id, name, code, tuition_fee, duration_months), intake:intakes(id, name, code)'
      )
      .eq('application_number', applicationNumber.toUpperCase().trim())
      .maybeSingle();
    if (!data) return null;
    const application = data as AdmissionApplication;
    return {
      ...application,
      selected_units: await hydrateSelectedUnitsWithLiveFees(admin, application.selected_units),
    };
  } catch {
    return null;
  }
}

export async function getApplicationById(id: string): Promise<AdmissionApplication | null> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('admission_applications')
      .select(
        '*, program:programs(id, name, code, tuition_fee, duration_months), intake:intakes(id, name, code)'
      )
      .eq('id', id)
      .maybeSingle();
    if (!data) return null;
    const application = data as AdmissionApplication;
    return {
      ...application,
      selected_units: await hydrateSelectedUnitsWithLiveFees(admin, application.selected_units),
    };
  } catch {
    return null;
  }
}

export async function getApplicationPayments(applicationId: string) {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('admission_application_payments')
      .select('*')
      .eq('application_id', applicationId)
      .order('created_at', { ascending: false });
    return (data ?? []) as AdmissionPayment[];
  } catch {
    return [];
  }
}

/**
 * Generate a short-lived signed URL for a retake result slip in the private
 * admission-documents bucket. Only call this after verifying the caller is
 * staff; the URL is not stored in the database.
 */
export async function getRetakeResultSlipSignedUrl(path: string | null | undefined) {
  if (!path) return null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.storage
      .from(ADMISSION_RESULT_SLIP_BUCKET)
      .createSignedUrl(path, 60 * 15);
    if (error) return null;
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}

export async function getAdmissionStudent(application: AdmissionApplication) {
  if (!application.student_id) return null;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('students')
      .select('*, program:programs(*), intake:intakes(*)')
      .eq('id', application.student_id)
      .maybeSingle();
    return (data as Student | null) ?? null;
  } catch {
    return null;
  }
}

/**
 * Units chosen when the student applied, used on the admission letter until
 * the student has real enrollments.
 */
export async function getSelectedUnitsForStudent(studentId: string): Promise<{
  units: AdmissionSelectedUnit[];
  admissionFee: number;
  isRetake: boolean;
  retakeFeePerUnit: number;
}> {
  try {
    const admin = createAdminClient();
    const primary = await admin
      .from('admission_applications')
      .select('selected_units, admission_fee, applicant_type')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    let data: {
      selected_units?: unknown;
      admission_fee?: number | string | null;
      applicant_type?: string | null;
    } | null = primary.data;

    if (primary.error) {
      // Support databases where migration 081 (applicant_type) has not been
      // applied yet so first-time admission letters keep working.
      const fallback = await admin
        .from('admission_applications')
        .select('selected_units, admission_fee')
        .eq('student_id', studentId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      data = fallback.data
        ? { ...fallback.data, applicant_type: 'first_time' }
        : null;
    }

    const rawUnits = Array.isArray(data?.selected_units)
      ? (data!.selected_units as AdmissionSelectedUnit[])
      : [];
    const units = await hydrateSelectedUnitsWithLiveFees(admin, rawUnits);
    const isRetake = data?.applicant_type === 'retake';
    const retakeFeePerUnit = isRetake ? await readRetakeFeePerUnit(admin) : 0;

    return {
      units,
      admissionFee: Number(data?.admission_fee ?? ADMISSION_FEE),
      isRetake,
      retakeFeePerUnit,
    };
  } catch {
    return {
      units: [],
      admissionFee: ADMISSION_FEE,
      isRetake: false,
      retakeFeePerUnit: 0,
    };
  }
}

export interface AdmissionFeeSummary {
  billed: number;
  paid: number;
  balance: number;
  termName: string | null;
  unitCount: number;
}

/**
 * What an admitted applicant still owes for the units chosen on the
 * application. This is the money that turns them from an offer holder into a
 * registered student.
 */
export async function getAdmissionFeeSummary(
  studentId: string
): Promise<AdmissionFeeSummary> {
  const empty: AdmissionFeeSummary = {
    billed: 0,
    paid: 0,
    balance: 0,
    termName: null,
    unitCount: 0,
  };

  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('fee_payments')
      .select(
        'amount, amount_paid, status, description, term:academic_terms(name), items:fee_payment_items(id)'
      )
      .eq('student_id', studentId);

    const invoices = ((data ?? []) as Array<{
      amount: number;
      amount_paid: number;
      status: string;
      description?: string | null;
      term?: { name?: string } | { name?: string }[] | null;
      items?: Array<{ id: string }> | null;
    }>).filter((invoice) => !isAdmissionFeeInvoice(invoice));
    if (invoices.length === 0) return empty;

    const billable = invoices.filter((invoice) => invoice.status !== 'waived');
    const billed = billable.reduce((sum, invoice) => sum + Number(invoice.amount ?? 0), 0);
    const paid = billable.reduce((sum, invoice) => sum + Number(invoice.amount_paid ?? 0), 0);
    const termSource = invoices[0]?.term;
    const term = Array.isArray(termSource) ? termSource[0] : termSource;

    return {
      billed,
      paid,
      balance: Math.max(billed - paid, 0),
      termName: term?.name ?? null,
      unitCount: invoices.reduce((sum, invoice) => sum + (invoice.items?.length ?? 0), 0),
    };
  } catch {
    return empty;
  }
}

/* ------------------------------------------------------------------ */
/* Finalisation: payment verified -> student record + letter           */
/* ------------------------------------------------------------------ */

/**
 * Read the admin-configurable per-unit retake fee. Falls back to the seeded
 * default when the setting has not been created yet.
 */
async function readRetakeFeePerUnit(
  admin: ReturnType<typeof createAdminClient>
): Promise<number> {
  try {
    const { data, error } = await admin
      .from('system_settings')
      .select('value')
      .eq('key', RETAKE_FEE_KEY)
      .maybeSingle();
    if (!error) {
      const fee = normalizeRetakeFee(data?.value);
      if (fee !== null) return fee;
    }
  } catch {
    // Fall through to the configured default below.
  }
  return DEFAULT_RETAKE_FEE_PER_UNIT;
}

/**
 * Public helper for the online application form: returns the configured
 * per-unit retake fee, falling back to the seeded default.
 */
export async function getPublicRetakeFeePerUnit(): Promise<number> {
  try {
    return await readRetakeFeePerUnit(createAdminClient());
  } catch {
    return DEFAULT_RETAKE_FEE_PER_UNIT;
  }
}

/**
 * Retake applications are invoiced at the configured per-unit retake fee,
 * never at the normal course unit fee. The invoice is still per course so
 * later registration knows the unit has already been billed.
 */
async function billRetakeApplicationUnits(
  admin: ReturnType<typeof createAdminClient>,
  studentId: string,
  termId: string,
  application: AdmissionApplication
) {
  const selectedUnits = application.selected_units ?? [];
  const uniqueCourseIds = Array.from(
    new Set(selectedUnits.map((unit) => unit.id).filter(Boolean))
  );
  if (uniqueCourseIds.length === 0) return;

  const { data: courses, error: coursesError } = await admin
    .from('courses')
    .select('id, code, name')
    .in('id', uniqueCourseIds);
  if (coursesError) return;

  const courseById = new Map(
    (courses ?? []).map((course) => [
      course.id as string,
      course as { id: string; code: string; name: string },
    ])
  );
  const billable = uniqueCourseIds
    .map((id) => courseById.get(id))
    .filter((course): course is { id: string; code: string; name: string } => Boolean(course));
  if (billable.length === 0) return;

  const feePerUnit = await readRetakeFeePerUnit(admin);
  if (!Number.isFinite(feePerUnit) || feePerUnit <= 0) return;

  const { data: existingInvoice, error: invoiceError } = await admin
    .from('fee_payments')
    .select('id, description, discount_amount')
    .eq('student_id', studentId)
    .eq('term_id', termId)
    .neq('status', 'waived')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (invoiceError) return;

  if (existingInvoice) {
    const invoiceId = existingInvoice.id as string;
    const { data: existingItems, error: existingItemsError } = await admin
      .from('fee_payment_items')
      .select('course_id, amount')
      .eq('fee_payment_id', invoiceId);
    if (existingItemsError) return;

    const billedCourseIds = new Set(
      (existingItems ?? [])
        .map((item) => item.course_id as string | null)
        .filter((id): id is string => Boolean(id))
    );
    const unbilled = billable.filter((course) => !billedCourseIds.has(course.id));
    if (unbilled.length === 0) return;

    const existingItemsTotal = (existingItems ?? []).reduce(
      (sum, item) => sum + Number(item.amount ?? 0),
      0
    );
    const discount = Number(existingInvoice.discount_amount ?? 0);
    const chargedAmount = Math.round(unbilled.length * feePerUnit * 100) / 100;
    const labels = unbilled.map((course) => `${course.code} — ${course.name}`).join(', ');

    const { error: updateError } = await admin
      .from('fee_payments')
      .update({
        amount: Math.max(existingItemsTotal + chargedAmount - discount, 0),
        description: existingInvoice.description
          ? `${existingInvoice.description}, ${labels}`
          : `Unit retake fees: ${labels}`,
      })
      .eq('id', invoiceId);
    if (updateError) return;

    await admin.from('fee_payment_items').insert(
      unbilled.map((course) => ({
        fee_payment_id: invoiceId,
        course_id: course.id,
        amount: feePerUnit,
      }))
    );
    return;
  }

  const labels = billable.map((course) => `${course.code} — ${course.name}`).join(', ');
  const chargedAmount = Math.round(billable.length * feePerUnit * 100) / 100;
  const { data: invoice, error } = await admin
    .from('fee_payments')
    .insert({
      student_id: studentId,
      term_id: termId,
      amount: chargedAmount,
      amount_paid: 0,
      status: 'pending',
      description: `Unit retake fees: ${labels}`,
    })
    .select('id')
    .single();
  if (error || !invoice) return;

  await admin.from('fee_payment_items').insert(
    billable.map((course) => ({
      fee_payment_id: invoice.id,
      course_id: course.id,
      amount: feePerUnit,
    }))
  );
}

/**
 * Earlier retake applications were invoiced at the normal course unit fee
 * before retake billing was separated out. Correct any still-unpaid invoice
 * that was raised for exactly the selected retake units so returning to the
 * application page shows the configured retake fee instead of the old amount.
 */
async function repairLegacyRetakeInvoice(
  admin: ReturnType<typeof createAdminClient>,
  application: AdmissionApplication
) {
  if (application.applicant_type !== 'retake' || !application.student_id) return;

  const selectedUnits = Array.from(
    new Map(
      (application.selected_units ?? [])
        .filter((unit) => Boolean(unit.id))
        .map((unit) => [unit.id, unit])
    ).values()
  );
  if (selectedUnits.length === 0) return;

  // Only repair provisional students created through admissions. Existing
  // registered students may legitimately have their own first-semester invoice.
  const { data: student, error: studentError } = await admin
    .from('students')
    .select('provisional')
    .eq('id', application.student_id)
    .maybeSingle();
  if (studentError || !student?.provisional) return;

  const { data: invoices, error: invoicesError } = await admin
    .from('fee_payments')
    .select('id, amount, amount_paid, status, description, discount_amount')
    .eq('student_id', application.student_id)
    .in('status', ['pending', 'partial'])
    .order('created_at', { ascending: true });
  if (invoicesError || !invoices?.length) return;

  const legacyInvoice = invoices.find(
    (invoice) =>
      Number(invoice.amount_paid ?? 0) === 0 &&
      typeof invoice.description === 'string' &&
      invoice.description.startsWith('Semester 1 unit fees')
  );
  if (!legacyInvoice) return;

  const invoiceId = legacyInvoice.id as string;
  const feePerUnit = await readRetakeFeePerUnit(admin);
  if (!Number.isFinite(feePerUnit) || feePerUnit <= 0) return;

  const selectedCourseIds = selectedUnits.map((unit) => unit.id);
  const selectedCourseIdSet = new Set(selectedCourseIds);
  const { data: courses } = await admin
    .from('courses')
    .select('id, code, name')
    .in('id', selectedCourseIds);
  const courseById = new Map(
    (courses ?? []).map((course) => [
      course.id as string,
      { code: course.code as string, name: course.name as string },
    ])
  );
  const labels = selectedUnits
    .map((unit) => {
      const course = courseById.get(unit.id);
      return `${course?.code ?? unit.code} — ${course?.name ?? unit.name}`;
    })
    .join(', ');

  const total = Math.round(selectedUnits.length * feePerUnit * 100) / 100;
  const discount = Number(legacyInvoice.discount_amount ?? 0);
  const targetAmount = Math.max(total - discount, 0);
  const targetDescription = `Unit retake fees: ${labels}`;

  const { data: items, error: itemsError } = await admin
    .from('fee_payment_items')
    .select('id, course_id, amount')
    .eq('fee_payment_id', invoiceId);
  if (itemsError) return;

  const existingItems = items ?? [];
  const sameCourseSet =
    existingItems.length === selectedUnits.length &&
    new Set(existingItems.map((item) => item.course_id as string)).size ===
      selectedCourseIdSet.size &&
    existingItems.every((item) => selectedCourseIdSet.has(item.course_id as string));

  if (sameCourseSet) {
    for (const item of existingItems) {
      if (Number(item.amount ?? 0) === feePerUnit) continue;
      const { error: itemUpdateError } = await admin
        .from('fee_payment_items')
        .update({ amount: feePerUnit })
        .eq('id', item.id);
      if (itemUpdateError) return;
    }
  } else {
    const { error: deleteError } = await admin
      .from('fee_payment_items')
      .delete()
      .eq('fee_payment_id', invoiceId);
    if (deleteError) return;

    const { error: insertError } = await admin.from('fee_payment_items').insert(
      selectedUnits.map((unit) => ({
        fee_payment_id: invoiceId,
        course_id: unit.id,
        amount: feePerUnit,
      }))
    );
    if (insertError) return;
  }

  const alreadyCorrect =
    Number(legacyInvoice.amount ?? 0) === targetAmount &&
    legacyInvoice.description === targetDescription &&
    sameCourseSet &&
    existingItems.every((item) => Number(item.amount ?? 0) === feePerUnit);
  if (alreadyCorrect) return;

  await admin
    .from('fee_payments')
    .update({
      amount: targetAmount,
      description: targetDescription,
    })
    .eq('id', invoiceId);
}

/**
 * Bill the units chosen on the application so a provisional student has a
 * real fee balance to clear. First-time applicants are billed the normal
 * course unit fees; retake applicants are billed the configured retake fee
 * per unit. Unit registration later reuses this invoice instead of billing
 * the same courses twice.
 */
async function billAdmissionUnits(
  admin: ReturnType<typeof createAdminClient>,
  studentId: string,
  application: AdmissionApplication
) {
  const selectedUnits = application.selected_units ?? [];
  if (selectedUnits.length === 0) return;

  const { data: term } = await admin
    .from('academic_terms')
    .select('id')
    .eq('is_current', true)
    .order('start_date', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!term?.id) return;

  if (application.applicant_type === 'retake') {
    await billRetakeApplicationUnits(admin, studentId, term.id as string, application);
    return;
  }

  const units = selectedUnits.filter((unit) => Boolean(unit.id));
  if (units.length === 0) return;

  // Migration 066 exposes an atomic, idempotent billing function so a double
  // verification cannot raise the same invoice twice. It bills the live
  // course unit_fee schedule.
  const { error: rpcError } = await admin.rpc('bill_admission_units', {
    p_student_id: studentId,
    p_term_id: term.id,
    p_course_ids: units.map((unit) => unit.id),
  });
  if (!rpcError) return;

  // Fallback for databases where migration 066 has not been applied yet.
  const { data: existingInvoice } = await admin
    .from('fee_payments')
    .select('id')
    .eq('student_id', studentId)
    .eq('term_id', term.id)
    .neq('status', 'waived')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (existingInvoice) return;

  const { data: courses } = await admin
    .from('courses')
    .select('id, code, name, unit_fee')
    .in(
      'id',
      units.map((unit) => unit.id)
    );
  const billable = (courses ?? [])
    .map((course) => ({
      id: course.id as string,
      code: course.code as string,
      name: course.name as string,
      unit_fee: Number(course.unit_fee ?? 0),
    }))
    .filter((course) => course.unit_fee > 0)
    .sort((a, b) => a.code.localeCompare(b.code));
  if (billable.length === 0) return;

  const total = billable.reduce((sum, course) => sum + course.unit_fee, 0);
  if (total <= 0) return;

  const labels = billable.map((course) => `${course.code} — ${course.name}`).join(', ');
  const { data: invoice, error } = await admin
    .from('fee_payments')
    .insert({
      student_id: studentId,
      term_id: term.id,
      amount: total,
      amount_paid: 0,
      status: 'pending',
      description: `Semester 1 unit fees: ${labels}`,
    })
    .select('id')
    .single();

  if (error || !invoice) return;

  await admin.from('fee_payment_items').insert(
    billable.map((course) => ({
      fee_payment_id: invoice.id,
      course_id: course.id,
      amount: course.unit_fee,
    }))
  );
}

/**
 * Record the one-time admission/application fee as its own paid invoice so it
 * is tracked separately from tuition/unit fees (no term, no fee items).
 * Idempotent per (student, application number). Retake applications and
 * legacy zero-fee applications never get one.
 */
async function recordAdmissionFeeInvoice(
  admin: ReturnType<typeof createAdminClient>,
  studentId: string,
  application: AdmissionApplication
) {
  if (!studentId) return;
  if (application.applicant_type === 'retake') return;
  const fee = Number(application.admission_fee ?? 0);
  if (!Number.isFinite(fee) || fee <= 0) return;

  const description = `${ADMISSION_FEE_LABEL} — ${application.application_number}`;

  try {
    const { data: existing, error: existingError } = await admin
      .from('fee_payments')
      .select('id')
      .eq('student_id', studentId)
      .eq('description', description)
      .limit(1)
      .maybeSingle();
    if (existingError) return;
    if (existing) return;

    const { data: completedPayment } = await admin
      .from('admission_application_payments')
      .select('method, mpesa_receipt_number, claimed_reference, verified_at, created_at')
      .eq('application_id', application.id)
      .eq('status', 'completed')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    const reference =
      (completedPayment?.mpesa_receipt_number as string | null) ||
      application.mpesa_receipt_number ||
      (completedPayment?.claimed_reference as string | null) ||
      null;
    const paidAt =
      (completedPayment?.verified_at as string | null) ||
      application.paid_at ||
      new Date().toISOString();
    const paidDate = paidAt.slice(0, 10);

    const { error } = await admin.from('fee_payments').insert({
      student_id: studentId,
      term_id: null,
      amount: fee,
      original_amount: fee,
      discount_amount: 0,
      amount_paid: fee,
      status: 'paid',
      description,
      payment_method: 'M-Pesa',
      reference_number: reference,
      paid_date: paidDate,
      invoice_date: paidDate,
      receipt_date: paidDate,
    });

    // 23505 = duplicate key (the partial unique index from migration 086);
    // another concurrent request already recorded the same admission fee.
    if (error && error.code !== '23505') {
      console.error('Failed to record admission fee invoice:', error.message);
    }
  } catch (error) {
    console.error('Failed to record admission fee invoice:', error);
  }
}

export async function finalizeAdmission(
  applicationId: string,
  options?: { allowRetakeApproval?: boolean; reviewedBy?: string | null }
) {
  const admin = createAdminClient();

  const { data: fresh } = await admin
    .from('admission_applications')
    .select('*')
    .eq('id', applicationId)
    .maybeSingle();
  const application = fresh as AdmissionApplication | null;

  if (!application) return { error: 'Application not found.' };
  if (application.student_id) {
    return {
      studentId: application.student_id,
      admissionNumber: application.admission_number,
      alreadyFinalized: true,
    };
  }

  const isRetake = application.applicant_type === 'retake';
  const retakeReviewStatus = resolveRetakeReviewStatus(application);
  const approvingRetake = isRetake && options?.allowRetakeApproval === true;

  // Retake applications must never be auto-admitted. They stay pending until
  // staff verify the uploaded result slip and explicitly approve them.
  if (isRetake && retakeReviewStatus !== 'approved') {
    if (!approvingRetake) {
      return {
        error:
          'This retake application is awaiting admissions review of the result slip. It will be admitted once approved.',
      };
    }
    if (!application.retake_result_slip_path) {
      return {
        error: 'This retake application has no result slip attached, so it cannot be approved.',
      };
    }
  }

  // First-time applicants pay the admission fee before the admission letter is
  // issued. Legacy applications recorded with no fee (admission_fee = 0) stay
  // grandfathered and finalise without a payment.
  const admissionFee = Number(application.admission_fee ?? ADMISSION_FEE);
  const requiresAdmissionPayment = !isRetake && admissionFee > 0;
  if (requiresAdmissionPayment && application.payment_status !== 'paid') {
    return {
      error:
        'The admission fee has not been confirmed yet. The admission letter is issued once the payment is verified.',
    };
  }

  // If this applicant already has a student record, link it instead of
  // creating a duplicate. Emails are matched case-insensitively and trimmed,
  // and one email maps to a single student record.
  const normalizedEmail = normalizeEmail(application.email);
  const { students: existingStudents, error: existingStudentsError } =
    await findStudentsByEmail(admin, normalizedEmail);
  if (existingStudentsError) {
    return { error: `Could not check existing student records: ${existingStudentsError}` };
  }
  const existingStudent =
    existingStudents.find((row) => row.profile_id) ?? existingStudents[0] ?? null;

  let studentId: string | null = existingStudent?.id ?? null;
  let admissionNumber: string | null =
    existingStudent?.admission_number || existingStudent?.student_number || null;
  let createdNewStudent = false;

  if (!studentId) {
    const { data: created, error: studentError } = await admin
      .from('students')
      .insert({
        profile_id: null,
        first_name: application.first_name,
        last_name: application.last_name || application.first_name,
        email: normalizedEmail,
        phone: application.phone,
        date_of_birth: application.date_of_birth,
        gender: application.gender,
        nationality: application.nationality || 'Kenyan',
        address: application.address,
        city: application.town,
        country: 'Kenya',
        program_id: application.program_id,
        intake_id: application.intake_id,
        study_mode: application.study_mode || 'Online',
        enrollment_date: new Date().toISOString().split('T')[0],
        // Paying the admission fee does not make an applicant a full student.
        // They stay provisional only until any payment is recorded toward the
        // billed unit fees (migration 087 activates them automatically).
        status: 'inactive',
        provisional: true,
        registration_source: 'self_registered',
        notes: `Admitted from online application ${application.application_number}. Student activated once any unit fee payment is recorded.`,
        lms_sync_status: 'not_synced',
        student_number: '',
        admission_number: '',
      })
      .select('id, admission_number')
      .single();

    if (studentError || !created) {
      const message = studentError?.message ?? 'Could not create the student record.';
      if (message.includes('provisional')) {
        return {
          error:
            'The database is missing migration 064 (provisional students). Run it in Supabase, then verify the payment again.',
        };
      }
      return { error: message };
    }

    studentId = created.id;
    admissionNumber = created.admission_number;
    createdNewStudent = true;
  }

  // Claim the application atomically. If another callback finalised it first,
  // discard the duplicate student row and return the winner.
  const now = new Date().toISOString();
  const { data: linked } = await admin
    .from('admission_applications')
    .update({
      student_id: studentId,
      admission_number: admissionNumber,
      status: 'admitted',
      letter_issued_at: now,
      updated_at: now,
      ...(isRetake
        ? {
            paid_at: application.paid_at ?? null,
            retake_review_status: 'approved',
            retake_reviewed_at: application.retake_reviewed_at ?? now,
            ...(options?.reviewedBy ? { retake_reviewed_by: options.reviewedBy } : {}),
          }
        : {
            payment_status: 'paid',
            paid_at: application.paid_at ?? now,
          }),
      ...(options?.reviewedBy
        ? { reviewed_by: options.reviewedBy, reviewed_at: now }
        : {}),
    })
    .eq('id', applicationId)
    .is('student_id', null)
    .select('id')
    .maybeSingle();

  if (!linked) {
    if (!existingStudent?.id && studentId) {
      // We created the row but lost the race; remove the duplicate.
      await admin.from('students').delete().eq('id', studentId);
    }
    const { data: winner } = await admin
      .from('admission_applications')
      .select('student_id, admission_number')
      .eq('id', applicationId)
      .maybeSingle();
    return {
      studentId: winner?.student_id ?? studentId,
      admissionNumber: winner?.admission_number ?? admissionNumber,
      alreadyFinalized: true,
    };
  }

  // Record the admission/application fee separately from tuition invoices for
  // every admitted first-time application (including applicants who already
  // had a student record).
  if (studentId) {
    await recordAdmissionFeeInvoice(admin, studentId, application);
  }

  if (createdNewStudent && studentId) {
    await billAdmissionUnits(admin, studentId, application);
    // Register the admission-selected units for the term now that they are
    // billed, so the student portal does not offer them for registration again.
    try {
      const { data: term } = await admin
        .from('academic_terms')
        .select('id')
        .eq('is_current', true)
        .order('start_date', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (term?.id) {
        await syncAdmissionSelectedEnrollments(admin, studentId, term.id as string);
      }
    } catch (error) {
      console.error('Failed to sync admission-selected enrollments:', error);
    }
  }

  return { studentId, admissionNumber };
}

/**
 * Finalise an admission when it is safe to do so: retake applications only
 * after staff approve the result slip, and first-time applications only once
 * the admission fee is confirmed. Legacy applications recorded with no fee are
 * grandfathered so their admission letter and account setup still work.
 */
export async function ensureAdmissionFinalized(
  application: AdmissionApplication
): Promise<AdmissionApplication> {
  if (application.status === 'admitted' && application.student_id) {
    const admin = createAdminClient();
    try {
      if (application.applicant_type === 'retake') {
        await repairLegacyRetakeInvoice(admin, application);
      } else {
        // Backfill the separate paid admission fee invoice for legacy
        // admissions recorded before it was tracked in fee_payments.
        await recordAdmissionFeeInvoice(admin, application.student_id, application);
      }
    } catch {
      // A read page should still render even if the repair/backfill fails.
    }
    return application;
  }
  if (application.status === 'admitted') {
    // Already marked admitted but the student record link is missing; repair it.
  } else if (!['submitted', 'payment_pending', 'paid'].includes(application.status)) {
    return application;
  }

  // A retake application only becomes an admission after staff have verified
  // the uploaded result slip and approved it.
  if (
    application.applicant_type === 'retake' &&
    resolveRetakeReviewStatus(application) !== 'approved'
  ) {
    return application;
  }

  // First-time applications with a payable admission fee wait for payment.
  const admissionFee = Number(application.admission_fee ?? ADMISSION_FEE);
  if (
    application.applicant_type !== 'retake' &&
    admissionFee > 0 &&
    application.payment_status !== 'paid'
  ) {
    return application;
  }

  const finalized = await finalizeAdmission(application.id);
  if ('error' in finalized) return application;
  return (await getApplicationById(application.id)) ?? application;
}
