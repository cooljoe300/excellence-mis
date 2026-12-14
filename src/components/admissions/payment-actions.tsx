'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, ShieldCheck, X } from 'lucide-react';
import { rejectAdmissionPayment, verifyAdmissionPayment } from '@/app/actions/admissions';

/**
 * Approve / reject a pending admission payment. Used in the admissions
 * approval queue and on the application detail page.
 */
export function PaymentActions({
  applicationId,
  paymentId,
  reference,
}: {
  applicationId: string;
  paymentId: string;
  reference?: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function approve() {
    const label = reference ? `transaction ${reference}` : 'this payment';
    if (
      !window.confirm(
        `Approve ${label}? Confirm you have checked it against the Co-op Bank transaction feed. ` +
          'Approving marks the application as paid and issues the admission letter.'
      )
    ) {
      return;
    }

    setBusy('approve');
    setError(null);
    try {
      const result = await verifyAdmissionPayment(applicationId, paymentId);
      if ('error' in result && result.error) {
        setError(result.error);
      } else {
        router.refresh();
      }
    } catch {
      setError('Approval failed. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function reject() {
    const reason = window.prompt(
      'Reject this payment? Optionally enter the reason — it is recorded on the payment and shown to admissions staff.',
      'Transaction code not found on the bank statement'
    );
    if (reason === null) return;

    setBusy('reject');
    setError(null);
    try {
      const result = await rejectAdmissionPayment(applicationId, paymentId, reason);
      if ('error' in result && result.error) {
        setError(result.error);
      } else {
        router.refresh();
      }
    } catch {
      setError('Rejection failed. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={approve}
          disabled={busy !== null}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
        >
          {busy === 'approve' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5" />
          )}
          Approve
        </button>
        <button
          type="button"
          onClick={reject}
          disabled={busy !== null}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
        >
          {busy === 'reject' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <X className="h-3.5 w-3.5" />
          )}
          Reject
        </button>
      </div>
      {error && <p className="mt-1 max-w-[220px] text-xs text-red-600">{error}</p>}
    </div>
  );
}
