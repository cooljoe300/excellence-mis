import Link from 'next/link';
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  XCircle,
} from 'lucide-react';
import { InvalidLink } from '@/components/admissions/invalid-link';
import {
  ADMISSION_APPLICANT_TYPE_LABELS,
  ADMISSION_FEE,
  ADMISSION_PAYMENT_LABELS,
  ADMISSION_RETAKE_REVIEW_LABELS,
  ADMISSION_STATUS_LABELS,
  ensureAdmissionFinalized,
  getAdmissionFeeSummary,
  getAdmissionStudent,
  getApplicationByNumber,
  getApplicationPayments,
  resolveRetakeReviewStatus,
  verifyApplicationToken,
} from '@/lib/admissions';
import { cn, formatCurrency, formatDate } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Application status | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
  robots: { index: false, follow: false },
};

const statusStyles: Record<string, string> = {
  submitted: 'bg-blue-50 text-blue-700 border-blue-200',
  payment_pending: 'bg-amber-50 text-amber-700 border-amber-200',
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  admitted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  deferred: 'bg-amber-50 text-amber-700 border-amber-200',
  withdrawn: 'bg-slate-50 text-slate-600 border-slate-200',
};

export default async function AdmissionStatusPage({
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
  const admitted = application.status === 'admitted' && Boolean(application.admission_number);
  const letterHref = `/apply/${encodeURIComponent(application.application_number)}/letter?t=${encodeURIComponent(token)}`;
  const accountHref = `/apply/${encodeURIComponent(application.application_number)}/account?t=${encodeURIComponent(token)}`;
  const applicantName = [application.first_name, application.last_name].filter(Boolean).join(' ');
  const selectedUnits = application.selected_units ?? [];
  const feeSummary =
    admitted && application.student_id
      ? await getAdmissionFeeSummary(application.student_id)
      : null;
  const admissionStudent =
    admitted && application.student_id ? await getAdmissionStudent(application) : null;
  const hasAccount = Boolean(admissionStudent?.profile_id);
  const isRetake = application.applicant_type === 'retake';
  const retakeReviewStatus = resolveRetakeReviewStatus(application);
  const retakeDeclined = isRetake && application.status === 'rejected' && retakeReviewStatus === 'declined';
  const retakePendingReview =
    isRetake && application.status !== 'admitted' && retakeReviewStatus === 'pending';
  const admissionFee = Number(application.admission_fee ?? ADMISSION_FEE);
  const requiresPayment = !isRetake && admissionFee > 0;
  const paymentConfirmed = application.payment_status === 'paid' || admitted;
  const payments = requiresPayment ? await getApplicationPayments(application.id) : [];
  const latestPayment = payments[0] ?? null;
  const payHref = `/apply/${encodeURIComponent(application.application_number)}/pay?t=${encodeURIComponent(token)}`;

  const timeline = [
    {
      title: 'Application received',
      detail: formatDate(application.created_at),
      state: 'done' as const,
    },
    ...(requiresPayment
      ? [
          {
            title: 'Admission fee payment',
            detail: paymentConfirmed
              ? `Confirmed${application.mpesa_receipt_number ? ` · ${application.mpesa_receipt_number}` : ''}${application.paid_at ? ` · ${formatDate(application.paid_at)}` : ''}`
              : application.payment_status === 'pending'
                ? 'Payment submitted — awaiting confirmation'
                : application.payment_status === 'failed'
                  ? 'Payment was not completed — retry to confirm your place'
                  : `Pay ${formatCurrency(admissionFee)} to confirm your place`,
            state: paymentConfirmed
              ? ('done' as const)
              : application.status === 'rejected' || application.status === 'deferred'
                ? ('todo' as const)
                : application.payment_status === 'failed'
                  ? ('failed' as const)
                  : ('current' as const),
          },
        ]
      : []),
    {
      title: 'Admission decision',
      detail:
        application.status === 'admitted'
          ? 'Admitted'
          : application.status === 'rejected'
            ? retakeDeclined
              ? 'Retake declined'
              : 'Not successful'
            : application.status === 'deferred'
              ? 'Deferred to a later intake'
              : retakePendingReview
                ? 'Awaiting result slip review'
                : requiresPayment && !paymentConfirmed
                  ? 'Automatic once the admission fee is confirmed'
                  : 'Under review',
      state:
        application.status === 'admitted'
          ? ('done' as const)
          : application.status === 'rejected'
            ? ('failed' as const)
            : application.status === 'deferred'
              ? ('current' as const)
              : retakePendingReview
                ? ('current' as const)
                : requiresPayment && !paymentConfirmed
                  ? ('todo' as const)
                  : ('current' as const),
    },
    {
      title: 'Admission letter',
      detail: application.letter_issued_at
        ? `Issued ${formatDate(application.letter_issued_at)}`
        : retakePendingReview
          ? 'Issued if your retake is approved'
          : requiresPayment && !paymentConfirmed
            ? 'Issued as soon as the admission fee is confirmed'
            : 'Issued automatically after admission',
      state: application.letter_issued_at ? ('done' as const) : ('todo' as const),
    },
    {
      title: 'Student account',
      detail: hasAccount
        ? 'Created — sign in to the student portal'
        : admitted
          ? 'Ready to create'
          : requiresPayment && !paymentConfirmed
            ? 'Available after payment and admission'
            : 'Available after admission',
      state: hasAccount ? ('done' as const) : admitted ? ('current' as const) : ('todo' as const),
    },
  ];

  return (
    <section className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:py-14">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-hover">
            Application status
          </p>
          <h1 className="mt-2 text-3xl font-bold text-slate-900">{application.application_number}</h1>
          <p className="mt-2 text-slate-600">
            {applicantName} · {application.program?.name ?? 'Programme'}
          </p>
        </div>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 self-start rounded-full border px-4 py-1.5 text-xs font-semibold',
            statusStyles[application.status] ?? statusStyles.withdrawn
          )}
        >
          {admitted ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
          {ADMISSION_STATUS_LABELS[application.status]}
        </span>
      </div>

      {admitted && (
        <div className="mt-8 rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-emerald-900">Congratulations — you are admitted!</h2>
              <p className="mt-1 text-sm text-emerald-800">
                Your official admission number is{' '}
                <span className="font-mono font-bold">{application.admission_number}</span>. Your
                admission letter is ready to download.
              </p>
              <Link
                href={letterHref}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <Download className="h-4 w-4" />
                View / download admission letter
              </Link>

              {!hasAccount && (
                <div className="mt-4">
                  <Link
                    href={accountHref}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                  >
                    Create your student account
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              )}

              {feeSummary && feeSummary.billed > 0 && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-white/80 p-4">
                  <p className="text-sm font-semibold text-emerald-900">
                    {application.applicant_type === 'retake'
                      ? 'Retake unit fees'
                      : 'First-semester unit fees'}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-sm text-emerald-800">
                    <span>
                      Invoiced <strong>{formatCurrency(feeSummary.billed)}</strong>
                    </span>
                    <span>
                      Paid <strong>{formatCurrency(feeSummary.paid)}</strong>
                    </span>
                    <span>
                      {feeSummary.balance > 0.01 ? (
                        <>
                          Balance{' '}
                          <strong className="text-red-700">
                            {formatCurrency(feeSummary.balance)}
                          </strong>
                        </>
                      ) : (
                        <strong className="text-emerald-700">Cleared</strong>
                      )}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-emerald-800">
                    {feeSummary.balance > 0.01
                      ? `${feeSummary.unitCount} unit${
                          feeSummary.unitCount === 1 ? '' : 's'
                        } billed${feeSummary.termName ? ` for ${feeSummary.termName}` : ''}. Your place is reserved: as soon as you make any payment toward this invoice, you are added to the student register and class access opens. The remaining balance stays on your fee statement. ${
                          hasAccount
                            ? 'Sign in to your student account to pay by M-Pesa.'
                            : 'Create your student account above to pay by M-Pesa.'
                        }`
                      : 'Your fees are cleared. You are a registered student and class access is open.'}
                  </p>
                  {feeSummary.balance > 0.01 && hasAccount && (
                    <Link
                      href="/login"
                      className="mt-3 inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                    >
                      Sign in to pay fees
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {application.status === 'rejected' && (
        <div className="mt-8 rounded-2xl border border-red-200 bg-red-50 p-6">
          <div className="flex items-start gap-4">
            <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-red-600" />
            <div>
              <h2 className="font-bold text-red-900">
                {retakeDeclined ? 'Retake application declined' : 'Application not successful'}
              </h2>
              <p className="mt-1 text-sm text-red-800">
                {application.admin_notes ||
                  (retakeDeclined
                    ? 'Your retake application was declined after reviewing your result slip. Contact the admissions office for guidance.'
                    : 'Your application was not successful this time. Contact the admissions office for guidance on the next steps.')}
              </p>
            </div>
          </div>
        </div>
      )}

      {application.status === 'deferred' && (
        <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-6">
          <div className="flex items-start gap-4">
            <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
            <div>
              <h2 className="font-bold text-amber-900">Application deferred</h2>
              <p className="mt-1 text-sm text-amber-800">
                {application.admin_notes ||
                  'Your application has been deferred to a later intake. The admissions office will contact you.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {!admitted && application.status === 'submitted' && retakePendingReview && (
        <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-6">
          <div className="flex items-start gap-4">
            <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
            <div>
              <h2 className="text-lg font-semibold text-amber-900">
                Retake application — awaiting result slip review
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-amber-900">
                We received your result slip
                {application.retake_result_slip_name ? (
                  <>
                    {' '}
                    (<span className="font-medium">{application.retake_result_slip_name}</span>)
                  </>
                ) : null}
                . The admissions office will verify it and either approve or decline your retake
                application. You are not admitted yet and your admission letter will be issued only
                if the retake is approved. Check this page for the decision.
              </p>
            </div>
          </div>
        </div>
      )}

      {!admitted &&
        requiresPayment &&
        !paymentConfirmed &&
        !['rejected', 'deferred', 'withdrawn'].includes(application.status) && (
          <div className="mt-8 rounded-2xl border border-primary/20 bg-primary/5 p-6">
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-primary">
                <Banknote className="h-6 w-6" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-lg font-semibold text-slate-900">
                    {application.payment_status === 'pending'
                      ? 'Admission fee payment — awaiting confirmation'
                      : application.payment_status === 'failed'
                        ? 'Admission fee payment not completed'
                        : 'Pay the admission fee to confirm your place'}
                  </h2>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-primary">
                    {ADMISSION_PAYMENT_LABELS[application.payment_status] ?? application.payment_status}
                  </span>
                </div>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-700">
                  {application.payment_status === 'pending' ? (
                    <>
                      We have received your admission fee payment of{' '}
                      <strong>{formatCurrency(admissionFee)}</strong>. It is verified automatically
                      against our bank feed; once confirmed, your admission letter is issued and you
                      can create your student account.
                    </>
                  ) : application.payment_status === 'failed' ? (
                    <>
                      Your admission fee payment of <strong>{formatCurrency(admissionFee)}</strong>{' '}
                      was not completed
                      {latestPayment?.result_desc ? ` (${latestPayment.result_desc})` : ''}. Retry the
                      payment to confirm your place and receive your admission letter.
                    </>
                  ) : (
                    <>
                      First-time applicants pay a one-time admission/application fee of{' '}
                      <strong>{formatCurrency(admissionFee)}</strong>. Once the payment is confirmed,
                      your admission is finalised automatically and your admission letter is issued.
                    </>
                  )}
                </p>
                <Link
                  href={payHref}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover"
                >
                  {application.payment_status === 'pending'
                    ? 'View payment options'
                    : application.payment_status === 'failed'
                      ? 'Retry payment'
                      : 'Pay admission fee'}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
        {isRetake && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-slate-900">Result slip verification</h2>
              <span
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-semibold',
                  retakeReviewStatus === 'approved'
                    ? 'bg-emerald-50 text-emerald-700'
                    : retakeReviewStatus === 'declined'
                      ? 'bg-red-50 text-red-700'
                      : 'bg-amber-50 text-amber-800'
                )}
              >
                {ADMISSION_RETAKE_REVIEW_LABELS[retakeReviewStatus]}
              </span>
            </div>
            <p className="mt-2 text-sm text-slate-700">
              {application.retake_result_slip_name
                ? `Uploaded: ${application.retake_result_slip_name}`
                : 'No result slip attached to this application.'}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {retakeReviewStatus === 'approved'
                ? 'Your result slip was verified and your retake was approved.'
                : retakeReviewStatus === 'declined'
                  ? application.admin_notes ||
                    'Your result slip did not meet the retake requirements.'
                  : 'The admissions office is reviewing your uploaded result slip before making a decision.'}
            </p>
          </div>
        )}
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-semibold text-slate-900">Progress</h2>
          <ol className="mt-5 space-y-5">
            {timeline.map((item) => (
              <li key={item.title} className="flex gap-4">
                <span
                  className={cn(
                    'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold',
                    item.state === 'done' && 'border-emerald-200 bg-emerald-50 text-emerald-700',
                    item.state === 'current' && 'border-amber-200 bg-amber-50 text-amber-700',
                    item.state === 'todo' && 'border-slate-200 bg-slate-50 text-slate-400',
                    item.state === 'failed' && 'border-red-200 bg-red-50 text-red-600'
                  )}
                >
                  {item.state === 'done' ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : item.state === 'failed' ? (
                    <XCircle className="h-4 w-4" />
                  ) : (
                    <Clock className="h-4 w-4" />
                  )}
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                  <p className="mt-0.5 text-sm text-slate-600">{item.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        {selectedUnits.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">Units you plan to enroll in</h2>
            <p className="mt-1 text-xs text-slate-500">
              Semester {selectedUnits[0].semester} · confirmed by the admissions office
            </p>
            <ul className="mt-4 space-y-2">
              {selectedUnits.map((unit) => (
                <li key={unit.id} className="flex flex-wrap items-baseline gap-2 text-sm">
                  <span className="font-mono text-xs font-semibold text-primary">{unit.code}</span>
                  <span className="text-slate-700">{unit.name}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Applicant</p>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-slate-500">Name</dt>
                <dd className="font-medium text-slate-900">{applicantName}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Email</dt>
                <dd className="break-all font-medium text-slate-900">{application.email}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Phone</dt>
                <dd className="font-medium text-slate-900">{application.phone}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Programme</dt>
                <dd className="font-medium text-slate-900">{application.program?.name ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Application type</dt>
                <dd className="font-medium text-slate-900">
                  {ADMISSION_APPLICANT_TYPE_LABELS[application.applicant_type ?? 'first_time']}
                  {application.applicant_type === 'retake'
                    ? ' — no admission fee'
                    : admissionFee > 0
                      ? ` — ${formatCurrency(admissionFee)} admission fee`
                      : ''}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Intake</dt>
                <dd className="font-medium text-slate-900">
                  {application.intake?.name ?? 'Next available intake'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Submitted</dt>
                <dd className="font-medium text-slate-900">{formatDate(application.created_at)}</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
            <p className="flex items-center gap-2 font-semibold text-slate-900">
              <FileText className="h-4 w-4" />
              Keep this link safe
            </p>
            <p className="mt-2 leading-relaxed">
              This page is your application portal. Bookmark it — you can return to check your status
              or download your letter. The link expires after 14 days; use “Track My Application” to
              get a fresh one.
            </p>
            <Link href="/track" className="mt-3 inline-block font-semibold text-primary hover:underline">
              Track with application number
            </Link>
          </div>
        </aside>
      </div>
    </section>
  );
}
