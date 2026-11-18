'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, ThumbsDown, ThumbsUp, Clock } from 'lucide-react';
import { reviewAdmissionApplication } from '@/app/actions/admissions';
import type { AdmissionApplication } from '@/lib/admissions-constants';

export function AdmissionReviewPanel({ application }: { application: AdmissionApplication }) {
  const router = useRouter();
  const [notes, setNotes] = useState(application.admin_notes ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const paid = application.payment_status === 'paid';
  const admitted = application.status === 'admitted';
  const closed = application.status === 'rejected' || application.status === 'withdrawn';

  async function run(action: 'approve' | 'reject' | 'defer' | 'regenerate_letter') {
    if (action === 'reject' && !notes.trim()) {
      setError('Add a note explaining the decision before rejecting an application.');
      return;
    }
    setBusy(action);
    setError(null);
    setMessage(null);

    try {
      const result = await reviewAdmissionApplication(application.id, action, notes);
      if ('error' in result && result.error) {
        setError(result.error);
      } else {
        setMessage(
          action === 'approve'
            ? 'Application approved and admission letter issued.'
            : action === 'reject'
              ? 'Application rejected.'
              : action === 'defer'
                ? 'Application deferred.'
                : 'Admission letter regenerated.'
        );
        router.refresh();
      }
    } catch {
      setError('The action could not be completed. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold text-slate-900">Review</h2>
      <p className="mt-1 text-sm text-slate-600">
        Verify payment first, then approve to issue the admission letter.
      </p>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {message && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {message}
        </div>
      )}

      <div className="mt-4 space-y-1.5">
        <label htmlFor="review-notes" className="block text-sm font-medium text-slate-700">
          Internal notes
        </label>
        <textarea
          id="review-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={4}
          className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          placeholder="Decision notes, missing documents, follow-up actions…"
        />
        <p className="text-xs text-slate-500">
          Notes are visible to the applicant when an application is rejected or deferred.
        </p>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => run('approve')}
          disabled={busy !== null || !paid || admitted}
          title={!paid ? 'Verify the admission fee first' : undefined}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === 'approve' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ThumbsUp className="h-4 w-4" />}
          Approve &amp; issue letter
        </button>

        <button
          type="button"
          onClick={() => run('defer')}
          disabled={busy !== null || closed || admitted}
          className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === 'defer' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />}
          Defer
        </button>

        <button
          type="button"
          onClick={() => run('reject')}
          disabled={busy !== null || closed || admitted}
          className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === 'reject' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ThumbsDown className="h-4 w-4" />}
          Reject
        </button>

        <button
          type="button"
          onClick={() => run('regenerate_letter')}
          disabled={busy !== null || !application.student_id}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === 'regenerate_letter' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Regenerate letter
        </button>
      </div>
    </div>
  );
}
