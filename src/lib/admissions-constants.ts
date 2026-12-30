/**
 * Client-safe admissions constants and types.
 *
 * This module must not import Node.js built-ins or Supabase server clients:
 * it is shared with client components such as the application wizard.
 */

export const ADMISSION_FEE = 500;
export const ADMISSION_FEE_LABEL = 'Admission / Application Fee';

export const ADMISSION_STATUSES = [
  'submitted',
  'payment_pending',
  'paid',
  'admitted',
  'rejected',
  'deferred',
  'withdrawn',
] as const;

export type AdmissionStatus = (typeof ADMISSION_STATUSES)[number];
export const ADMISSION_PAYMENT_STATUSES = ['unpaid', 'pending', 'paid', 'failed'] as const;
export type AdmissionPaymentStatus = (typeof ADMISSION_PAYMENT_STATUSES)[number];

export const ADMISSION_APPLICANT_TYPES = ['first_time', 'retake'] as const;
export type AdmissionApplicantType = (typeof ADMISSION_APPLICANT_TYPES)[number];

export const ADMISSION_APPLICANT_TYPE_LABELS: Record<AdmissionApplicantType, string> = {
  first_time: 'First time',
  retake: 'Retake',
};

export const ADMISSION_STATUS_LABELS: Record<AdmissionStatus, string> = {
  submitted: 'Application received',
  payment_pending: 'Awaiting payment confirmation',
  paid: 'Payment verified',
  admitted: 'Admitted',
  rejected: 'Not successful',
  deferred: 'Deferred',
  withdrawn: 'Withdrawn',
};

export const ADMISSION_PAYMENT_LABELS: Record<AdmissionPaymentStatus, string> = {
  unpaid: 'Not paid',
  pending: 'Payment pending',
  paid: 'Paid',
  failed: 'Payment failed',
};

export interface AdmissionProgrammeSummary {
  id: string;
  name: string;
  code: string;
  tuition_fee: number;
  duration_months: number;
}

export interface AdmissionIntakeSummary {
  id: string;
  name: string;
  code: string;
}

export interface AdmissionUnitOption {
  /** Course id; this is what the applicant selects. */
  id: string;
  curriculum_id: string;
  code: string;
  name: string;
  credits: number;
  unit_fee: number;
  semester: number;
}

export interface AdmissionSelectedUnit {
  id: string;
  code: string;
  name: string;
  /** Fee snapshot at application time. */
  unit_fee?: number;
  semester: number;
}

export interface AdmissionApplication {
  id: string;
  application_number: string;
  first_name: string;
  middle_name: string | null;
  last_name: string | null;
  email: string;
  phone: string;
  gender: string | null;
  date_of_birth: string | null;
  nationality: string | null;
  id_number: string | null;
  county: string | null;
  town: string | null;
  address: string | null;
  education_level: string | null;
  education_institution: string | null;
  education_year: string | null;
  education_grade: string | null;
  program_id: string;
  intake_id: string | null;
  study_mode: string | null;
  personal_statement: string | null;
  curriculum_id?: string | null;
  selected_units?: AdmissionSelectedUnit[] | null;
  status: AdmissionStatus;
  payment_status: AdmissionPaymentStatus;
  /** First-time student or retaking a unit. Retakes never pay an admission fee. */
  applicant_type?: AdmissionApplicantType | null;
  admission_fee: number;
  paid_at: string | null;
  mpesa_receipt_number: string | null;
  mpesa_checkout_request_id: string | null;
  student_id: string | null;
  admission_number: string | null;
  letter_issued_at: string | null;
  admin_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  program?: AdmissionProgrammeSummary | null;
  intake?: AdmissionIntakeSummary | null;
}

export interface AdmissionPayment {
  id: string;
  application_id: string;
  amount: number;
  phone_number: string;
  method: 'stk' | 'manual';
  status: 'pending' | 'completed' | 'failed' | 'cancelled';
  merchant_request_id: string | null;
  checkout_request_id: string | null;
  result_code: number | null;
  result_desc: string | null;
  mpesa_receipt_number: string | null;
  claimed_reference: string | null;
  verified_by: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * An applicant who has an offer letter and a provisional student record but
 * is held outside the student register until the billed unit fees are cleared.
 */
export interface WaitingAdmissionStudent {
  studentId: string;
  admissionNumber: string | null;
  firstName: string;
  lastName: string | null;
  email: string;
  phone: string | null;
  programName: string | null;
  intakeName: string | null;
  admittedAt: string;
  applicationId: string | null;
  applicationNumber: string | null;
  termName: string | null;
  unitCount: number;
  billed: number;
  paid: number;
  balance: number;
  /** True once the applicant has created and linked a portal account. */
  hasAccount: boolean;
}

/** A manual M-Pesa transaction code waiting for staff verification. */
export interface PendingAdmissionPayment {
  id: string;
  application_id: string;
  amount: number;
  phone_number: string;
  claimed_reference: string | null;
  created_at: string;
  application: {
    id: string;
    application_number: string;
    first_name: string;
    last_name: string | null;
    email: string;
    phone: string;
    status: AdmissionStatus;
    program: { name: string; code: string } | null;
  } | null;
}
