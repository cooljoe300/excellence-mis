import Link from 'next/link';
import { ArrowLeft, Clock } from 'lucide-react';
import { AdmissionLetter } from '@/components/students/admission-letter';
import { InvalidLink } from '@/components/admissions/invalid-link';
import {
  ensureAdmissionFinalized,
  getAdmissionStudent,
  getApplicationByNumber,
  getPublicRetakeFeePerUnit,
  resolveRetakeReviewStatus,
  verifyApplicationToken,
} from '@/lib/admissions';
import { formatCurrency } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Admission letter | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
  robots: { index: false, follow: false },
};

export default async function AdmissionLetterDownloadPage({
  params,
  searchParams,
}: {
  params: Promise<{ applicationNumber: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { applicationNumber } = await params;
  const { t } = await searchParams;

  const applicationId = verifyApplicationToken(t);
  let application = await getApplicationByNumber(decodeURIComponent(applicationNumber));

  if (!applicationId || !application || application.id !== applicationId) {
    return <InvalidLink />;
  }

  application = await ensureAdmissionFinalized(application);

  if (application.status !== 'admitted' || !application.student_id) {
    const retakePending =
      application.applicant_type === 'retake' &&
      application.status !== 'rejected' &&
      resolveRetakeReviewStatus(application) !== 'approved';
    const admissionFee = Number(application.admission_fee ?? 0);
    const awaitingPayment =
      !retakePending &&
      application.applicant_type !== 'retake' &&
      admissionFee > 0 &&
      application.payment_status !== 'paid' &&
      application.status !== 'rejected' &&
      application.status !== 'deferred';
    return (
      <section className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
          <Clock className="h-7 w-7" />
        </div>
        <h1 className="mt-6 text-2xl font-bold text-slate-900">
          {retakePending
            ? 'Retake review in progress'
            : awaitingPayment
              ? 'Admission fee payment required'
              : 'Admission letter not ready yet'}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          {retakePending
            ? 'Your retake application is awaiting verification of your uploaded result slip. The admission letter will be issued only if the admissions office approves your retake.'
            : awaitingPayment
              ? `Your admission letter is issued automatically as soon as your one-time admission fee of ${formatCurrency(admissionFee)} is confirmed. Pay the admission fee from your application status page to continue.`
              : 'Your admission letter is issued automatically as soon as your application is admitted. Check your application status for the latest update.'}
        </p>
        <Link
          href={`/apply/${encodeURIComponent(application.application_number)}?t=${encodeURIComponent(t as string)}`}
          className="mt-8 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to application status
        </Link>
      </section>
    );
  }

  const student = await getAdmissionStudent(application);

  if (!student) {
    return <InvalidLink title="Admission record unavailable" message="Please contact the admissions office so we can re-issue your admission letter." />;
  }

  const isRetake = application.applicant_type === 'retake';
  const retakeFeePerUnit = isRetake ? await getPublicRetakeFeePerUnit() : 0;

  return (
    <div className="bg-slate-100 px-4 py-8 sm:px-6">
      <div className="mx-auto mb-4 max-w-2xl">
        <Link
          href={`/apply/${encodeURIComponent(application.application_number)}?t=${encodeURIComponent(t as string)}`}
          className="no-print inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to application status
        </Link>
      </div>
      <AdmissionLetter
        student={student}
        enrollments={[]}
        units={application.selected_units ?? []}
        admissionFee={Number(application.admission_fee)}
        isRetake={isRetake}
        retakeFeePerUnit={retakeFeePerUnit}
      />

      <div className="no-print mx-auto mt-4 max-w-2xl rounded-xl border border-slate-200 bg-white p-5">
        <p className="text-sm font-semibold text-slate-900">
          {application.applicant_type === 'retake'
            ? 'Next step — register your retake units'
            : 'Next step — pay your unit fees'}
        </p>
        <p className="mt-1 text-sm text-slate-600">
          {application.applicant_type === 'retake'
            ? 'No admission fee applies. Create a student account with the email on your application to register your retake units and pay the retake fee from the student portal.'
            : 'Your place is reserved. Create a student account with the email on your application to view the invoice and pay by M-Pesa; you become a registered student as soon as any payment is recorded toward the invoice.'}
        </p>
        <Link
          href={
            student.profile_id
              ? '/login'
              : `/apply/${encodeURIComponent(application.application_number)}/account?t=${encodeURIComponent(t as string)}`
          }
          className="mt-3 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
        >
          {student.profile_id ? 'Sign in to pay fees' : 'Create your student account'}
        </Link>
      </div>
    </div>
  );
}
