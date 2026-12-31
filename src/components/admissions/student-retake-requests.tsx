'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { reviewStudentRetakeRequest, type AdminStudentRetakeRequest } from '@/app/actions/student-retake-review';
import { formatCurrency, formatDate } from '@/lib/utils';

export function StudentRetakeRequests({
  requests,
  error,
}: {
  requests: AdminStudentRetakeRequest[];
  error?: string | null;
}) {
  const router = useRouter();
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (error) {
    return (
      <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        {error}
      </div>
    );
  }

  if (requests.length === 0) return null;

  async function run(request: AdminStudentRetakeRequest, action: 'approve' | 'decline') {
    const notes = (notesById[request.id] ?? '').trim();
    if (action === 'decline' && !notes) {
      setErrorMessage('Add a reason explaining why the retake result slip is being declined.');
      return;
    }

    setBusy(`${request.id}:${action}`);
    setErrorMessage(null);
    setMessage(null);

    try {
      const result = await reviewStudentRetakeRequest(request.id, action, notes);
      if ('error' in result && result.error) {
        setErrorMessage(result.error);
      } else {
        setMessage(
          action === 'approve'
            ? `${request.courseCode} approved — unit registered and retake fee billed.`
            : `${request.courseCode} declined. The student will see your reason on their retake page.`
        );
        router.refresh();
      }
    } catch {
      setErrorMessage('The action could not be completed. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <FileText className="h-5 w-5 text-blue-700" />
            Portal retake result slip review
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Logged-in students uploaded these result slips to add retake units. Verify the slip,
            then approve to register and bill the configured retake fee, or decline with a reason.
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
          {requests.length} awaiting review
        </span>
      </div>

      {errorMessage && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {errorMessage}
        </div>
      )}
      {message && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {message}
        </div>
      )}

      <div className="mt-4 space-y-4">
        {requests.map((request) => {
          const approving = busy === `${request.id}:approve`;
          const declining = busy === `${request.id}:decline`;
          return (
            <div
              key={request.id}
              className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {request.studentName}
                    {request.admissionNumber ? (
                      <span className="ml-2 font-normal text-slate-500">
                        {request.admissionNumber}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-sm text-slate-700">
                    {request.courseCode} — {request.courseName}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      Submitted {formatDate(request.createdAt)}
                    </span>
                    <span>{request.termName ?? 'Current term'}</span>
                    <span className="font-semibold text-slate-700">
                      {formatCurrency(request.feePerUnit)}
                    </span>
                  </p>
                </div>
                {request.resultSlipUrl ? (
                  <a
                    href={request.resultSlipUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    View result slip
                  </a>
                ) : (
                  <span className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-500">
                    Result slip unavailable
                  </span>
                )}
              </div>

              <div className="mt-3 space-y-1.5">
                <label
                  htmlFor={`retake-notes-${request.id}`}
                  className="block text-xs font-medium text-slate-600"
                >
                  Review notes / decline reason
                </label>
                <textarea
                  id={`retake-notes-${request.id}`}
                  value={notesById[request.id] ?? ''}
                  onChange={(event) =>
                    setNotesById((prev) => ({ ...prev, [request.id]: event.target.value }))
                  }
                  rows={2}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder="Verified result slip against student records… or reason for declining"
                />
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => run(request, 'approve')}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {approving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ThumbsUp className="h-4 w-4" />
                  )}
                  Approve retake & bill
                </button>
                <button
                  type="button"
                  onClick={() => run(request, 'decline')}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {declining ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ThumbsDown className="h-4 w-4" />
                  )}
                  Decline retake
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
