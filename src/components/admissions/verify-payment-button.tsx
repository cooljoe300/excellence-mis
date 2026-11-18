'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, ShieldCheck } from 'lucide-react';
import { verifyAdmissionPayment } from '@/app/actions/admissions';

export function VerifyPaymentButton({
  applicationId,
  paymentId,
}: {
  applicationId: string;
  paymentId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleVerify() {
    if (
      !window.confirm(
        'Confirm that you have checked this payment against the M-Pesa statement. Verifying marks the application as paid and issues the admission letter.'
      )
    ) {
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await verifyAdmissionPayment(applicationId, paymentId);
      if ('error' in result && result.error) {
        setError(result.error);
      } else {
        router.refresh();
      }
    } catch {
      setError('Verification failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleVerify}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
        Verify payment
      </button>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
