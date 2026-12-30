'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { setRetakeFeeSettings } from '@/app/actions/system-settings';
import type { RetakeFeeSettings } from '@/lib/system-settings';
import { Repeat } from 'lucide-react';

export function RetakeFeeSettingsCard({
  initialSettings,
}: {
  initialSettings: RetakeFeeSettings;
}) {
  const [feePerUnit, setFeePerUnit] = useState(String(initialSettings.feePerUnit));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSuccess(null);

    const parsed = Number(feePerUnit);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError('Enter a valid amount (0 or more).');
      setSaving(false);
      return;
    }

    const result = await setRetakeFeeSettings({ feePerUnit: parsed });
    if (result?.error) {
      setError(result.error);
      setSaving(false);
      return;
    }

    setSuccess('Retake fee saved.');
    setSaving(false);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Repeat className="h-5 w-5 text-primary" />
          Unit Retake Fee
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-slate-600">
          Amount billed per unit when a student registers to retake a unit they
          previously failed or did not sit for. Retake registrations are listed
          separately on the student portal.
        </p>

        <div>
          <Input
            label="Retake fee per unit (KES)"
            type="number"
            min={0}
            step="0.01"
            value={feePerUnit}
            onChange={(e) => setFeePerUnit(e.target.value)}
          />
          <p className="mt-2 text-xs text-slate-500">
            This amount is used for new retake registrations and stored in system
            settings, so it can be changed at any time without a code update.
          </p>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {success && <p className="text-sm text-emerald-700">{success}</p>}

        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save retake fee'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
