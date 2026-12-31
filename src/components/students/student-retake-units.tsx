'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import {
  registerRetakeUnits,
  type CurrentRetakeUnit,
  type RetakeUnitOption,
  type StudentRetakeRequest,
} from '@/app/actions/student-retake';
import { CheckCircle2, Clock, FileText, Repeat } from 'lucide-react';

function formatLastAttempt(unit: RetakeUnitOption): string {
  if (unit.source === 'approved_application') {
    return 'From your approved retake application';
  }
  if (unit.source === 'programme') {
    return 'Programme unit available under your approved retake application';
  }
  const term = unit.lastTermName ? ` in ${unit.lastTermName}` : '';
  const status =
    unit.lastStatus === 'completed'
      ? 'Completed'
      : unit.lastStatus === 'active'
        ? 'Active'
        : 'Pending';
  return `Previous attempt${term} · ${status}`;
}

function formatLastResult(unit: RetakeUnitOption): string {
  if (unit.source === 'approved_application' || unit.source === 'programme') {
    return 'Approved for retake';
  }
  const parts: string[] = [];
  if (unit.lastGrade) parts.push(`Grade ${unit.lastGrade}`);
  if (unit.lastScore !== null) parts.push(`${unit.lastScore}%`);
  return parts.length > 0 ? parts.join(' · ') : 'No grade recorded';
}

export function StudentRetakeUnits({
  eligibleUnits,
  currentRetakes,
  requests,
  feePerUnit,
  termName,
  termMissing,
}: {
  eligibleUnits: RetakeUnitOption[];
  currentRetakes: CurrentRetakeUnit[];
  requests: StudentRetakeRequest[];
  feePerUnit: number;
  termName: string | null;
  termMissing?: boolean;
}) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [resultSlip, setResultSlip] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    units: { code: string; name: string; fee: number }[];
    feePerUnit: number;
    newUnitsFee: number;
    pendingReview?: boolean;
  } | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const totalAmount = useMemo(
    () => Math.round(selectedIds.length * feePerUnit * 100) / 100,
    [selectedIds.length, feePerUnit]
  );

  function toggleUnit(id: string, checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return Array.from(next);
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedIds.length === 0) {
      setError('Select at least one unit to retake.');
      return;
    }
    if (!resultSlip) {
      setError(
        'Upload a result slip for the unit(s) you are adding as a retake before submitting.'
      );
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    const response = await registerRetakeUnits(selectedIds, resultSlip);

    if ('error' in response && response.error) {
      setError(response.error);
      setLoading(false);
      return;
    }

    const pendingReview = 'pendingReview' in response ? Boolean(response.pendingReview) : false;
    const newUnitsFee = 'newUnitsFee' in response ? response.newUnitsFee ?? 0 : 0;

    if (newUnitsFee > 0 && !pendingReview) {
      router.push('/student/fees?from=enrollment');
      router.refresh();
      return;
    }

    setResult({
      units: 'units' in response ? response.units ?? [] : [],
      feePerUnit: 'feePerUnit' in response ? response.feePerUnit ?? feePerUnit : feePerUnit,
      newUnitsFee,
      pendingReview,
    });
    setLoading(false);
    setSelectedIds([]);
    setResultSlip(null);
    setFileInputKey((key) => key + 1);
    router.refresh();
  }

  if (result) {
    const awaitingReview = Boolean(result.pendingReview);
    return (
      <div className="space-y-6">
        <div
          className={`rounded-xl border p-6 ${
            awaitingReview
              ? 'border-blue-200 bg-blue-50'
              : 'border-emerald-200 bg-emerald-50'
          }`}
        >
          <div
            className={`flex items-center gap-2 ${
              awaitingReview ? 'text-blue-800' : 'text-emerald-800'
            }`}
          >
            {awaitingReview ? (
              <Clock className="h-5 w-5" />
            ) : (
              <CheckCircle2 className="h-5 w-5" />
            )}
            <p className="font-semibold">
              {awaitingReview ? 'Result slip submitted for review' : 'Retake units registered'}
            </p>
          </div>
          <p
            className={`mt-2 text-sm ${
              awaitingReview ? 'text-blue-700' : 'text-emerald-700'
            }`}
          >
            {awaitingReview
              ? `Your request to add retake unit(s) for ${termName ?? 'this term'} is awaiting staff verification of your result slip. The unit(s) will be registered and billed at ${formatCurrency(result.feePerUnit)} per unit once approved.`
              : `Your retake registration for ${termName ?? 'this term'} has been saved.`}
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>
              {awaitingReview ? 'Requested retake units' : 'Retake summary'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {result.units.map((u) => (
              <div key={u.code} className="flex justify-between gap-4">
                <span className="text-slate-700">
                  {u.code} — {u.name}
                </span>
                <span className="font-medium text-slate-900">{formatCurrency(u.fee)}</span>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-t border-slate-200 pt-3 text-base font-bold">
              <span>{awaitingReview ? 'Fee after approval' : 'Total'}</span>
              <span className="text-blue-700">
                {formatCurrency(awaitingReview ? result.units.length * result.feePerUnit : result.newUnitsFee)}
              </span>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={() => router.push('/student/retake')}>
            Submit another retake
          </Button>
          <Button variant="secondary" onClick={() => router.push('/student')}>
            Back to portal
          </Button>
        </div>
      </div>
    );
  }

  const pendingRequests = requests.filter((request) => request.status === 'pending');
  const declinedRequests = requests
    .filter((request) => request.status === 'declined')
    .slice(0, 5);

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
      )}

      {(pendingRequests.length > 0 || declinedRequests.length > 0) && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="h-4 w-4 text-blue-700" />
              Retake requests
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 pt-0">
            {pendingRequests.map((request) => (
              <div
                key={request.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-tight text-slate-900">
                    {request.courseCode}
                    <span className="font-normal text-slate-500"> — {request.courseName}</span>
                  </p>
                  <p className="text-[11px] text-amber-800">
                    Awaiting result slip review by staff
                  </p>
                </div>
                <span className="shrink-0 text-xs font-semibold text-slate-700">
                  {formatCurrency(request.feePerUnit)}
                </span>
              </div>
            ))}
            {declinedRequests.map((request) => (
              <div
                key={request.id}
                className="rounded-lg border border-red-200 bg-red-50/70 px-3 py-2"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium leading-tight text-slate-900">
                    {request.courseCode}
                    <span className="font-normal text-slate-500"> — {request.courseName}</span>
                  </p>
                  <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-700">
                    Declined
                  </span>
                </div>
                {request.reviewNotes && (
                  <p className="mt-1 text-[11px] text-red-700">
                    Reason: {request.reviewNotes}
                  </p>
                )}
                <p className="mt-1 text-[11px] text-slate-600">
                  Upload a valid result slip below to submit this unit again.
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {currentRetakes.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Repeat className="h-4 w-4 text-blue-700" />
              Retakes registered this term
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 pt-0">
            {currentRetakes.map((unit) => (
              <div
                key={unit.enrollmentId}
                className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 leading-tight">
                    {unit.code}
                    <span className="font-normal text-slate-500"> — {unit.name}</span>
                  </p>
                  <p className="text-[11px] capitalize text-emerald-700">{unit.status}</p>
                </div>
                <span className="shrink-0 text-xs font-semibold text-slate-700">
                  {formatCurrency(feePerUnit)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Repeat className="h-4 w-4 text-blue-700" />
            Eligible retake units {termName ? `— ${termName}` : ''}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {termMissing ? (
            <p className="text-sm text-amber-700">No current academic term is configured.</p>
          ) : eligibleUnits.length === 0 ? (
            <p className="text-sm text-slate-600">
              You have no units available to retake. Units appear here when you have a previous
              attempt from an earlier term, or when your retake application has been approved.
            </p>
          ) : (
            <div className="space-y-2">
              <p className="mb-3 text-xs text-slate-600">
                Tick the units you want to retake. Each retake unit is billed at{' '}
                <span className="font-semibold text-slate-800">{formatCurrency(feePerUnit)}</span>{' '}
                per unit once your result slip is approved. A result slip upload is required for
                every retake unit you add.
              </p>
              {eligibleUnits.map((unit) => {
                const checked = selectedSet.has(unit.id);
                return (
                  <label
                    key={unit.id}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 hover:border-blue-200 hover:bg-blue-50/30"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-500"
                        checked={checked}
                        onChange={(e) => toggleUnit(unit.id, e.target.checked)}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium leading-tight text-slate-900">
                          {unit.code}
                          <span className="font-normal text-slate-500"> — {unit.name}</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {unit.credits} credits · {formatLastAttempt(unit)}
                        </p>
                        <p className="text-[11px] text-amber-700">{formatLastResult(unit)}</p>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-slate-900">
                      {formatCurrency(feePerUnit)}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {eligibleUnits.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="h-4 w-4 text-blue-700" />
              Result slip
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 pt-0">
            <p className="text-xs text-slate-600">
              Upload a clear photo or PDF of the result slip for the unit(s) you are adding as a
              retake. A result slip is required every time you add a retake unit, even if you
              already have an approved retake application; staff will verify it before the unit is
              registered and billed.
            </p>
            <input
              key={fileInputKey}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
              onChange={(event) => setResultSlip(event.target.files?.[0] ?? null)}
              className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-blue-700 hover:file:bg-blue-100"
            />
            {resultSlip ? (
              <p className="text-[11px] text-slate-600">
                Selected: <span className="font-medium text-slate-800">{resultSlip.name}</span>
              </p>
            ) : (
              <p className="text-[11px] text-amber-700">No result slip selected yet.</p>
            )}
            <p className="text-[11px] text-slate-500">JPG, PNG, WebP or PDF · maximum 4 MB.</p>
          </CardContent>
        </Card>
      )}

      {eligibleUnits.length > 0 && (
        <Card className="border-blue-200 bg-blue-50/50">
          <CardContent className="py-3">
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-slate-700">
                <span>
                  {selectedIds.length} unit{selectedIds.length === 1 ? '' : 's'} ×{' '}
                  {formatCurrency(feePerUnit)}
                </span>
                <span>{formatCurrency(totalAmount)}</span>
              </div>
              <div className="flex justify-between border-t border-blue-200 pt-2 text-sm font-bold text-slate-900">
                <span>Retake total after approval</span>
                <span className="text-blue-700">{formatCurrency(totalAmount)}</span>
              </div>
              <p className="text-[11px] text-slate-500">
                Fee is added to your invoice only after staff approve your result slip.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={loading || eligibleUnits.length === 0 || termMissing || selectedIds.length === 0}
        >
          {loading ? 'Uploading...' : 'Upload slip & submit for review'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => router.push('/student')}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
