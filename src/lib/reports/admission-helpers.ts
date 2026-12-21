import {
  ADMISSION_FEE,
  type AdmissionApplication,
} from '@/lib/admissions-constants';

export function admissionApplicantName(application: AdmissionApplication) {
  return [application.first_name, application.middle_name, application.last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
}

export function admissionIsPaid(application: AdmissionApplication) {
  return application.payment_status === 'paid' || application.status === 'paid' || application.status === 'admitted';
}

export function admissionIsAdmitted(application: AdmissionApplication) {
  return application.status === 'admitted';
}

export function admissionIsPendingPayment(application: AdmissionApplication) {
  return (
    !admissionIsPaid(application) &&
    !admissionIsAdmitted(application) &&
    !['rejected', 'withdrawn'].includes(application.status)
  );
}

export function admissionIsRejected(application: AdmissionApplication) {
  return application.status === 'rejected' || application.status === 'withdrawn';
}

export function admissionFeeAmount(application: AdmissionApplication) {
  const fee = Number(application.admission_fee);
  return Number.isFinite(fee) && fee > 0 ? fee : ADMISSION_FEE;
}

export function admissionFeesCollected(applications: AdmissionApplication[]) {
  return applications
    .filter(admissionIsPaid)
    .reduce((sum, application) => sum + admissionFeeAmount(application), 0);
}
