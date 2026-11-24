'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Loader2,
  Smartphone,
  Wallet,
} from 'lucide-react';
import {
  claimManualPayment,
  getAdmissionPaymentStatus,
  startAdmissionPayment,
} from '@/app/actions/admissions';
import { formatCurrency, cn } from '@/lib/utils';

interface PaymentAvailability {
  stkEnabled: boolean;
  stkConfigured: boolean;
  missingConfig: string[];
  paybill: string;
  paybillAccount: string;
  accountLabel: string;
  bankName: string;
  bankAccount: string;
  bankBranch: string;
}

export function PaymentPanel({
  applicationNumber,
  applicantName,
  programmeName,
  fee,
  phone,
  token,
  availability,
}: {
  applicationNumber: string;
  applicantName: string;
  programmeName: string;
  fee: number;
  phone: string;
  token: string;
  availability: PaymentAvailability;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<'stk' | 'manual'>(
    availability.stkEnabled && availability.stkConfigured ? 'stk' : 'manual'
  );
  const [phoneNumber, setPhoneNumber] = useState(phone);
  const [sending, setSending] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [claiming, setClaiming] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const pollCount = useRef(0);

  const statusHref = `/apply/${encodeURIComponent(applicationNumber)}?t=${encodeURIComponent(token)}`;

  useEffect(() => {
    if (!awaiting) return;

    const interval = setInterval(async () => {
      pollCount.current += 1;
      try {
        const result = await getAdmissionPaymentStatus(applicationNumber, token);
        if ('error' in result || !('paymentStatus' in result)) return;

        if (result.paymentStatus === 'paid' || result.status === 'admitted') {
          clearInterval(interval);
          router.push(statusHref);
          router.refresh();
        } else if (result.latestPaymentStatus === 'failed') {
          clearInterval(interval);
          setAwaiting(false);
          setError(
            result.latestPaymentMessage ||
              'The M-Pesa payment did not go through. You can try again.'
          );
        } else if (pollCount.current > 24) {
          clearInterval(interval);
          setAwaiting(false);
          setMessage(
            'Still waiting for M-Pesa. If you completed the payment, check your application status in a few minutes.'
          );
        }
      } catch {
        // Keep polling through transient network errors.
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [awaiting, applicationNumber, token, router, statusHref]);

  async function handleStk() {
    setError(null);
    setMessage(null);
    setSending(true);

    try {
      const result = await startAdmissionPayment(applicationNumber, token, phoneNumber);
      if ('error' in result && result.error) {
        setError(result.error);
      } else if ('alreadyPaid' in result && result.alreadyPaid) {
        router.push(statusHref);
        router.refresh();
      } else {
        setAwaiting(true);
        setMessage(
          'Payment prompt sent. Enter your M-Pesa PIN on your phone to complete the payment. Do not close this page.'
        );
      }
    } catch {
      setError('We could not reach the payment service. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  }

  async function handleClaim() {
    setError(null);
    setMessage(null);
    setClaiming(true);

    try {
      const result = await claimManualPayment(applicationNumber, token, reference);
      if ('error' in result && result.error) {
        setError(result.error);
      } else if ('alreadyPaid' in result && result.alreadyPaid) {
        router.push(statusHref);
        router.refresh();
      } else {
        setClaimed(true);
        setMessage(
          'Transaction code received. The admissions office will verify the payment and issue your admission letter.'
        );
      }
    } catch {
      setError('We could not submit the transaction code. Check your connection and try again.');
    } finally {
      setClaiming(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h2 className="text-xl font-bold text-slate-900">Pay the admission fee</h2>
        <p className="mt-1 text-sm text-slate-600">
          Your place is confirmed automatically after the payment is verified on our servers.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setTab('stk')}
            disabled={!availability.stkEnabled || !availability.stkConfigured}
            className={cn(
              'flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              tab === 'stk' ? 'bg-white text-primary shadow-sm' : 'text-slate-600'
            )}
          >
            <Smartphone className="h-4 w-4" />
            M-Pesa prompt
          </button>
          <button
            type="button"
            onClick={() => setTab('manual')}
            className={cn(
              'flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors',
              tab === 'manual' ? 'bg-white text-primary shadow-sm' : 'text-slate-600'
            )}
          >
            <Wallet className="h-4 w-4" />
            Paybill / manual
          </button>
        </div>

        {error && (
          <div className="mt-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {message && (
          <div className="mt-5 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            {message}
          </div>
        )}

        {tab === 'stk' && (
          <div className="mt-6 space-y-4">
            {!availability.stkEnabled || !availability.stkConfigured ? (
              <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                The M-Pesa prompt is not available right now
                {availability.missingConfig.length > 0
                  ? ` (${availability.missingConfig.join(', ')} missing)`
                  : ''}
                . Use the Paybill option instead.
              </p>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-700">
                    M-Pesa phone number
                  </label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(event) => setPhoneNumber(event.target.value)}
                    placeholder="0712 345 678"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                  <p className="text-xs text-slate-500">
                    Enter the number that will receive the STK prompt.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleStk}
                  disabled={sending || awaiting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-5 py-3 text-sm font-bold text-primary hover:bg-accent-hover disabled:opacity-60"
                >
                  {sending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Sending prompt…
                    </>
                  ) : awaiting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Waiting for M-Pesa…
                    </>
                  ) : (
                    <>
                      <CreditCard className="h-4 w-4" />
                      Pay {formatCurrency(fee)} with M-Pesa
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        )}

        {tab === 'manual' && (
          <div className="mt-6 space-y-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">Pay via M-Pesa Paybill</p>
              <dl className="mt-3 space-y-2">
                <div className="flex justify-between gap-4">
                  <dt>Paybill number</dt>
                  <dd className="font-mono font-bold">{availability.paybill || '—'}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>Account number</dt>
                  <dd className="font-mono font-bold">
                    {availability.paybillAccount || applicationNumber}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>Amount</dt>
                  <dd className="font-bold">{formatCurrency(fee)}</dd>
                </div>
              </dl>
              {availability.bankName && (
                <p className="mt-3 border-t border-slate-200 pt-3 text-xs text-slate-500">
                  Bank: {availability.bankName} · Account {availability.bankAccount} · Branch{' '}
                  {availability.bankBranch}
                </p>
              )}
            </div>

            <p className="text-sm text-slate-600">
              After paying, enter the M-Pesa transaction code below. Staff verify every manual
              payment before admission is confirmed.
            </p>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-slate-700">
                M-Pesa transaction code
              </label>
              <input
                value={reference}
                onChange={(event) => setReference(event.target.value.toUpperCase())}
                placeholder="e.g. TFK4H7G2L9"
                disabled={claimed}
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm uppercase focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-slate-50"
              />
            </div>

            <button
              type="button"
              onClick={handleClaim}
              disabled={claiming || claimed || reference.trim().length < 6}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
            >
              {claiming ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Submitting…
                </>
              ) : claimed ? (
                'Transaction submitted'
              ) : (
                'Submit transaction code'
              )}
            </button>
          </div>
        )}
      </div>

      <aside className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Summary</p>
          <dl className="mt-4 space-y-3 text-sm">
            <div>
              <dt className="text-slate-500">Applicant</dt>
              <dd className="font-medium text-slate-900">{applicantName}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Application number</dt>
              <dd className="font-mono font-semibold text-slate-900">{applicationNumber}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Programme</dt>
              <dd className="font-medium text-slate-900">{programmeName}</dd>
            </div>
            <div className="border-t border-slate-100 pt-3">
              <dt className="text-slate-500">Admission / application fee</dt>
              <dd className="text-2xl font-bold text-slate-900">{formatCurrency(fee)}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            This one-time fee is non-refundable and is separate from tuition. Payment is verified
            server-side — the page cannot confirm the payment by itself.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
          <p className="font-semibold text-slate-900">After payment</p>
          <p className="mt-2 leading-relaxed">
            We generate your admission letter and official admission number automatically. You can
            download the letter from your application status page at any time.
          </p>
        </div>
      </aside>
    </div>
  );
}
