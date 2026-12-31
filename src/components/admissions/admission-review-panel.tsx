'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, ThumbsDown, ThumbsUp, Clock } from 'lucide-react';
import { reviewAdmissionApplication } from '@/app/actions/admissions';
import {
  ADMISSION_FEE,
  resolveRetakeReviewStatus,
  type AdmissionApplication,
} from '@/lib/admissions-constants';

export function AdmissionReviewPanel({ application }: { application: AdmissionApplication }) {
  const router = useRouter();
  const [notes, setNotes] = useState(application.admin_notes ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const admitted = application.status === 'admitted';
  const closed = application.status === 'rejected' || application.status === 'withdrawn';
  const isRetake = application.applicant_type === 'retake';
  const retakeReviewStatus = resolveRetakeReviewStatus(application);
  const retakeDeclined = isRetake && retakeReviewStatus === 'declined';
  const retakeMissingSlip = isRetake && !application.retake_result_slip_path;
  const admissionFee = Number(application.admission_fee ?? ADMISSION_FEE);
  const firstTimeUnpaid = !isRetake && admissionFee > 0 && application.payment_status !== 'paid';

  async function run(action: 'approve' | 'reject' | 'defer' | 'regenerate_letter') {
    if (action === 'reject' && !notes.trim()) {
      setError(
        isRetake
          ? 'Add a reason explaining why the retake application is being declined.'
          : 'Add a note explaining the decision before rejecting an application.'
      );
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
            ? isRetake
              ? 'Retake approved — result slip verified, admission letter issued and retake units billed.'
              : 'Application approved and admission letter issued.'
            : action === 'reject'
              ? isRetake
                ? 'Retake application declined. The applicant will see your reason on their status page.'
                : 'Application rejected.'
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
        {isRetake
          ? 'Verify the uploaded result slip, then approve to admit the applicant and bill the configured retake fee, or decline with a reason.'
          : 'First-time applicants are admitted automatically once the admission fee payment is confirmed. Approve once payment is verified to issue the letter, or defer/reject with a note. Legacy applications with no fee recorded can be approved directly.'}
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
          {isRetake ? 'Decision notes / decline reason' : 'Internal notes'}
        </label>
        <textarea
          id="review-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={4}
          className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          placeholder={
            isRetake
              ? 'Verified result slip against student records… or reason for declining the retake'
              : 'Decision notes, missing documents, follow-up actions…'
          }
        />
        <p className="text-xs text-slate-500">
          Notes are visible to the applicant when an application is rejected or deferred.
        </p>
      </div>

      {isRetake && retakeMissingSlip && !admitted && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          No result slip is attached to this retake application. It cannot be approved; decline it
          so the applicant can reapply with the slip.
        </div>
      )}

      {firstTimeUnpaid && !admitted && !closed && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          The admission fee of KES {admissionFee.toLocaleString('en-KE')} has not been confirmed yet.
          The admission letter is issued automatically once the payment is verified, so approval is
          locked until then.
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => run('approve')}
          disabled={
            busy !== null ||
            admitted ||
            firstTimeUnpaid ||
            (isRetake && (retakeDeclined || retakeMissingSlip || closed))
          }
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === 'approve' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ThumbsUp className="h-4 w-4" />}
          {isRetake ? 'Approve retake & admit' : 'Approve & issue letter'}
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
          {isRetake ? 'Decline retake' : 'Reject'}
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
