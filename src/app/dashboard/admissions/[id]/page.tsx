import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, ExternalLink, FileText } from 'lucide-react';
import { AdmissionReviewPanel } from '@/components/admissions/admission-review-panel';
import { DeleteAdmissionButton } from '@/components/admissions/delete-admission-button';
import { PaymentActions } from '@/components/admissions/payment-actions';
import { WhatsAppChatButton } from '@/components/ui/whatsapp-chat-button';
import { getAdmissionDetails } from '@/app/actions/admissions';
import { getCurrentUserRole } from '@/lib/auth';
import {
  ADMISSION_APPLICANT_TYPE_LABELS,
  ADMISSION_PAYMENT_LABELS,
  ADMISSION_RETAKE_REVIEW_LABELS,
  ADMISSION_STATUS_LABELS,
  resolveRetakeReviewStatus,
} from '@/lib/admissions';
import { formatCurrency, formatDate, formatDateTime, cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const statusBadge: Record<string, string> = {
  submitted: 'bg-blue-50 text-blue-700',
  payment_pending: 'bg-amber-50 text-amber-700',
  paid: 'bg-emerald-50 text-emerald-700',
  admitted: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-red-50 text-red-700',
  deferred: 'bg-amber-100 text-amber-800',
  withdrawn: 'bg-slate-100 text-slate-600',
};

const paymentBadge: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-700',
  completed: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-red-50 text-red-700',
  cancelled: 'bg-slate-100 text-slate-600',
};

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-1 text-sm text-slate-900">{value || '—'}</dd>
    </div>
  );
}

function formatFileSize(bytes: number | null | undefined) {
  if (!bytes || bytes <= 0) return null;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const retakeReviewBadge: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-800',
  approved: 'bg-emerald-50 text-emerald-700',
  declined: 'bg-red-50 text-red-700',
  not_required: 'bg-slate-100 text-slate-600',
};

export default async function AdmissionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin' && role !== 'staff') {
    redirect('/dashboard');
  }

  const { id } = await params;
  const { application, payments, resultSlipUrl, error } = await getAdmissionDetails(id);

  if (!application) notFound();

  const applicantName = [application.first_name, application.last_name].filter(Boolean).join(' ');
  const selectedUnits = application.selected_units ?? [];
  const isRetake = application.applicant_type === 'retake';
  const retakeReviewStatus = resolveRetakeReviewStatus(application);
  const slipSize = formatFileSize(application.retake_result_slip_size);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/dashboard/admissions"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to admissions
        </Link>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>
      )}

      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">{applicantName}</h1>
            <span
              className={cn(
                'rounded-full px-3 py-1 text-xs font-semibold',
                statusBadge[application.status] ?? statusBadge.withdrawn
              )}
            >
              {ADMISSION_STATUS_LABELS[application.status]}
            </span>
          </div>
          <p className="mt-1 font-mono text-sm text-slate-600">{application.application_number}</p>
          <p className="mt-1 text-sm text-slate-500">
            {ADMISSION_APPLICANT_TYPE_LABELS[application.applicant_type ?? 'first_time']} applicant ·{' '}
            {Number(application.admission_fee) > 0 ? (
              <>
                {formatCurrency(application.admission_fee)} admission fee · Payment:{' '}
                {ADMISSION_PAYMENT_LABELS[application.payment_status]}
                {application.paid_at ? ` on ${formatDate(application.paid_at)}` : ''}
              </>
            ) : application.applicant_type === 'retake' ? (
              'No admission fee charged for retakes'
            ) : (
              'No admission fee recorded for this application'
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <WhatsAppChatButton phone={application.phone} name={applicantName} />
          {application.student_id && (
            <Link
              href={`/dashboard/admission-letter/${application.student_id}`}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              <FileText className="h-4 w-4" />
              Open admission letter
            </Link>
          )}
          {application.student_id && (
            <Link
              href={`/dashboard/students?search=${encodeURIComponent(application.email)}`}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-4 w-4" />
              Student record
            </Link>
          )}
          <DeleteAdmissionButton
            applicationId={application.id}
            applicationNumber={application.application_number}
            applicantName={applicantName}
          />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
        <div className="space-y-6">
          {isRetake && (
            <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Retake result slip verification</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    The applicant uploaded this result slip as proof of a prior attempt. Verify it
                    before approving the retake.
                  </p>
                </div>
                <span
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-semibold',
                    retakeReviewBadge[retakeReviewStatus] ?? retakeReviewBadge.pending
                  )}
                >
                  {ADMISSION_RETAKE_REVIEW_LABELS[retakeReviewStatus]}
                </span>
              </div>

              {application.retake_result_slip_path ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {application.retake_result_slip_name || 'Result slip'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {[
                        application.retake_result_slip_type || null,
                        slipSize,
                        `Uploaded ${formatDateTime(application.created_at)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {resultSlipUrl ? (
                    <a
                      href={resultSlipUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
                    >
                      <ExternalLink className="h-4 w-4" />
                      View result slip
                    </a>
                  ) : (
                    <span className="text-xs font-medium text-amber-800">
                      Preview link unavailable — check migration 083 / storage bucket.
                    </span>
                  )}
                </div>
              ) : (
                <p className="mt-4 rounded-lg border border-amber-200 bg-white p-4 text-sm text-amber-900">
                  No result slip is attached to this application. Approve is disabled; decline it so
                  the applicant can reapply with the required slip.
                </p>
              )}

              {application.retake_reviewed_at && (
                <p className="mt-3 text-xs text-slate-500">
                  Reviewed {formatDateTime(application.retake_reviewed_at)}
                  {application.admin_notes ? ` · Note: ${application.admin_notes}` : ''}
                </p>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Result slip links are private, expire after 15 minutes and are only generated for
                signed-in staff.
              </p>
            </section>
          )}

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">Applicant details</h2>
            <dl className="mt-4 grid gap-5 sm:grid-cols-2">
              <DetailRow label="Email" value={application.email} />
              <DetailRow label="Phone" value={application.phone} />
              <DetailRow label="Gender" value={application.gender} />
              <DetailRow
                label="Date of birth"
                value={application.date_of_birth ? formatDate(application.date_of_birth) : null}
              />
              <DetailRow label="Nationality" value={application.nationality} />
              <DetailRow label="National ID / Passport" value={application.id_number} />
              <DetailRow label="County" value={application.county} />
              <DetailRow label="Town / City" value={application.town} />
              <DetailRow label="Address" value={application.address} />
              <DetailRow label="Submitted" value={formatDate(application.created_at)} />
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">Programme &amp; academic background</h2>
            <dl className="mt-4 grid gap-5 sm:grid-cols-2">
              <DetailRow label="Programme" value={application.program?.name} />
              <DetailRow label="Programme code" value={application.program?.code} />
              <DetailRow label="Intake" value={application.intake?.name ?? 'Next available intake'} />
              <DetailRow label="Study mode" value={application.study_mode} />
              <DetailRow label="Education level" value={application.education_level} />
              <DetailRow label="Institution" value={application.education_institution} />
              <DetailRow label="Year completed" value={application.education_year} />
              <DetailRow label="Grade / class" value={application.education_grade} />
              <div className="sm:col-span-2">
                <DetailRow label="Personal statement" value={application.personal_statement} />
              </div>
            </dl>

            <div className="mt-5 border-t border-slate-100 pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                Units the applicant wishes to enroll in
              </p>
              {selectedUnits.length > 0 ? (
                <ul className="mt-2 space-y-2">
                  {selectedUnits.map((unit) => (
                    <li key={unit.id} className="flex flex-wrap items-baseline gap-2 text-sm">
                      <span className="font-mono text-xs font-semibold text-primary">{unit.code}</span>
                      <span className="text-slate-700">{unit.name}</span>
                      <span className="text-xs text-slate-400">Semester {unit.semester}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-slate-500">
                  No units selected. Confirm the unit list with the applicant.
                </p>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">Payment attempts</h2>
            {payments.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No payment attempts yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="py-2 pr-4 font-semibold">Date</th>
                      <th className="py-2 pr-4 font-semibold">Method</th>
                      <th className="py-2 pr-4 font-semibold">Amount</th>
                      <th className="py-2 pr-4 font-semibold">Reference</th>
                      <th className="py-2 pr-4 font-semibold">Status</th>
                      <th className="py-2 font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((payment) => (
                      <tr key={payment.id}>
                        <td className="py-3 pr-4 text-slate-600">
                          {formatDateTime(payment.created_at)}
                        </td>
                        <td className="py-3 pr-4 uppercase text-slate-600">{payment.method}</td>
                        <td className="py-3 pr-4 font-medium text-slate-900">
                          {formatCurrency(payment.amount)}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-mono text-xs text-slate-700">
                            {payment.mpesa_receipt_number || payment.claimed_reference || '—'}
                          </p>
                          <p className="text-xs text-slate-500">{payment.phone_number}</p>
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                              paymentBadge[payment.status] ?? paymentBadge.cancelled
                            )}
                          >
                            {payment.status}
                          </span>
                          {payment.result_desc && (
                            <p className="mt-1 max-w-[180px] text-[11px] text-slate-500">
                              {payment.result_desc}
                            </p>
                          )}
                        </td>
                        <td className="py-3">
                          {payment.status === 'pending' ? (
                            <PaymentActions
                              applicationId={application.id}
                              paymentId={payment.id}
                              reference={payment.claimed_reference}
                            />
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-4 text-xs text-slate-500">
              Manual payment codes are matched automatically against fetched Co-op Bank
              transactions; matching codes are approved and the admission letter issued. You can
              still verify a code and approve or reject it manually.
            </p>
          </section>
        </div>

        <aside className="space-y-4">
          <AdmissionReviewPanel application={application} />

          {application.student_id && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">
              <p className="font-semibold">Student record created</p>
              <p className="mt-1">
                Admission number: <span className="font-mono font-bold">{application.admission_number}</span>
              </p>
              {application.letter_issued_at && (
                <p className="mt-1 text-emerald-800">
                  Letter issued {formatDate(application.letter_issued_at)}
                </p>
              )}
              <p className="mt-2 text-emerald-800">
                Provisional student — activated and added to the Student List automatically as
                soon as any payment is recorded toward the billed unit invoice.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
