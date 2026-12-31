'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { getMpesaStkMissingConfig, initiateStkPush, normalizeKenyanPhone } from '@/lib/mpesa';
import { getPaymentSettings } from '@/app/actions/system-settings';
import { getCurrentUserRole } from '@/lib/auth';
import { logAudit } from '@/lib/audit-logger';
import { notifyApprovers } from '@/lib/approval-notifications';
import { isCoopPaymentsConfigured } from '@/lib/coop-payments';
import { reconcileCoopPayments } from '@/lib/coop-reconciliation';
import { deleteStudentCompletely } from '@/app/actions/students';
import { normalizeEmail } from '@/lib/email';
import { findProfileByEmail, findStudentsByEmail } from '@/lib/student-email';
import { isAdmissionFeeInvoice } from '@/lib/fee-money';
import {
  buildRetakeResultSlipPath,
  readValidatedResultSlip,
} from '@/lib/admission-documents';
import {
  ADMISSION_FEE,
  ADMISSION_RESULT_SLIP_BUCKET,
  createApplicationToken,
  finalizeAdmission,
  generateApplicationNumber,
  getApplicationByNumber,
  getApplicationById,
  getApplicationPayments,
  getPublicProgrammeUnits,
  getRetakeResultSlipSignedUrl,
  normalizePhoneForMatch,
  resolveRetakeReviewStatus,
  verifyApplicationToken,
  type AdmissionApplication,
  type PendingAdmissionPayment,
  type WaitingAdmissionStudent,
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
  /** Whether this is a first-time student or a retake applicant. */
  applicantType?: 'first_time' | 'retake';
  intakeId?: string;
  studyMode?: string;
  personalStatement?: string;
  /** Course ids the applicant wishes to enroll in. */
  unitIds?: string[];
  /** Required for retake applications: proof of the previous attempt. */
  resultSlip?: File;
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
  const email = normalizeEmail(input.email);
  const phone = normalizeKenyanPhone(input.phone ?? '');
  const programId = (input.programId ?? '').trim();

  if (!isValidPersonName(firstName)) return { error: 'Enter a valid first name.' };
  if (!isValidPersonName(lastName)) return { error: 'Enter a valid last name.' };
  if (middleName && !isValidPersonName(middleName)) {
    return { error: 'The middle name contains invalid characters.' };
  }
  if (!isValidEmail(email)) return { error: 'Enter a valid email address.' };

  const applicantType = input.applicantType === 'retake' ? 'retake' : input.applicantType === 'first_time' ? 'first_time' : null;
  if (!applicantType) {
    return { error: 'Select whether you are applying for the first time or retaking a unit.' };
  }
  const isRetake = applicantType === 'retake';
  if (isRetake && !input.resultSlip) {
    return {
      error:
        'Upload a clear photo or PDF of your result slip to apply for a retake. Staff will verify it before admission.',
    };
  }
  if (!phone) return { error: 'Enter a valid Kenyan mobile number (e.g. 0712 345 678).' };
  if (!programId) return { error: 'Choose the programme you want to apply for.' };

  const dateOfBirth = clean(input.dateOfBirth);
  if (dateOfBirth) {
    const parsed = new Date(dateOfBirth);
    if (Number.isNaN(parsed.getTime()) || parsed > new Date()) {
      return { error: 'Enter a valid date of birth.' };
    }
  }

  let admin: ReturnType<typeof createAdminClient>;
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
  const payload: Record<string, unknown> = {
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
    applicant_type: applicantType,
    // First-time applicants pay the one-time admission fee; retake applications
    // never carry an admission fee.
    admission_fee: isRetake ? 0 : ADMISSION_FEE,
  };

  // Retake applicants must upload a result slip. Verify the actual file bytes
  // server-side and store it in a private bucket before creating the row.
  let uploadedSlipPath: string | null = null;
  if (isRetake) {
    const slip = await readValidatedResultSlip(input.resultSlip as File);
    if ('error' in slip) return { error: slip.error };

    const path = buildRetakeResultSlipPath(slip.type);
    const { error: uploadError } = await admin.storage
      .from(ADMISSION_RESULT_SLIP_BUCKET)
      .upload(path, slip.bytes, { contentType: slip.type, upsert: false });

    if (uploadError) {
      if (uploadError.message.toLowerCase().includes('bucket')) {
        return {
          error:
            'Retake result slip uploads are not set up yet. Ask the administrator to run migration 083 in Supabase.',
        };
      }
      return { error: `Could not upload your result slip: ${uploadError.message}` };
    }

    uploadedSlipPath = path;
    payload.retake_result_slip_path = path;
    payload.retake_result_slip_name = slip.name;
    payload.retake_result_slip_type = slip.type;
    payload.retake_result_slip_size = slip.size;
    payload.retake_review_status = 'pending';
  }

  async function removeUploadedSlip() {
    if (!uploadedSlipPath) return;
    try {
      await admin.storage.from(ADMISSION_RESULT_SLIP_BUCKET).remove([uploadedSlipPath]);
    } catch {
      // Best effort: never mask the original submission error.
    }
    uploadedSlipPath = null;
  }

  let created: { id: string; application_number: string } | null = null;
  let includeApplicantType = true;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const applicationNumber = generateApplicationNumber();
    const insertPayload = includeApplicantType
      ? { ...payload, application_number: applicationNumber }
      : (() => {
          const { applicant_type: _applicantType, ...rest } = payload;
          return { ...rest, application_number: applicationNumber };
        })();
    const { data, error } = await admin
      .from('admission_applications')
      .insert(insertPayload)
      .select('id, application_number')
      .single();

    if (!error && data) {
      created = data;
      break;
    }

    // Gracefully handle databases where migration 081 has not been applied
    // yet: keep the first-time application flow working. Retake applications
    // need the new review columns, so never silently downgrade them.
    if (
      error &&
      includeApplicantType &&
      (error.code === '42703' ||
        error.message.includes('applicant_type') ||
        error.message.includes('retake_') ||
        error.message.includes('schema cache'))
    ) {
      if (isRetake) {
        await removeUploadedSlip();
        return {
          error:
            'Retake applications are not set up yet. Ask the administrator to run migrations 081 and 083 in Supabase.',
        };
      }
      includeApplicantType = false;
      console.error(
        'Admission applicant_type column is missing. Apply migration 081 in Supabase.',
        error.message
      );
      attempt -= 1;
      continue;
    }

    if (
      error &&
      error.message.toLowerCase().includes('duplicate') &&
      error.message.includes('idx_admission_applications_unique_live')
    ) {
      await removeUploadedSlip();
      return {
        error:
          'You already have a live application for this programme. Use "Track My Application" to check its status.',
      };
    }

    if (error && !error.message.toLowerCase().includes('duplicate')) {
      await removeUploadedSlip();
      if (error.message.includes('admission_applications')) {
        return {
          error:
            'The admissions database is not up to date. Ask the administrator to run migrations 062, 063 and 083 in Supabase.',
        };
      }
      return { error: error.message };
    }
  }

  if (!created) {
    await removeUploadedSlip();
    return { error: 'Could not create a unique application number. Please try again.' };
  }

  if (isRetake) {
    // Retake applications are NOT admitted automatically. Staff first verify
    // the uploaded result slip and approve or decline the application.
    revalidatePath('/dashboard/admissions');
    return {
      applicationNumber: created.application_number,
      token: createApplicationToken(created.id),
      requiresReview: true,
    };
  }

  // First-time applicants pay the admission fee before the admission letter is
  // issued. The admission is finalised by the payment verification flow.
  revalidatePath('/dashboard/admissions');

  return {
    applicationNumber: created.application_number,
    token: createApplicationToken(created.id),
    requiresReview: false,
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
    paybillAccount: settings.mpesaPaybillAccount,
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

  const admissionFee = Number(application.admission_fee ?? ADMISSION_FEE);
  if (application.applicant_type === 'retake' || admissionFee <= 0) {
    return { error: 'No admission fee is required for this application.' };
  }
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
      amount: admissionFee,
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
      amount: admissionFee,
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

  const admissionFee = Number(application.admission_fee ?? ADMISSION_FEE);
  if (application.applicant_type === 'retake' || admissionFee <= 0) {
    return { error: 'No admission fee is required for this application.' };
  }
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
    amount: admissionFee,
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

  // Try to confirm the claimed code immediately from the Co-op Bank feed.
  let autoApproved = false;
  let autoAdmissionNumber: string | null = null;
  let autoApprovalError: string | null = null;
  if (isCoopPaymentsConfigured()) {
    try {
      const sync = await reconcileCoopPayments({ references: [claimed] });
      if (sync.error) autoApprovalError = sync.error;
      const match = sync.approvals.find(
        (approval) =>
          approval.kind === 'admission' &&
          approval.reference.toUpperCase() === claimed
      );
      if (match) {
        autoApproved = true;
        autoAdmissionNumber = match.admissionNumber ?? null;
      }
    } catch (error) {
      console.error('Automatic Co-op admission payment verification failed:', error);
      autoApprovalError =
        error instanceof Error ? error.message : 'Automatic verification failed.';
    }
  }

  if (!autoApproved) {
    // Alert the admissions team on WhatsApp, email and Telegram so the code is verified.
    await notifyApprovers({
      kind: 'admission_payment',
      title: 'Admission payment awaiting verification',
      summary: `${application.first_name} ${application.last_name} submitted an M-Pesa code for the admission fee.`,
      details: [
        { label: 'Applicant', value: `${application.first_name} ${application.last_name}` },
        { label: 'Application No', value: application.application_number },
        { label: 'Amount', value: `KES ${admissionFee.toLocaleString('en-KE')}` },
        { label: 'M-Pesa code', value: claimed },
        { label: 'Phone', value: application.phone },
      ],
      linkPath: '/dashboard/admissions',
    });
  } else {
    revalidatePath('/dashboard/admissions');
    revalidatePath(`/dashboard/admissions/${application.id}`);
  }

  return {
    success: true,
    autoApproved,
    admissionNumber: autoAdmissionNumber,
    autoApprovalError,
    message: autoApproved
      ? 'Payment verified from our bank feed. Your admission letter has been issued.'
      : 'Transaction code received. It will be verified automatically from our bank feed and your admission letter issued.',
  };
}

export async function trackAdmission(email: string, phone: string) {
  const emailValue = email.trim();
  const phoneValue = phone.trim();
  if (!emailValue || !phoneValue) {
    return { error: 'Enter the email address and phone number you used to apply.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)) {
    return { error: 'Enter a valid email address.' };
  }
  const normalizedInputPhone = normalizePhoneForMatch(phoneValue);
  if (normalizedInputPhone.replace(/\D/g, '').length < 9) {
    return { error: 'Enter a valid phone number, e.g. 0712 345 678.' };
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('admission_applications')
      .select('id, application_number, email, phone, created_at')
      .ilike('email', emailValue)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) {
      return { error: 'We could not check your application right now. Please try again.' };
    }

    const match = ((data ?? []) as Array<{
      id: string;
      application_number: string;
      email: string;
      phone: string | null;
    }>).find(
      (application) =>
        application.email.toLowerCase() === emailValue.toLowerCase() &&
        Boolean(application.phone) &&
        normalizePhoneForMatch(application.phone as string) === normalizedInputPhone
    );

    if (!match) {
      return {
        error: 'No application matches that email address and phone number. Check the details and try again.',
      };
    }

    return {
      applicationNumber: match.application_number,
      token: createApplicationToken(match.id),
    };
  } catch {
    return { error: 'We could not check your application right now. Please try again.' };
  }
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

export async function deleteAdmissionApplication(applicationId: string) {
  const guard = await requireStaff();
  if (guard.error) return { error: guard.error };

  try {
    const admin = createAdminClient();
    const { data: application, error: fetchError } = await admin
      .from('admission_applications')
      .select('*')
      .eq('id', applicationId)
      .maybeSingle();

    if (fetchError) return { error: fetchError.message };
    if (!application) return { error: 'Application not found.' };

    // Payment attempts reference the application with ON DELETE CASCADE, so they
    // are removed with it. Student records are independent and are kept.
    const { data: deleted, error } = await admin
      .from('admission_applications')
      .delete()
      .eq('id', applicationId)
      .select('id')
      .maybeSingle();

    if (error) return { error: error.message };
    if (!deleted) return { error: 'The application could not be deleted. It may have already been removed.' };

    // Remove the uploaded result slip from private storage (best effort).
    const slipPath =
      typeof application.retake_result_slip_path === 'string'
        ? application.retake_result_slip_path
        : null;
    if (slipPath) {
      try {
        await admin.storage.from(ADMISSION_RESULT_SLIP_BUCKET).remove([slipPath]);
      } catch {
        // Deleting the application should still succeed if storage cleanup fails.
      }
    }

    const applicantName = [application.first_name, application.last_name]
      .filter(Boolean)
      .join(' ')
      .trim();

    await logAudit({
      action: 'delete',
      module: 'admissions',
      entityType: 'admission_application',
      entityId: applicationId,
      entityName: `${applicantName} (${application.application_number})`.trim(),
      details: `Deleted admission application — status ${application.status}, payment ${application.payment_status}`,
      previousValue: application,
    });

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/admissions');
    revalidatePath('/dashboard/students');
    return { success: true as const };
  } catch (error) {
    console.error('Delete admission application failed:', error);
    return {
      error:
        error instanceof Error
          ? `Could not delete the application: ${error.message}`
          : 'Could not delete the application. Please try again.',
    };
  }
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

  // Admissions is the pipeline only. Once an applicant's provisional record is
  // converted into a registered student, they live in Student List and are no
  // longer shown here as an active application.
  const rows = (data ?? []) as AdmissionApplication[];
  const linkedStudentIds = Array.from(
    new Set(rows.map((row) => row.student_id).filter((id): id is string => Boolean(id)))
  );
  if (linkedStudentIds.length > 0) {
    const { data: students, error: studentsError } = await admin
      .from('students')
      .select('id, provisional')
      .in('id', linkedStudentIds);
    if (studentsError) {
      return { error: studentsError.message, applications: [] as AdmissionApplication[] };
    }
    const registeredStudentIds = new Set(
      (students ?? [])
        .filter((student) => !(student as { provisional?: boolean | null }).provisional)
        .map((student) => student.id as string)
    );
    return {
      applications: rows.filter(
        (row) => !row.student_id || !registeredStudentIds.has(row.student_id)
      ),
    };
  }

  return { applications: rows };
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

  try {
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
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Could not load pending payments.',
      payments: [] as PendingAdmissionPayment[],
    };
  }
}

/**
 * Applicants who have paid the admission fee and received an offer letter but
 * are not yet students. They stay here, outside the student register, until
 * any payment is recorded against the invoice raised for their selected units.
 */
export async function getWaitingAdmissionStudents() {
  const guard = await requireStaff();
  if (guard.error) {
    return { error: guard.error, students: [] as WaitingAdmissionStudent[] };
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('students')
      .select(
        'id, admission_number, first_name, last_name, email, phone, profile_id, created_at, program:programs(name), intake:intakes(name)'
      )
      .eq('provisional', true)
      .order('created_at', { ascending: true })
      .limit(300);

    if (error) {
      const message = error.message.includes('provisional')
        ? 'The database is missing migration 064 (provisional students). Run migrations 064 and 065 in Supabase.'
        : error.message;
      return { error: message, students: [] as WaitingAdmissionStudent[] };
    }
    if (!data?.length) {
      return { error: null as string | null, students: [] as WaitingAdmissionStudent[] };
    }

    const studentIds = data.map((row) => row.id as string);

    const [{ data: invoices }, { data: applications }] = await Promise.all([
      admin
        .from('fee_payments')
        .select(
          'id, student_id, amount, amount_paid, status, description, created_at, term:academic_terms(name), items:fee_payment_items(id)'
        )
        .in('student_id', studentIds)
        .order('created_at', { ascending: false }),
      admin
        .from('admission_applications')
        .select('id, application_number, student_id, letter_issued_at, created_at')
        .in('student_id', studentIds)
        .order('created_at', { ascending: false }),
    ]);

    const allInvoiceRows = (invoices ?? []) as Array<{
      id: string;
      student_id: string;
      amount: number;
      amount_paid: number;
      status: string;
      description?: string | null;
      term?: { name?: string } | { name?: string }[] | null;
      items?: Array<{ id: string }> | null;
    }>;
    const admissionFeeRows = allInvoiceRows.filter((invoice) => isAdmissionFeeInvoice(invoice));
    const invoiceRows = allInvoiceRows.filter((invoice) => !isAdmissionFeeInvoice(invoice));

    const applicationRows = (applications ?? []) as Array<{
      id: string;
      application_number: string;
      student_id: string | null;
      letter_issued_at: string | null;
      created_at: string;
    }>;

    const waiting = data.map((row) => {
      const studentInvoices = invoiceRows.filter((invoice) => invoice.student_id === row.id);
      const billable = studentInvoices.filter((invoice) => invoice.status !== 'waived');
      const billed = billable.reduce((sum, invoice) => sum + Number(invoice.amount ?? 0), 0);
      const paid = billable.reduce((sum, invoice) => sum + Number(invoice.amount_paid ?? 0), 0);

      const outstanding = studentInvoices.find(
        (invoice) =>
          invoice.status !== 'waived' && Number(invoice.amount ?? 0) - Number(invoice.amount_paid ?? 0) > 0.01
      );
      const primaryInvoice = outstanding ?? studentInvoices[0] ?? null;
      const term = Array.isArray(primaryInvoice?.term) ? primaryInvoice?.term[0] : primaryInvoice?.term;

      const application = applicationRows.find((item) => item.student_id === row.id) ?? null;
      const program = Array.isArray(row.program) ? row.program[0] : row.program;
      const intake = Array.isArray(row.intake) ? row.intake[0] : row.intake;

      const studentAdmissionFees = admissionFeeRows.filter(
        (invoice) => invoice.student_id === row.id
      );
      const admissionFeeBilled = studentAdmissionFees.reduce(
        (sum, invoice) => sum + Number(invoice.amount ?? 0),
        0
      );
      const admissionFeePaid = studentAdmissionFees.reduce(
        (sum, invoice) => sum + Number(invoice.amount_paid ?? 0),
        0
      );
      const admissionFeeReceipt =
        studentAdmissionFees.find((invoice) => Number(invoice.amount_paid ?? 0) > 0) ?? null;
      const admissionFeeStatus: WaitingAdmissionStudent['admissionFeeStatus'] =
        studentAdmissionFees.length === 0
          ? null
          : studentAdmissionFees.every((invoice) => invoice.status === 'waived') &&
              admissionFeePaid <= 0.01
            ? 'waived'
            : admissionFeeBilled > 0 && admissionFeePaid >= admissionFeeBilled - 0.01
              ? 'paid'
              : admissionFeePaid > 0.01
                ? 'partial'
                : 'pending';

      return {
        studentId: row.id as string,
        admissionNumber: (row.admission_number as string | null) ?? null,
        firstName: row.first_name as string,
        lastName: (row.last_name as string | null) ?? null,
        email: row.email as string,
        phone: (row.phone as string | null) ?? null,
        programName: (program as { name?: string } | null)?.name ?? null,
        intakeName: (intake as { name?: string } | null)?.name ?? null,
        admittedAt:
          application?.letter_issued_at ??
          (row.created_at as string),
        applicationId: application?.id ?? null,
        applicationNumber: application?.application_number ?? null,
        termName: term?.name ?? null,
        unitCount: studentInvoices.reduce(
          (sum, invoice) => sum + (invoice.items?.length ?? 0),
          0
        ),
        billed,
        paid,
        balance: Math.max(billed - paid, 0),
        admissionFeeBilled,
        admissionFeePaid,
        admissionFeeStatus,
        admissionFeeReceiptId: admissionFeeReceipt?.id ?? null,
        hasAccount: Boolean(row.profile_id),
      } satisfies WaitingAdmissionStudent;
    });

    return { error: null as string | null, students: waiting };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Could not load admitted applicants.',
      students: [] as WaitingAdmissionStudent[],
    };
  }
}

/**
 * Permanently remove an admitted applicant who is still waiting for unit fees.
 * Only provisional (waiting) records can be removed here; students already in
 * the register are deleted from the Students page. The linked admission
 * application(s), invoice(s), payment records and portal login are removed too.
 */
export async function deleteWaitingAdmissionStudent(studentId: string) {
  const guard = await requireStaff();
  if (guard.error) return { error: guard.error };
  if (!studentId || typeof studentId !== 'string') {
    return { error: 'Waiting applicant not found.' };
  }

  try {
    const admin = createAdminClient();
    const { data: student, error: studentError } = await admin
      .from('students')
      .select('id, first_name, last_name, admission_number, student_number, provisional')
      .eq('id', studentId)
      .maybeSingle();

    if (studentError) return { error: studentError.message };
    if (!student) {
      return { error: 'Waiting applicant not found. They may already have been deleted.' };
    }
    if (student.provisional !== true) {
      return {
        error:
          'This record is no longer waiting for fees. Delete it from the Student Register instead.',
      };
    }

    const reference = String(student.admission_number || student.student_number || '').trim();
    if (!reference) {
      return { error: 'This applicant has no admission number, so deletion cannot be confirmed.' };
    }

    const { data: applications } = await admin
      .from('admission_applications')
      .select('id, application_number, retake_result_slip_path')
      .eq('student_id', studentId);

    const linkedApplications = (applications ?? []) as Array<{
      id: string;
      application_number?: string | null;
      retake_result_slip_path?: string | null;
    }>;

    // Reuse the permanent student cleanup so invoices, enrollments, payment
    // submissions, the linked portal login and audit trail are handled
    // consistently with Students → Delete.
    const deletion = await deleteStudentCompletely(studentId, reference);
    if ('error' in deletion) {
      return { error: deletion.error ?? 'Could not delete the waiting applicant.' };
    }

    if (linkedApplications.length > 0) {
      const { error: applicationDeleteError } = await admin
        .from('admission_applications')
        .delete()
        .in(
          'id',
          linkedApplications.map((application) => application.id)
        );

      if (applicationDeleteError) {
        console.warn(
          'deleteWaitingAdmissionStudent: failed to remove linked admission application:',
          applicationDeleteError.message
        );
      } else {
        const slipPaths = linkedApplications
          .map((application) =>
            typeof application.retake_result_slip_path === 'string'
              ? application.retake_result_slip_path
              : null
          )
          .filter((path): path is string => Boolean(path));
        if (slipPaths.length > 0) {
          try {
            await admin.storage.from(ADMISSION_RESULT_SLIP_BUCKET).remove(slipPaths);
          } catch {
            // Storage cleanup is best effort.
          }
        }
      }
    }

    await logAudit({
      action: 'delete',
      module: 'admissions',
      entityType: 'admission_application',
      entityId: studentId,
      entityName: `${student.first_name} ${student.last_name} (${reference})`.trim(),
      details: `Deleted admitted applicant waiting for fees · linked application(s): ${
        linkedApplications.map((application) => application.application_number).filter(Boolean).join(', ') || 'none'
      }`,
    });

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/admissions');
    revalidatePath('/dashboard/students');
    revalidatePath('/dashboard/fees');
    revalidatePath('/dashboard/enrollments');
    revalidatePath('/dashboard/reports');

    return {
      success: true as const,
      warning: 'warning' in deletion ? deletion.warning : undefined,
    };
  } catch (error) {
    console.error('Delete waiting admission student failed:', error);
    return {
      error:
        error instanceof Error
          ? `Could not delete the waiting applicant: ${error.message}`
          : 'Could not delete the waiting applicant. Please try again.',
    };
  }
}

/* ------------------------------------------------------------------ */
/* Applicant self-service account                                      */
/* ------------------------------------------------------------------ */

type AdminAuthUser = {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
};

type AdminAuth = {
  listUsers: (params?: { page?: number; perPage?: number }) => Promise<{
    data: { users: AdminAuthUser[] } | null;
    error: { message: string } | null;
  }>;
  createUser: (attributes: {
    email: string;
    password: string;
    email_confirm?: boolean;
    user_metadata?: Record<string, unknown>;
  }) => Promise<{ data: { user: AdminAuthUser } | null; error: { message: string } | null }>;
  updateUserById: (
    id: string,
    attributes: {
      password?: string;
      email_confirm?: boolean;
      user_metadata?: Record<string, unknown>;
    }
  ) => Promise<{ error: { message: string } | null }>;
  deleteUser: (id: string) => Promise<{ error: { message: string } | null }>;
};

/**
 * Lets a verified applicant create the portal account they need to pay their
 * unit fees online. Authorisation is the signed application link that was
 * issued when the application was submitted (14-day expiry).
 */
export async function createApplicantAccount(input: {
  applicationNumber: string;
  token: string;
  password: string;
  confirmPassword: string;
}) {
  const applicationId = verifyApplicationToken(input.token);
  const application = await getApplicationByNumber(input.applicationNumber);
  if (!applicationId || !application || application.id !== applicationId) {
    return {
      error:
        'This link is invalid or has expired. Open “Track My Application” to request a fresh link.',
    };
  }
  if (application.status !== 'admitted' || !application.student_id) {
    return {
      error:
        'Your admission is not complete yet. Set up your account once your admission letter has been issued.',
    };
  }

  const password = input.password ?? '';
  if (password.length < 8) {
    return { error: 'Choose a password with at least 8 characters.' };
  }
  if (password.length > 72) {
    return { error: 'Passwords can be at most 72 characters.' };
  }
  if (password !== input.confirmPassword) {
    return { error: 'The two passwords do not match.' };
  }

  const email = application.email.trim().toLowerCase();
  const fullName = [application.first_name, application.last_name]
    .filter(Boolean)
    .join(' ')
    .trim();

  const admin = createAdminClient();
  const { data: student, error: studentError } = await admin
    .from('students')
    .select('id, profile_id, first_name, last_name')
    .eq('id', application.student_id)
    .maybeSingle();

  if (studentError || !student) {
    return {
      error: 'We could not find your admission record. Contact the admissions office.',
    };
  }
  if (student.profile_id) {
    return {
      error: 'An account already exists for this application. Sign in with your email and password.',
    };
  }

  // One email address can only belong to one student record. If an older
  // duplicate record exists, stop here instead of linking two students to the
  // same login account.
  const { students: sameEmailStudents, error: sameEmailError } = await findStudentsByEmail(admin,
    email);
  if (sameEmailError) {
    return { error: `Could not check existing student records: ${sameEmailError}` };
  }
  if (sameEmailStudents.some((row) => row.id !== student.id)) {
    return {
      error:
        'This email is already used by another student record. Contact the admissions office so we can merge the records before creating your account.',
    };
  }

  const authAdmin = (admin.auth as unknown as { admin: AdminAuth }).admin;

  // Reuse an existing auth user for this email instead of failing the signup.
  let existingUser: AdminAuthUser | null = null;
  for (let page = 1; page <= 5 && !existingUser; page += 1) {
    const { data, error } = await authAdmin.listUsers({ page, perPage: 1000 });
    if (error) {
      return { error: `Could not check existing accounts: ${error.message}` };
    }
    const users = data?.users ?? [];
    existingUser =
      users.find((user) => normalizeEmail(user.email) === email) ?? null;
    if (users.length < 1000) break;
  }

  let userId: string | null = null;
  let createdUserId: string | null = null;

  // Never attach this email to a profile that belongs to a different account.
  // Run this check before creating or updating any login credentials.
  const { profile: profileWithEmail, error: profileEmailError } = await findProfileByEmail(
    admin,
    email
  );
  if (profileEmailError) {
    return { error: `Could not check existing profiles: ${profileEmailError}` };
  }
  if (profileWithEmail && profileWithEmail.id !== existingUser?.id) {
    return {
      error:
        'This email is already used by another portal account. Sign in with that account or contact the admissions office.',
    };
  }

  if (existingUser) {
    const { data: profile } = await admin
      .from('profiles')
      .select('id, role')
      .eq('id', existingUser.id)
      .maybeSingle();

    if (profile?.role && profile.role !== 'student') {
      return {
        error:
          'This email is already used by a staff account. Contact the admissions office to change the email on your application.',
      };
    }

    // A login account may only be linked to one student record.
    const { data: linkedStudent, error: linkedStudentError } = await admin
      .from('students')
      .select('id')
      .eq('profile_id', existingUser.id)
      .neq('id', student.id)
      .limit(1)
      .maybeSingle();
    if (linkedStudentError) {
      return { error: `Could not check linked student accounts: ${linkedStudentError.message}` };
    }
    if (linkedStudent) {
      return {
        error:
          'This email is already linked to another student account. Sign in with that account or contact the admissions office.',
      };
    }

    const { error: updateError } = await authAdmin.updateUserById(existingUser.id, {
      password,
      email_confirm: true,
      user_metadata: {
        ...(existingUser.user_metadata ?? {}),
        role: 'student',
        full_name: fullName,
      },
    });
    if (updateError) return { error: updateError.message };

    userId = existingUser.id;
  } else {
    const { data: created, error: createError } = await authAdmin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { role: 'student', full_name: fullName },
    });

    if (createError || !created?.user) {
      return { error: createError?.message ?? 'Could not create your account.' };
    }

    userId = created.user.id;
    createdUserId = created.user.id;
  }

  if (!userId) {
    return { error: 'Could not create your account. Please try again.' };
  }

  // `on_auth_user_created` (see migration 001) already inserts a profiles row
  // for every new auth user, so a plain insert here fails with a duplicate key
  // on profiles_pkey. Upsert keeps this safe for new users, existing users and
  // retried setups that were left half finished.
  const { error: profileError } = await admin.from('profiles').upsert(
    {
      id: userId,
      email,
      full_name: fullName,
      role: 'student',
      must_change_password: false,
    },
    { onConflict: 'id' }
  );

  if (profileError) {
    if (createdUserId) {
      await authAdmin.deleteUser(createdUserId);
    }
    return { error: `Could not prepare your student profile: ${profileError.message}` };
  }

  const { error: linkError } = await admin
    .from('students')
    .update({ profile_id: userId })
    .eq('id', student.id);

  if (linkError) {
    return { error: linkError.message };
  }

  revalidatePath('/dashboard/admissions');
  revalidatePath('/dashboard/students');

  // Sign the applicant in so they land straight on their fee statement.
  const supabase = await createClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (signInError) {
    return {
      error: 'Your account was created. Sign in at the login page with the password you just chose.',
    };
  }

  return { success: true as const };
}

export async function getAdmissionDetails(id: string) {
  const guard = await requireStaff();
  if (guard.error) {
    return {
      error: guard.error,
      application: null,
      payments: [],
      resultSlipUrl: null as string | null,
    };
  }

  const application = await getApplicationById(id);
  if (!application) {
    return {
      error: 'Application not found.',
      application: null,
      payments: [],
      resultSlipUrl: null as string | null,
    };
  }
  const payments = await getApplicationPayments(id);
  const resultSlipUrl = application.retake_result_slip_path
    ? await getRetakeResultSlipSignedUrl(application.retake_result_slip_path)
    : null;
  return { application, payments, resultSlipUrl, error: null as string | null };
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
  const { data: rejectedRows, error } = await admin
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
    .eq('id', paymentId)
    .eq('status', 'pending')
    .select('id');

  if (error) return { error: error.message };
  if (!rejectedRows || rejectedRows.length === 0) {
    return { error: 'This payment has already been processed.' };
  }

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
  const reviewerId = await currentProfileId();

  if (action === 'regenerate_letter') {
    if (!application.student_id) {
      return { error: 'Admission has not been finalised yet. Please try again.' };
    }
    await admin
      .from('admission_applications')
      .update({ letter_issued_at: now, updated_at: now })
      .eq('id', applicationId);
    revalidatePath(`/dashboard/admissions/${applicationId}`);
    return { success: true, message: 'Admission letter regenerated.' };
  }

  const isRetake = application.applicant_type === 'retake';
  const retakeReviewStatus = resolveRetakeReviewStatus(application);

  if (action === 'approve') {
    if (application.status === 'admitted' && application.student_id) {
      return { success: true, message: 'Application is already admitted.' };
    }
    if (isRetake) {
      if (application.status === 'rejected' || application.status === 'withdrawn') {
        return {
          error:
            'This retake application is closed. Ask the applicant to submit a new application with their result slip.',
        };
      }
      if (retakeReviewStatus === 'declined') {
        return {
          error:
            'This retake application was declined. Ask the applicant to submit a new application with a valid result slip.',
        };
      }
      if (!application.retake_result_slip_path) {
        return {
          error:
            'This retake application has no result slip attached, so it cannot be approved. Decline it and ask the applicant to reapply with the slip.',
        };
      }
    }
    const finalized = await finalizeAdmission(
      applicationId,
      isRetake ? { allowRetakeApproval: true, reviewedBy: reviewerId } : undefined
    );
    if (finalized.error) return { error: finalized.error };
    const { error: approveError } = await admin
      .from('admission_applications')
      .update({
        status: 'admitted',
        admin_notes: notes?.trim() || application.admin_notes,
        reviewed_by: reviewerId ?? application.reviewed_by,
        reviewed_at: now,
        letter_issued_at: now,
        updated_at: now,
        ...(isRetake
          ? {
              retake_review_status: 'approved',
              retake_reviewed_at: now,
              retake_reviewed_by: reviewerId ?? application.retake_reviewed_by ?? null,
            }
          : {}),
      })
      .eq('id', applicationId);
    if (approveError) return { error: approveError.message };
  } else if (action === 'reject' || action === 'defer') {
    if (application.status === 'admitted' || application.student_id) {
      return {
        error: 'Admitted applications cannot be rejected or deferred. Delete the admission or update the student record instead.',
      };
    }
    if (action === 'reject' && isRetake && !notes?.trim()) {
      return {
        error: 'Add a reason explaining why the retake application is being declined.',
      };
    }
    const nextStatus = action === 'reject' ? 'rejected' : 'deferred';
    const decliningRetake = action === 'reject' && isRetake;
    const { data: updatedRows, error: reviewError } = await admin
      .from('admission_applications')
      .update({
        status: nextStatus,
        admin_notes: notes?.trim() || application.admin_notes,
        reviewed_by: reviewerId ?? application.reviewed_by,
        reviewed_at: now,
        updated_at: now,
        ...(decliningRetake
          ? {
              retake_review_status: 'declined',
              retake_reviewed_at: now,
              retake_reviewed_by: reviewerId ?? application.retake_reviewed_by ?? null,
            }
          : {}),
      })
      .eq('id', applicationId)
      .is('student_id', null)
      .neq('status', 'admitted')
      .select('id');
    if (reviewError) return { error: reviewError.message };
    if (!updatedRows || updatedRows.length === 0) {
      return { error: 'Application status changed. Refresh the page and try again.' };
    }
  } else {
    return { error: 'Unsupported review action.' };
  }

  revalidatePath('/dashboard/admissions');
  revalidatePath(`/dashboard/admissions/${applicationId}`);
  revalidatePath('/apply', 'layout');
  return { success: true };
}
