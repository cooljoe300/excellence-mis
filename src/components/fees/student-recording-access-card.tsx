'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { setStudentRecordingAccess } from '@/app/actions/recording-access';
import type { RecordingAccessOverride, RecordingAccessStatus } from '@/lib/recording-access';
import { formatCurrency } from '@/lib/utils';
import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react';

const REASON_TEXT: Record<RecordingAccessStatus['reason'], string> = {
  disabled: 'The college-wide restriction is turned off.',
  override_allow: 'This student has been manually allowed.',
  override_block: 'This student has been manually blocked.',
  settled: 'Fee balance is cleared.',
  threshold_met: 'The required minimum payment has been reached.',
  balance_outstanding: 'The fee balance is not cleared and the minimum payment has not been reached.',
};

export function StudentRecordingAccessCard({
  studentId,
  override: initialOverride,
  minAmount: initialMinAmount,
  access,
  globalMinAmount,
}: {
  studentId: string;
  override: RecordingAccessOverride;
  minAmount: number | null;
  access: RecordingAccessStatus;
  globalMinAmount: number;
}) {
  const router = useRouter();
  const [override, setOverride] = useState<RecordingAccessOverride>(initialOverride);
  const [minAmount, setMinAmount] = useState(
    initialMinAmount === null ? '' : String(initialMinAmount),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSuccess(null);

    const parsed = minAmount.trim() === '' ? null : Number(minAmount);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
      setError('Enter a valid amount or leave the field blank.');
      setSaving(false);
      return;
    }

    const result = await setStudentRecordingAccess({
      studentId,
      override,
      minAmount: parsed,
    });

    if (result?.error) {
      setError(result.error);
      setSaving(false);
      return;
    }

    setSuccess('Recording access updated.');
    setSaving(false);
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {access.allowed ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          ) : (
            <Lock className="h-5 w-5 text-amber-600" />
          )}
          Recorded Class Access
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div
          className={`rounded-lg border p-4 ${
            access.allowed
              ? 'border-emerald-200 bg-emerald-50/60'
              : 'border-amber-200 bg-amber-50/60'
          }`}
        >
          <p className="font-medium text-slate-900">
            {access.allowed ? 'Recordings allowed' : 'Recordings locked'}
          </p>
          <p className="mt-1 text-slate-600">{REASON_TEXT[access.reason]}</p>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
            <span>Paid: {formatCurrency(access.totalPaid)}</span>
            <span>Billed: {formatCurrency(access.totalBilled)}</span>
            <span>Balance: {formatCurrency(access.balance)}</span>
            <span>
              Threshold: {access.requiredAmount > 0 ? formatCurrency(access.requiredAmount) : 'Full settlement'}
            </span>
          </div>
        </div>

        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">Access override</span>
          <select
            value={override}
            onChange={(e) => setOverride(e.target.value as RecordingAccessOverride)}
            className="h-10 w-full rounded-lg border border-border bg-white px-3 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="inherit">Use college policy</option>
            <option value="allow">Always allow this student</option>
            <option value="block">Always block this student</option>
          </select>
        </label>

        <div>
          <Input
            label="Custom minimum confirmed payments (KES)"
            type="number"
            min={0}
            step="0.01"
            value={minAmount}
            onChange={(e) => setMinAmount(e.target.value)}
            disabled={override !== 'inherit'}
            placeholder={`College default: ${globalMinAmount > 0 ? formatCurrency(globalMinAmount) : 'full settlement'}`}
          />
          <p className="mt-1 text-xs text-slate-500">
            Leave blank to inherit the college amount. Amounts only apply when the
            override is <strong>Use college policy</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <ShieldCheck className="h-4 w-4 shrink-0 text-slate-500" />
          Access is enforced by the server: recording links and passcodes are not sent
          to locked students.
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {success && <p className="text-sm text-emerald-700">{success}</p>}

        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save access'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
