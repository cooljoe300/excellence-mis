'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Eye, Loader2, Trash2 } from 'lucide-react';
import {
  ADMISSION_APPLICANT_TYPE_LABELS,
  ADMISSION_PAYMENT_LABELS,
  ADMISSION_RETAKE_REVIEW_LABELS,
  ADMISSION_STATUS_LABELS,
  isRetakeAwaitingReview,
  resolveRetakeReviewStatus,
  type AdmissionApplication,
} from '@/lib/admissions-constants';
import { deleteAdmissionApplication } from '@/app/actions/admissions';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { WhatsAppChatButton } from '@/components/ui/whatsapp-chat-button';
import { formatCurrency, formatDate, cn } from '@/lib/utils';

const statusOptions: { value: string; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'retake_review', label: 'Retake review' },
  { value: 'payment_pending', label: 'Payment pending' },
  { value: 'paid', label: 'Paid' },
  { value: 'admitted', label: 'Admitted (waiting)' },
  { value: 'deferred', label: 'Deferred' },
  { value: 'rejected', label: 'Rejected' },
];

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
  unpaid: 'bg-slate-100 text-slate-600',
  pending: 'bg-amber-50 text-amber-700',
  paid: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-red-50 text-red-700',
};

export function AdminAdmissionsTable({
  applications,
}: {
  applications: AdmissionApplication[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [pendingDelete, setPendingDelete] = useState<AdmissionApplication | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);

  const activeApplications = useMemo(
    () => applications.filter((application) => !deletedIds.includes(application.id)),
    [applications, deletedIds]
  );

  async function handleDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setActionError(null);

    try {
      const result = await deleteAdmissionApplication(pendingDelete.id);
      if ('error' in result && result.error) {
        setActionError(result.error);
        setDeleting(false);
        return;
      }

      setDeletedIds((current) => [...current, pendingDelete.id]);
      setPendingDelete(null);
      setDeleting(false);
      router.refresh();
    } catch {
      setActionError('The application could not be deleted. Please try again.');
      setDeleting(false);
    }
  }

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: activeApplications.length, retake_review: 0 };
    activeApplications.forEach((application) => {
      map[application.status] = (map[application.status] ?? 0) + 1;
      if (isRetakeAwaitingReview(application)) map.retake_review += 1;
    });
    return map;
  }, [activeApplications]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return activeApplications.filter((application) => {
      const matchesStatus =
        status === 'all'
          ? true
          : status === 'retake_review'
            ? isRetakeAwaitingReview(application)
            : application.status === status;
      const name = `${application.first_name} ${application.last_name ?? ''}`.toLowerCase();
      const matchesQuery =
        !term ||
        name.includes(term) ||
        application.application_number.toLowerCase().includes(term) ||
        application.email.toLowerCase().includes(term) ||
        application.phone.includes(term) ||
        (application.program?.name ?? '').toLowerCase().includes(term);
      return matchesStatus && matchesQuery;
    });
  }, [activeApplications, query, status]);

  return (
    <div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, number, email or phone"
            className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            aria-label="Search applications"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {statusOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setStatus(option.value)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                status === option.value
                  ? 'bg-primary text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              )}
            >
              {option.label}
              {counts[option.value] ? ` (${counts[option.value]})` : ''}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {actionError}
        </div>
      )}

      <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Application</th>
              <th className="px-4 py-3 font-semibold">Applicant</th>
              <th className="px-4 py-3 font-semibold">Programme</th>
              <th className="px-4 py-3 font-semibold">Fee</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((application) => (
              <tr key={application.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3">
                  <p className="font-mono text-xs font-semibold text-slate-900">
                    {application.application_number}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">{formatDate(application.created_at)}</p>
                </td>
                <td className="px-4 py-3">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                    {application.first_name} {application.last_name}
                    <span
                      className={cn(
                        'inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold',
                        application.applicant_type === 'retake'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-slate-100 text-slate-600'
                      )}
                    >
                      {ADMISSION_APPLICANT_TYPE_LABELS[application.applicant_type ?? 'first_time']}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">{application.email}</p>
                  <p className="text-xs text-slate-500">{application.phone}</p>
                </td>
                <td className="px-4 py-3">
                  <p className="text-slate-800">{application.program?.name ?? '—'}</p>
                  <p className="text-xs text-slate-500">
                    {application.intake?.name ?? 'No intake'}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {Number(application.admission_fee) > 0 ? (
                    <>
                      <p className="font-medium text-slate-900">
                        {formatCurrency(application.admission_fee)}
                      </p>
                      <span
                        className={cn(
                          'mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold',
                          paymentBadge[application.payment_status] ?? paymentBadge.unpaid
                        )}
                      >
                        {ADMISSION_PAYMENT_LABELS[application.payment_status]}
                      </span>
                    </>
                  ) : (
                    <>
                      <p className="font-medium text-slate-900">
                        {application.applicant_type === 'retake' ? 'None' : 'Free'}
                      </p>
                      <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        No admission fee
                      </span>
                    </>
                  )}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={cn(
                      'inline-block rounded-full px-2.5 py-1 text-xs font-semibold',
                      statusBadge[application.status] ?? statusBadge.withdrawn
                    )}
                  >
                    {application.status === 'admitted'
                      ? 'Admitted — waiting for fees'
                      : ADMISSION_STATUS_LABELS[application.status]}
                  </span>
                  {application.applicant_type === 'retake' && (
                    <p className="mt-1">
                      <span
                        className={cn(
                          'inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold',
                          resolveRetakeReviewStatus(application) === 'declined'
                            ? 'bg-red-50 text-red-700'
                            : resolveRetakeReviewStatus(application) === 'approved'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-800'
                        )}
                      >
                        Retake: {ADMISSION_RETAKE_REVIEW_LABELS[resolveRetakeReviewStatus(application)]}
                      </span>
                    </p>
                  )}
                  {application.admission_number && (
                    <p className="mt-1 font-mono text-[11px] text-slate-500">
                      {application.admission_number}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex flex-wrap items-center justify-end gap-2">
                    <WhatsAppChatButton
                      phone={application.phone}
                      name={`${application.first_name} ${application.last_name ?? ''}`}
                    />
                    <Link
                      href={`/dashboard/admissions/${application.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Review
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setActionError(null);
                        setPendingDelete(application);
                      }}
                      aria-label={`Delete application ${application.application_number}`}
                      title="Delete application"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={deleting}
                    >
                      {deleting && pendingDelete?.id === application.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {filtered.length === 0 && (
          <div className="p-10 text-center text-sm text-slate-500">
            No applications match the current filters.
          </div>
        )}
      </div>

      <p className="mt-3 text-xs text-slate-500">
        Showing {filtered.length} of {activeApplications.length} applications.
      </p>

      <ConfirmDialog
        open={pendingDelete !== null}
        onClose={() => {
          if (!deleting) setPendingDelete(null);
        }}
        onConfirm={handleDelete}
        title="Delete application?"
        description={
          pendingDelete
            ? `Application ${pendingDelete.application_number} for ${pendingDelete.first_name} ${
                pendingDelete.last_name ?? ''
              } will be permanently deleted. Payment attempts recorded against it are also removed. Any student record already created from this application is kept in the Student Register.`
            : ''
        }
        confirmLabel="Delete application"
        loading={deleting}
      />
    </div>
  );
}
