'use client';

import Link from 'next/link';
import { CheckCircle2, ExternalLink, ShieldCheck } from 'lucide-react';
import { VerifyPaymentButton } from '@/components/admissions/verify-payment-button';
import type { PendingAdmissionPayment } from '@/lib/admissions-constants';
import { formatCurrency, formatDateTime } from '@/lib/utils';

export function AdmissionPaymentQueue({ payments }: { payments: PendingAdmissionPayment[] }) {
  return (
    <section className="overflow-hidden rounded-xl border border-amber-200 bg-white">
      <div className="flex flex-col gap-2 border-b border-amber-100 bg-amber-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Manual payments to verify</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Transaction codes submitted by applicants. Verify against the M-Pesa statement
              before approving.
            </p>
          </div>
        </div>
        <span className="inline-flex w-fit items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          {payments.length} awaiting verification
        </span>
      </div>

      {payments.length === 0 ? (
        <div className="flex items-center gap-2 px-5 py-6 text-sm text-slate-500">
          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          No manual payments are waiting for verification.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Submitted</th>
                <th className="px-4 py-3 font-semibold">Applicant</th>
                <th className="px-4 py-3 font-semibold">Application</th>
                <th className="px-4 py-3 font-semibold">Transaction code</th>
                <th className="px-4 py-3 font-semibold">Amount</th>
                <th className="px-4 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((payment) => {
                const application = payment.application;
                const applicantName = application
                  ? [application.first_name, application.last_name].filter(Boolean).join(' ')
                  : 'Unknown applicant';

                return (
                  <tr key={payment.id} className="hover:bg-amber-50/40">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                      {formatDateTime(payment.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{applicantName}</p>
                      <p className="text-xs text-slate-500">{application?.email ?? '—'}</p>
                      <p className="text-xs text-slate-500">{payment.phone_number}</p>
                    </td>
                    <td className="px-4 py-3">
                      {application ? (
                        <Link
                          href={`/dashboard/admissions/${application.id}`}
                          className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-primary hover:underline"
                        >
                          {application.application_number}
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                      <p className="mt-1 text-xs text-slate-500">
                        {application?.program?.name ?? '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs font-bold tracking-wide text-slate-900">
                        {payment.claimed_reference ?? '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {formatCurrency(payment.amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {application ? (
                        <VerifyPaymentButton
                          applicationId={application.id}
                          paymentId={payment.id}
                        />
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
