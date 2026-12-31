'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ExternalLink, Search, ShieldAlert } from 'lucide-react';
import { PaymentActions } from '@/components/admissions/payment-actions';
import { CoopSyncButton } from '@/components/payments/coop-sync-button';
import { WhatsAppChatButton } from '@/components/ui/whatsapp-chat-button';
import type { PendingAdmissionPayment } from '@/lib/admissions-constants';
import { formatCurrency, formatDateTime } from '@/lib/utils';

/**
 * Admission payments waiting for staff approval. Applicants who pay through
 * M-Pesa Paybill submit a transaction code here; matching bank feed
 * transactions are approved automatically, with manual approve/reject as a
 * fallback.
 */
export function PendingPaymentsQueue({
  payments,
  coopConfigured = false,
}: {
  payments: PendingAdmissionPayment[];
  coopConfigured?: boolean;
}) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return payments;
    return payments.filter((payment) => {
      const application = payment.application;
      const name = `${application?.first_name ?? ''} ${application?.last_name ?? ''}`.toLowerCase();
      return (
        name.includes(term) ||
        (application?.application_number ?? '').toLowerCase().includes(term) ||
        (application?.email ?? '').toLowerCase().includes(term) ||
        (application?.phone ?? '').includes(term) ||
        (payment.claimed_reference ?? '').toLowerCase().includes(term) ||
        (application?.program?.name ?? '').toLowerCase().includes(term)
      );
    });
  }, [payments, query]);

  return (
    <section className="mb-6 overflow-hidden rounded-xl border border-amber-200 bg-white shadow-sm">
      <div className="border-b border-amber-100 bg-amber-50/60 px-5 py-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                Payment approvals
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                  {payments.length}
                </span>
              </h2>
              <p className="mt-0.5 text-sm text-slate-600">
                M-Pesa transaction codes submitted by applicants are matched automatically against
                fetched Co-op Bank transactions; matching codes are approved and the admission
                letter issued. You can still verify and approve or reject manually.
              </p>
            </div>
          </div>

          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-start lg:max-w-xl">
            <CoopSyncButton
              configured={coopConfigured}
              autoRun={payments.length > 0}
              compact
            />
            {payments.length > 0 && (
              <div className="relative w-full lg:max-w-xs">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search code, name or application"
                  className="w-full rounded-lg border border-amber-200 bg-white py-2 pl-9 pr-3 text-sm focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  aria-label="Search pending payments"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {payments.length === 0 ? (
        <div className="flex items-center gap-3 px-5 py-6 text-sm text-slate-600">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          No M-Pesa transaction codes are waiting for approval. New submissions appear here
          immediately.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Submitted</th>
                <th className="px-4 py-3 font-semibold">Applicant</th>
                <th className="px-4 py-3 font-semibold">Application</th>
                <th className="px-4 py-3 font-semibold">Transaction code</th>
                <th className="px-4 py-3 font-semibold">Amount</th>
                <th className="px-4 py-3 text-right font-semibold">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((payment) => {
                const application = payment.application;
                return (
                  <tr key={payment.id} className="hover:bg-amber-50/40">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                      {formatDateTime(payment.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">
                        {application
                          ? `${application.first_name} ${application.last_name ?? ''}`.trim()
                          : 'Unknown applicant'}
                      </p>
                      <p className="text-xs text-slate-500">{application?.email}</p>
                      <p className="text-xs text-slate-500">{application?.phone}</p>
                    </td>
                    <td className="px-4 py-3">
                      {application ? (
                        <>
                          <Link
                            href={`/dashboard/admissions/${application.id}`}
                            className="font-mono text-xs font-semibold text-primary hover:underline"
                          >
                            {application.application_number}
                          </Link>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {application.program?.name ?? '—'}
                          </p>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-block rounded-md bg-slate-100 px-2 py-1 font-mono text-sm font-bold tracking-wide text-slate-900">
                        {payment.claimed_reference ?? '—'}
                      </span>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Applicant phone: {payment.phone_number}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                      {formatCurrency(payment.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-end gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <WhatsAppChatButton
                            phone={application?.phone ?? payment.phone_number}
                            name={
                              application
                                ? `${application.first_name} ${application.last_name ?? ''}`
                                : null
                            }
                            variant="icon"
                          />
                          <PaymentActions
                            applicationId={payment.application_id}
                            paymentId={payment.id}
                            reference={payment.claimed_reference}
                          />
                        </div>
                        {application && (
                          <Link
                            href={`/dashboard/admissions/${application.id}`}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open application
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="p-8 text-center text-sm text-slate-500">
              No pending payments match “{query}”.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
