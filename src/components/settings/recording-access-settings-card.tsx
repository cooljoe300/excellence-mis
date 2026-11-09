'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { setRecordingAccessSettings } from '@/app/actions/system-settings';
import type { RecordingAccessSettings } from '@/lib/system-settings';
import { Video, Lock } from 'lucide-react';

export function RecordingAccessSettingsCard({
  initialSettings,
}: {
  initialSettings: RecordingAccessSettings;
}) {
  const [enabled, setEnabled] = useState(initialSettings.enabled);
  const [minAmount, setMinAmount] = useState(String(initialSettings.minAmount));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSuccess(null);

    const parsed = minAmount.trim() === '' ? 0 : Number(minAmount);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError('Enter a valid amount (0 or more).');
      setSaving(false);
      return;
    }

    const result = await setRecordingAccessSettings({ enabled, minAmount: parsed });
    if (result?.error) {
      setError(result.error);
      setSaving(false);
      return;
    }

    setSuccess('Recording access policy saved.');
    setSaving(false);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Video className="h-5 w-5 text-primary" />
          Recorded Class Access
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-slate-600">
          Control when students can watch recorded classes. Live classes and learning
          materials are not affected.
        </p>

        <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-4">
          <input
            type="checkbox"
            className="mt-1"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>
            <span className="flex items-center gap-1.5 font-medium text-slate-900">
              <Lock className="h-4 w-4 text-accent" />
              Restrict recordings by fee balance
            </span>
            <span className="mt-1 block text-slate-600">
              When on, students with an outstanding fee balance cannot open recordings.
              Turn it off to make all recordings available regardless of fees.
            </span>
          </span>
        </label>

        <div>
          <Input
            label="Minimum confirmed payments required (KES)"
            type="number"
            min={0}
            step="0.01"
            value={minAmount}
            onChange={(e) => setMinAmount(e.target.value)}
            disabled={!enabled}
          />
          <p className="mt-2 text-xs text-slate-500">
            Set to <strong>0</strong> to require a cleared fee balance. Set an amount
            (for example 20,000) to unlock recordings once a student has paid at least
            that much in total, even if a balance remains.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Individual students can be allowed, blocked or given a custom amount from
            their Fees tab.
          </p>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {success && <p className="text-sm text-emerald-700">{success}</p>}

        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save recording access'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
