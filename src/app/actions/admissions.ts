'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { getMpesaStkMissingConfig, initiateStkPush, normalizeKenyanPhone } from '@/lib/mpesa';
import { getPaymentSettings } from '@/app/actions/system-settings';
import { getCurrentUserRole } from '@/lib/auth';
import {
  ADMISSION_FEE,
  createApplicationToken,
  finalizeAdmission,
  generateApplicationNumber,
  getApplicationByNumber,
  getApplicationById,
  getApplicationPayments,
  getPublicProgrammeUnits,
  normalizePhoneForMatch,
  verifyApplicationToken,
  type AdmissionApplication,
  type PendingAdmissionPayment,
} from '@/lib/admissions';

export interface AdmissionFormInput {
  firstName: string;
  middleName?: string;
  lastName: string;
  email: string;
  phone: string;
  gender?: string;
  dateOfBirth?: string;
  nationality?: string;
  idNumber?: string;
  county?: string;
  town?: string;
  address?: string;
  educationLevel?: string;
  educationInstitution?: string;
  educationYear?: string;
  educationGrade?: string;
  programId: string;
  intakeId?: string;
  studyMode?: string;
  personalStatement?: string;
  /** Course ids the applicant wishes to enroll in. */
  unitIds?: string[];
}

function clean(value: string | undefined | null) {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function isValidPersonName(name: string) {
  return /^[A-Za-z][A-Za-z' -]{1,59}$/.test(name);
}

export async function submitAdmissionApplication(input: AdmissionFormInput) {
  const firstName = (input.firstName ?? '').trim();
  const middleName = (input.middleName ?? '').trim();
  const lastName = (input.lastName ?? '').trim();
  const email = (input.email ?? '').trim().toLowerCase();
  const phone = normalizeKenyanPhone(input.phone ?? '');
  const programId = (input.programId ?? '').trim();

  if (!isValidPersonName(firstName)) return { error: 'Enter a valid first name.' };
  if (!isValidPersonName(lastName)) return { error: 'Enter a valid last name.' };
  if (middleName && !isValidPersonName(middleName)) {
    return { error: 'The middle name contains invalid characters.' };
  }
  if (!isValidEmail(email)) return { error: 'Enter a valid email address.' };
  if (!phone) return { error: 'Enter a valid Kenyan mobile number (e.g. 0712 345 678).' };
  if (!programId) return { error: 'Choose the programme you want to apply for.' };

  const dateOfBirth = clean(input.dateOfBirth);
  if (dateOfBirth) {
    const parsed = new Date(dateOfBirth);
    if (Number.isNaN(parsed.getTime()) || parsed > new Date()) {
      return { error: 'Enter a valid date of birth.' };
    }
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return {
      error:
        'The admissions service is not configured yet (missing SUPABASE_SERVICE_ROLE_KEY). Please contact the college.',
    };
  }

  const { data: program } = await admin
    .from('programs')
    .select('id, name, is_active')
    .eq('id', programId)
    .maybeSingle();

  if (!program || !program.is_active) {
    return { error: 'The selected programme is not available. Please choose another one.' };
  }

  const intakeId = clean(input.intakeId);
  if (intakeId) {
    const { data: intake } = await admin
      .from('intakes')
      .select('id, is_active')
      .eq('id', intakeId)
      .maybeSingle();
    if (!intake || !intake.is_active) {
      return { error: 'The selected intake is not available. Please choose another one.' };
    }
  }

  // Units are validated against the programme's active curriculum so a
  // tampered form cannot submit units that belong to another programme.
  const programmeUnits = (await getPublicProgrammeUnits([programId]))[programId] ?? [];
  const availableUnits = new Map(programmeUnits.map((unit) => [unit.id, unit]));
  const requestedUnitIds = Array.from(
    new Set((input.unitIds ?? []).map((id) => (id ?? '').trim()).filter(Boolean))
  );

  if (requestedUnitIds.some((id) => !availableUnits.has(id))) {
    return {
      error:
        'One or more selected units do not belong to this programme. Refresh the page and select your units again.',
    };
  }
  if (availableUnits.size > 0 && requestedUnitIds.length === 0) {
    return { error: 'Select at least one unit you wish to enroll in.' };
  }

  const selectedUnits = requestedUnitIds.map((id) => {
    const unit = availableUnits.get(id)!;
    return {
      id: unit.id,
      code: unit.code,
      name: unit.name,
      unit_fee: unit.unit_fee,
      semester: unit.semester,
    };
  });
  const curriculumId =
    selectedUnits.length > 0 ? programmeUnits[0]?.curriculum_id ?? null : null;

  // One active application per email + programme. Rejected/withdrawn
  // applications do not block a fresh attempt.
  const { data: existing } = await admin
    .from('admission_applications')
    .select('application_number, status')
    .ilike('email', email)
    .eq('program_id', programId)
    .not('status', 'in', '(rejected,withdrawn)')
    .limit(1)
    .maybeSingle();

  if (existing) {
    return {
      error:
        `You already have an application for this programme (${existing.application_number}). ` +
        'Use "Track My Application" to check its status.',
      existingApplicationNumber: existing.application_number,
    };
  }

  const { data: existingPhone } = await admin
    .from('admission_applications')
    .select('application_number')
    .eq('phone', phone)
    .eq('program_id', programId)
    .not('status', 'in', '(rejected,withdrawn)')
    .limit(1)
    .maybeSingle();

  if (existingPhone) {
    return {
      error:
        `You already have an application for this programme (${existingPhone.application_number}). ` +
        'Use "Track My Application" to check its status.',
      existingApplicationNumber: existingPhone.application_number,
    };
  }

  const fullMiddle = middleName ? ` ${middleName}` : '';
  const payload = {
    first_name: `${firstName}${fullMiddle}`,
    middle_name: null,
    last_name: lastName,
    email,
    phone,
    gender: clean(input.gender),
    date_of_birth: dateOfBirth,
    nationality: clean(input.nationality) ?? 'Kenyan',
    id_number: clean(input.idNumber),
    county: clean(input.county),
    town: clean(input.town),
    address: clean(input.address),
    education_level: clean(input.educationLevel),
    education_institution: clean(input.educationInstitution),
    education_year: clean(input.educationYear),
    education_grade: clean(input.educationGrade),
    program_id: programId,
    intake_id: intakeId,
    study_mode: clean(input.studyMode) ?? 'Online',
    personal_statement: clean(input.personalStatement),
    curriculum_id: curriculumId,
    selected_units: selectedUnits,
    status: 'submitted',
    payment_status: 'unpaid',
    admission_fee: ADMISSION_FEE,
  };

  let created: { id: string; application_number: string } | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const applicationNumber = generateApplicationNumber();
    const { data, error } = await admin
      .from('admission_applications')
      .insert({ ...payload, application_number: applicationNumber })
      .select('id, application_number')
      .single();

    if (!error && data) {
      created = data;
      break;
    }

    if (
      error &&
      error.message.toLowerCase().includes('duplicate') &&
      error.message.includes('idx_admission_applications_unique_live')
    ) {
      return {
        error:
          'You already have a live application for this programme. Use "Track My Application" to check its status.',
      };
    }

    if (error && !error.message.toLowerCase().includes('duplicate')) {
      if (error.message.includes('admission_applications')) {
        return {
          error:
            'The admissions database is not up to date. Ask the administrator to run migrations 062 and 063 in Supabase.',
        };
      }
      return { error: error.message };
    }
  }

  if (!created) {
    return { error: 'Could not create a unique application number. Please try again.' };
  }

  return {
    applicationNumber: created.application_number,
    token: createApplicationToken(created.id),
  };
}

async function applicationForToken(applicationNumber: string, token: string) {
  const applicationId = verifyApplicationToken(token);
  if (!applicationId) return null;
  const application = await getApplicationByNumber(applicationNumber);
  if (!application || application.id !== applicationId) return null;
  return application;
}

export async function getAdmissionPaymentAvailability() {
  const settings = await getPaymentSettings();
  const missing = getMpesaStkMissingConfig();
  return {
    stkEnabled: settings.mpesaStkEnabled,
    stkConfigured: missing.length === 0,
    missingConfig: missing,
    paybill: settings.mpesaPaybill,
    accountLabel: settings.mpesaAccountLabel,
    bankName: settings.bankName,
    bankAccount: settings.bankAccount,
    bankBranch: settings.bankBranch,
  };
}

export async function startAdmissionPayment(
  applicationNumber: string,
  token: string,
  phoneNumber: string
) {
  const application = await applicationForToken(applicationNumber, token);
  if (!application) return { error: 'This application link is invalid or has expired.' };
  if (application.payment_status === 'paid' || application.status === 'admitted') {
    return { alreadyPaid: true, message: 'The admission fee has already been paid.' };
  }

  const phone = normalizeKenyanPhone(phoneNumber);
  if (!phone) return { error: 'Enter a valid Kenyan mobile number (e.g. 0712 345 678).' };

  const availability = await getAdmissionPaymentAvailability();
  if (!availability.stkEnabled) {
    return {
      error:
        'M-Pesa STK push is not enabled. Pay via Paybill and submit the transaction code for verification.',
    };
  }
  if (!availability.stkConfigured) {
    return {
      error: `M-Pesa is not fully configured (${availability.missingConfig.join(', ')}). Pay via Paybill and submit the transaction code instead.`,
    };
  }

  const admin = createAdminClient();

  // Do not fire a second prompt while a recent one is still awaiting input.
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data: recentAttempt } = await admin
    .from('admission_application_payments')
    .select('id, created_at')
    .eq('application_id', application.id)
    .eq('method', 'stk')
    .eq('status', 'pending')
    .gte('created_at', twoMinutesAgo)
    .limit(1)
    .maybeSingle();

  if (recentAttempt) {
    return {
      success: true,
      requestId: recentAttempt.id,
      message:
        'A payment prompt was just sent. Check your phone and enter your M-Pesa PIN, or wait two minutes before retrying.',
    };
  }

  const { data: attempt, error: insertError } = await admin
    .from('admission_application_payments')
    .insert({
      application_id: application.id,
      amount: ADMISSION_FEE,
      phone_number: phone,
      method: 'stk',
      status: 'pending',
    })
    .select('id')
    .single();

  if (insertError || !attempt) {
    return { error: insertError?.message ?? 'Could not start the M-Pesa payment.' };
  }

  await admin
    .from('admission_applications')
    .update({
      payment_status: 'pending',
      status: application.status === 'submitted' ? 'payment_pending' : application.status,
      updated_at: new Date().toISOString(),
    })
    .eq('id', application.id);

  const baseUrl =
    process.env.ADMISSIONS_CALLBACK_URL?.trim() ||
    (process.env.NEXT_PUBLIC_APP_URL
      ? `${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}/api/admissions/mpesa/callback`
      : '');

  try {
    if (!baseUrl) {
      throw new Error('The admissions payment callback URL is not configured.');
    }

    const stk = await initiateStkPush({
      phoneNumber: phone,
      amount: ADMISSION_FEE,
      accountReference: application.application_number,
      transactionDesc: 'EOC admission',
      callbackUrl: baseUrl,
    });

    await admin
      .from('admission_application_payments')
      .update({
        checkout_request_id: stk.checkoutRequestId,
        merchant_request_id: stk.merchantRequestId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', attempt.id);

    return {
      success: true,
      requestId: attempt.id,
      message: stk.responseDescription,
    };
  } catch (error) {
    await admin
      .from('admission_application_payments')
      .update({
        status: 'failed',
        result_desc: error instanceof Error ? error.message : 'STK push failed.',
        updated_at: new Date().toISOString(),
      })
      .eq('id', attempt.id);

    return {
      error: error instanceof Error ? error.message : 'M-Pesa could not send the payment prompt.',
    };
  }
}

export async function getAdmissionPaymentStatus(applicationNumber: string, token: string) {
  const application = await applicationForToken(applicationNumber, token);
  if (!application) return { error: 'This application link is invalid or has expired.' };

  const payments = await getApplicationPayments(application.id);
  const latest = payments[0];

  return {
    status: application.status,
    paymentStatus: application.payment_status,
    admissionNumber: application.admission_number,
    letterIssued: Boolean(application.letter_issued_at),
    paidAt: application.paid_at,
    receiptNumber: application.mpesa_receipt_number,
    latestPaymentStatus: latest?.status ?? null,
    latestPaymentMessage: latest?.result_desc ?? null,
  };
}

export async function claimManualPayment(
  applicationNumber: string,
  token: string,
  reference: string
) {
  const application = await applicationForToken(applicationNumber, token);
  if (!application) return { error: 'This application link is invalid or has expired.' };
  if (application.payment_status === 'paid' || application.status === 'admitted') {
    return { alreadyPaid: true, message: 'The admission fee has already been paid.' };
  }

  const claimed = reference.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,20}$/.test(claimed)) {
    return { error: 'Enter the M-Pesa transaction code (e.g. TFK4H7G2L9).' };
  }

  const admin = createAdminClient();

  const { data: duplicate } = await admin
    .from('admission_application_payments')
    .select('id, application_id')
    .eq('claimed_reference', claimed)
    .maybeSingle();

  if (duplicate) {
    return { error: 'That transaction code has already been submitted. Please wait for verification.' };
  }

  const { data: pendingManual } = await admin
    .from('admission_application_payments')
    .select('id')
    .eq('application_id', application.id)
    .eq('method', 'manual')
    .eq('status', 'pending')
    .limit(1)
    .maybeSingle();

  if (pendingManual) {
    return {
      error:
        'A transaction code for this application is already awaiting verification. Contact the admissions office if it has not been processed.',
    };
  }

  const { error } = await admin.from('admission_application_payments').insert({
    application_id: application.id,
    amount: ADMISSION_FEE,
    phone_number: normalizePhoneForMatch(application.phone),
    method: 'manual',
    status: 'pending',
    claimed_reference: claimed,
  });

  if (error) return { error: error.message };

  await admin
    .from('admission_applications')
    .update({
      payment_status: 'pending',
      status: application.status === 'submitted' ? 'payment_pending' : application.status,
      updated_at: new Date().toISOString(),
    })
    .eq('id', application.id);

  return {
    success: true,
    message:
      'Transaction code received. The admissions office will verify the payment and issue your admission letter.',
  };
}

export async function trackAdmission(applicationNumber: string, contact: string) {
  const number = applicationNumber.trim().toUpperCase();
  const value = contact.trim();
  if (!number || !value) {
    return { error: 'Enter your application number and the email or phone you applied with.' };
  }

  const application = await getApplicationByNumber(number);
  if (!application) {
    return { error: 'No application matches that number. Check it and try again.' };
  }

  const emailMatch = application.email.toLowerCase() === value.toLowerCase();
  const phoneMatch =
    normalizePhoneForMatch(application.phone) === normalizePhoneForMatch(value);

  if (!emailMatch && !phoneMatch) {
    return {
      error: 'The application number and contact details do not match our records.',
    };
  }

  return {
    applicationNumber: application.application_number,
    token: createApplicationToken(application.id),
  };
}

/* ------------------------------------------------------------------ */
/* Staff review                                                        */
/* ------------------------------------------------------------------ */

async function requireStaff() {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin' && role !== 'staff') {
    return { error: 'You do not have permission to review admissions.' as string, role: null };
  }
  return { error: null, role };
}

export async function getAdmissionApplications(search?: string, status?: string) {
  const guard = await requireStaff();
  if (guard.error) return { error: guard.error, applications: [] as AdmissionApplication[] };

  const admin = createAdminClient();
  let query = admin
    .from('admission_applications')
    .select('*, program:programs(id, name, code, tuition_fee, duration_months), intake:intakes(id, name, code)')
    .order('created_at', { ascending: false })
    .limit(500);

  if (status && status !== 'all') query = query.eq('status', status);
  if (search && search.trim()) {
    const term = search.trim().replace(/[%,]/g, ' ');
    query = query.or(
      `application_number.ilike.%${term}%,first_name.ilike.%${term}%,last_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`
    );
  }

  const { data, error } = await query;
  if (error) return { error: error.message, applications: [] as AdmissionApplication[] };
  return { applications: (data ?? []) as AdmissionApplication[] };
}

/**
 * Manual Paybill payments whose transaction code has been submitted by the
 * applicant but not yet checked against the M-Pesa statement. Oldest first so
 * the longest-waiting applicant is verified first.
 */
export async function getPendingAdmissionPayments() {
  const guard = await requireStaff();
  if (guard.error) {
    return { error: guard.error as string, payments: [] as PendingAdmissionPayment[] };
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('admission_application_payments')
      .select(
        'id, amount, claimed_reference, phone_number, created_at, application:admission_applications(id, application_number, first_name, last_name, email, phone, status, program:programs(name))'
      )
      .eq('method', 'manual')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(200);

    if (error) return { error: error.message, payments: [] as PendingAdmissionPayment[] };
    return {
      payments: (data ?? []) as unknown as PendingAdmissionPayment[],
      error: null as string | null,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Could not load pending payments.',
      payments: [] as PendingAdmissionPayment[],
    };
  }
}

export async function getAdmissionDetails(id: string) {
  const guard = await requireStaff();
  if (guard.error) return { error: guard.error, application: null, payments: [] };

  const application = await getApplicationById(id);
  if (!application) return { error: 'Application not found.', application: null, payments: [] };
  const payments = await getApplicationPayments(id);
  return { application, payments, error: null as string | null };
}

/**
 * Manual M-Pesa transaction codes submitted by applicants and still waiting
 * for a staff decision. This is the admissions approval queue.
 */
export async function getPendingAdmissionPayments() {
  const guard = await requireStaff();
  if (guard.error) {
    return { error: guard.error, payments: [] as PendingAdmissionPayment[] };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('admission_application_payments')
    .select(
      'id, application_id, amount, phone_number, claimed_reference, created_at, ' +
        'application:admission_applications(id, application_number, first_name, last_name, email, phone, status, ' +
        'program:programs(name, code))'
    )
    .eq('method', 'manual')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(200);

  if (error) {
    return { error: error.message, payments: [] as PendingAdmissionPayment[] };
  }

  return {
    payments: (data ?? []) as unknown as PendingAdmissionPayment[],
    error: null as string | null,
  };
}

async function currentProfileId() {
  try {
    const { createClient } = await import('@/lib/supabase/server');
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const id = (user?.id as string | undefined) ?? null;
    if (!id) return null;

    // verified_by has a foreign key to profiles, so only return ids that
    // actually exist there.
    const admin = createAdminClient();
    const { data: profile } = await admin.from('profiles').select('id').eq('id', id).maybeSingle();
    return profile?.id ?? null;
  } catch {
    return null;
  }
}

export async function rejectAdmissionPayment(
  applicationId: string,
  paymentId: string,
  reason?: string
) {
  const guard = await requireStaff();
  if (guard.error) return { error: guard.error };

  const admin = createAdminClient();
  const { data: payment } = await admin
    .from('admission_application_payments')
    .select('*')
    .eq('id', paymentId)
    .eq('application_id', applicationId)
    .maybeSingle();

  if (!payment) return { error: 'Payment attempt not found.' };
  if (payment.status !== 'pending') return { error: 'This payment has already been processed.' };

  const note = (reason ?? '').trim();
  const { error } = await admin
    .from('admission_application_payments')
    .update({
      status: 'failed',
      result_code: 1037,
      result_desc: note
        ? `Rejected by admissions staff: ${note}`.slice(0, 240)
        : 'Rejected by admissions staff — transaction code could not be confirmed on the M-Pesa statement.',
      verified_by: await currentProfileId(),
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', paymentId);

  if (error) return { error: error.message };

  // The DB trigger marks the application's payment as failed. Move it back to
  // "submitted" so it no longer looks like a confirmation is in progress.
  const { data: completed } = await admin
    .from('admission_application_payments')
    .select('id')
    .eq('application_id', applicationId)
    .eq('status', 'completed')
    .limit(1)
    .maybeSingle();

  if (!completed) {
    await admin
      .from('admission_applications')
      .update({ status: 'submitted', updated_at: new Date().toISOString() })
      .eq('id', applicationId)
      .eq('status', 'payment_pending');
  }

  revalidatePath('/dashboard/admissions');
  revalidatePath(`/dashboard/admissions/${applicationId}`);
  return { success: true };
}

export async function verifyAdmissionPayment(applicationId: string, paymentId: string) {
  const guard = await requireStaff();
  if (guard.error) return { error: guard.error };

  const admin = createAdminClient();
  const { data: payment } = await admin
    .from('admission_application_payments')
    .select('*')
    .eq('id', paymentId)
    .eq('application_id', applicationId)
    .maybeSingle();

  if (!payment) return { error: 'Payment attempt not found.' };
  if (payment.status === 'completed') return { error: 'This payment is already verified.' };

  const { error } = await admin
    .from('admission_application_payments')
    .update({
      status: 'completed',
      result_code: 0,
      result_desc: 'Verified by admissions staff',
      mpesa_receipt_number: payment.claimed_reference ?? payment.mpesa_receipt_number,
      verified_by: await currentProfileId(),
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', paymentId);

  if (error) return { error: error.message };

  const finalized = await finalizeAdmission(applicationId);
  revalidatePath('/dashboard/admissions');
  revalidatePath(`/dashboard/admissions/${applicationId}`);

  if (finalized.error) return { error: finalized.error };
  return { success: true, admissionNumber: finalized.admissionNumber };
}

export async function reviewAdmissionApplication(
  applicationId: string,
  action: 'approve' | 'reject' | 'defer' | 'regenerate_letter',
  notes?: string
) {
  const guard = await requireStaff();
  if (guard.error) return { error: guard.error };

  const application = await getApplicationById(applicationId);
  if (!application) return { error: 'Application not found.' };

  const admin = createAdminClient();
  const now = new Date().toISOString();

  if (action === 'regenerate_letter') {
    if (!application.student_id) {
      return { error: 'Admission has not been finalised yet. Verify the payment first.' };
    }
    await admin
      .from('admission_applications')
      .update({ letter_issued_at: now, updated_at: now })
      .eq('id', applicationId);
    revalidatePath(`/dashboard/admissions/${applicationId}`);
    return { success: true, message: 'Admission letter regenerated.' };
  }

  if (action === 'approve') {
    if (application.payment_status !== 'paid') {
      return { error: 'The admission fee must be verified before approving the application.' };
    }
    const finalized = await finalizeAdmission(applicationId);
    if (finalized.error) return { error: finalized.error };
    await admin
      .from('admission_applications')
      .update({
        status: 'admitted',
        admin_notes: notes?.trim() || application.admin_notes,
        reviewed_at: now,
        letter_issued_at: now,
        updated_at: now,
      })
      .eq('id', applicationId);
  } else if (action === 'reject') {
    await admin
      .from('admission_applications')
      .update({
        status: 'rejected',
        admin_notes: notes?.trim() || application.admin_notes,
        reviewed_at: now,
        updated_at: now,
      })
      .eq('id', applicationId);
  } else {
    await admin
      .from('admission_applications')
      .update({
        status: 'deferred',
        admin_notes: notes?.trim() || application.admin_notes,
        reviewed_at: now,
        updated_at: now,
      })
      .eq('id', applicationId);
  }

  revalidatePath('/dashboard/admissions');
  revalidatePath(`/dashboard/admissions/${applicationId}`);
  return { success: true };
}
