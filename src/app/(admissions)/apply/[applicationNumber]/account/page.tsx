import Link from 'next/link';
import { ArrowLeft, Clock, KeyRound } from 'lucide-react';
import { ApplicantAccountForm } from '@/components/admissions/applicant-account-form';
import { InvalidLink } from '@/components/admissions/invalid-link';
import {
  ensureAdmissionFinalized,
  getAdmissionFeeSummary,
  getAdmissionStudent,
  getApplicationByNumber,
  resolveRetakeReviewStatus,
  verifyApplicationToken,
} from '@/lib/admissions';
import { formatCurrency } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Student account setup | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
  robots: { index: false, follow: false },
};

export default async function ApplicantAccountPage({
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

  const token = t as string;
  const statusHref = `/apply/${encodeURIComponent(application.application_number)}?t=${encodeURIComponent(token)}`;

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
            ? 'Account setup awaits retake approval'
            : awaitingPayment
              ? 'Admission fee payment required'
              : 'Account setup not open yet'}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          {retakePending
            ? 'Your retake application is still awaiting admissions review of your result slip. You can create your student account once the retake is approved.'
            : awaitingPayment
              ? `Your student account can be created once your one-time admission fee of ${formatCurrency(admissionFee)} is confirmed. Pay the admission fee from your application status page to continue.`
              : 'Your student account can be created as soon as your application is admitted. Check your application status for the latest update.'}
        </p>
        <Link
          href={statusHref}
          className="mt-8 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to application status
        </Link>
      </section>
    );
  }

  const student = await getAdmissionStudent(application);
  const applicantName = [application.first_name, application.last_name]
    .filter(Boolean)
    .join(' ');

  if (!student) {
    return (
      <InvalidLink
        title="Admission record unavailable"
        message="Please contact the admissions office so we can re-issue your admission record."
      />
    );
  }

  if (student.profile_id) {
    return (
      <section className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
          <KeyRound className="h-7 w-7" />
        </div>
        <h1 className="mt-6 text-2xl font-bold text-slate-900">Your account is already set up</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          Sign in with <span className="font-medium text-slate-900">{application.email}</span> to
          view your fee statement and pay your unit fees.
        </p>
        <Link
          href="/login"
          className="mt-8 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover"
        >
          Sign in to the student portal
        </Link>
      </section>
    );
  }

  const feeSummary = await getAdmissionFeeSummary(student.id);

  return (
    <section className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:py-14">
      <Link
        href={statusHref}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to application status
      </Link>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-hover">
            Student account
          </p>
          <h1 className="mt-2 text-3xl font-bold text-slate-900">Create your login</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {applicantName}, your admission is confirmed. Create an account with the email on your
            application, then{' '}
            {application.applicant_type === 'retake'
              ? 'pay the retake fee for the units you register in by M-Pesa from the student portal.'
              : 'pay your first-semester unit fees by M-Pesa from the student portal.'}{' '}
            Your place converts to a registered student as soon as any payment is recorded toward
            the invoice; the remaining balance stays on your fee statement.
          </p>

          <div className="mt-6">
            <ApplicantAccountForm
              applicationNumber={application.application_number}
              token={token}
              email={application.email}
            />
          </div>
        </div>

        <aside className="h-fit rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <h2 className="text-sm font-semibold text-slate-900">Your admission</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Application</dt>
              <dd className="font-mono text-xs font-semibold text-slate-900">
                {application.application_number}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Admission no.</dt>
              <dd className="font-mono text-xs font-semibold text-slate-900">
                {application.admission_number ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Programme</dt>
              <dd className="text-right text-slate-900">{application.program?.name ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Units billed</dt>
              <dd className="text-slate-900">{feeSummary.unitCount}</dd>
            </div>
            <div className="flex justify-between gap-3 border-t border-slate-200 pt-2">
              <dt className="text-slate-500">Fees payable</dt>
              <dd className="font-semibold text-slate-900">
                {formatCurrency(feeSummary.billed)}
              </dd>
            </div>
            {feeSummary.balance > 0.01 && (
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Outstanding</dt>
                <dd className="font-semibold text-red-600">
                  {formatCurrency(feeSummary.balance)}
                </dd>
              </div>
            )}
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            Keep this page private — the link is what proves this application belongs to you.
          </p>
        </aside>
      </div>
    </section>
  );
}
