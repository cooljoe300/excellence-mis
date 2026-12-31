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
} from '@/app/actions/student-retake';
import { CheckCircle2, Repeat } from 'lucide-react';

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
  feePerUnit,
  termName,
  termMissing,
}: {
  eligibleUnits: RetakeUnitOption[];
  currentRetakes: CurrentRetakeUnit[];
  feePerUnit: number;
  termName: string | null;
  termMissing?: boolean;
}) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    units: { code: string; name: string; fee: number }[];
    feePerUnit: number;
    newUnitsFee: number;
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

    setLoading(true);
    setError(null);
    setResult(null);

    const response = await registerRetakeUnits(selectedIds);

    if ('error' in response && response.error) {
      setError(response.error);
      setLoading(false);
      return;
    }

    const newUnitsFee = 'newUnitsFee' in response ? response.newUnitsFee ?? 0 : 0;

    if (newUnitsFee > 0) {
      router.push('/student/fees?from=enrollment');
      router.refresh();
      return;
    }

    setResult({
      units: 'units' in response ? response.units ?? [] : [],
      feePerUnit: 'feePerUnit' in response ? response.feePerUnit ?? feePerUnit : feePerUnit,
      newUnitsFee,
    });
    setLoading(false);
    setSelectedIds([]);
    router.refresh();
  }

  if (result) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6">
          <div className="flex items-center gap-2 text-emerald-800">
            <CheckCircle2 className="h-5 w-5" />
            <p className="font-semibold">Retake units registered</p>
          </div>
          <p className="mt-2 text-sm text-emerald-700">
            Your retake registration for {termName ?? 'this term'} has been saved.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Retake summary</CardTitle>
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
              <span>Total</span>
              <span className="text-blue-700">{formatCurrency(result.newUnitsFee)}</span>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={() => router.push('/student/retake')}>
            Register another retake
          </Button>
          <Button variant="secondary" onClick={() => router.push('/student')}>
            Back to portal
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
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
                per unit.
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
                <span>Retake total</span>
                <span className="text-blue-700">{formatCurrency(totalAmount)}</span>
              </div>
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
          {loading ? 'Registering...' : 'Register retakes'}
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
