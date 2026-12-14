'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fetchAndAutoApproveCoopPayments } from '@/app/actions/coop-payments';
import type { CoopReconcileResult } from '@/lib/coop-reconciliation';

/**
 * Fetches recent Co-op Bank account transactions and auto-approves matching
 * pending payments. Runs once automatically when the approval queue is opened
 * with pending items, and can be re-run with the button.
 */
export function CoopSyncButton({
  configured,
  autoRun = false,
  label = 'Fetch & approve payments',
  compact = false,
}: {
  configured: boolean;
  autoRun?: boolean;
  label?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CoopReconcileResult | null>(null);
  const startedRef = useRef(false);

  const run = useCallback(async () => {
    if (!configured || busy) return;
    setBusy(true);
    try {
      const response = await fetchAndAutoApproveCoopPayments();
      setResult(response);
      if (response.feeApproved > 0 || response.admissionApproved > 0) {
        router.refresh();
      }
    } catch (error) {
      setResult({
        error: error instanceof Error ? error.message : 'Could not fetch payments.',
        transactionsFetched: 0,
        creditTransactions: 0,
        feeApproved: 0,
        admissionApproved: 0,
        approvals: [],
        warnings: [],
        fetchedAt: new Date().toISOString(),
        message: 'Could not fetch payments from Co-op Bank.',
      });
    } finally {
      setBusy(false);
    }
  }, [busy, configured, router]);

  useEffect(() => {
    if (!autoRun) {
      startedRef.current = false;
      return;
    }
    if (!configured || startedRef.current) return;
    startedRef.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, configured]);

  if (!configured) {
    return compact ? null : (
      <p className="text-xs text-amber-700">
        Co-op Bank payment fetching is not configured on the server.
      </p>
    );
  }

  const approvedCount = result
    ? result.feeApproved + result.admissionApproved
    : 0;
  const feedback = result
    ? result.error
      ? result.error
      : result.message
    : null;

  return (
    <div className={compact ? 'flex flex-col items-end gap-1' : 'flex flex-col gap-1'}>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => void run()}
        disabled={busy}
        className="whitespace-nowrap"
      >
        {busy ? (
          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
        ) : approvedCount > 0 ? (
          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
        ) : (
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
        )}
        {busy ? 'Fetching payments…' : label}
      </Button>
      {feedback && (
        <p
          className={`max-w-xs text-[11px] leading-snug ${
            result?.error
              ? 'text-red-600'
              : approvedCount > 0
                ? 'text-emerald-700'
                : 'text-slate-500'
          }`}
        >
          {feedback}
        </p>
      )}
    </div>
  );
}
