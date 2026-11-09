import type { createClient } from '@/lib/supabase/server';
import {
  DEFAULT_RECORDING_ACCESS_SETTINGS,
  RECORDING_ACCESS_KEYS,
} from '@/lib/system-settings';

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type RecordingAccessOverride = 'inherit' | 'allow' | 'block';

export type RecordingAccessReason =
  | 'disabled'
  | 'override_allow'
  | 'override_block'
  | 'settled'
  | 'threshold_met'
  | 'balance_outstanding';

export interface RecordingAccessStatus {
  allowed: boolean;
  reason: RecordingAccessReason;
  enabled: boolean;
  override: RecordingAccessOverride;
  /** Student-specific threshold, or null when the college default applies. */
  studentMinAmount: number | null;
  /** Threshold actually applied after resolving the student override. */
  requiredAmount: number;
  globalMinAmount: number;
  totalBilled: number;
  totalPaid: number;
  balance: number;
}

const MONEY_TOLERANCE = 0.01;

function toAmount(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function getRecordingAccessForStudent(
  supabase: SupabaseServerClient,
  studentId: string,
): Promise<RecordingAccessStatus> {
  const [settingsRes, feesRes, overrideRes] = await Promise.all([
    supabase
      .from('system_settings')
      .select('key, value')
      .in('key', Object.values(RECORDING_ACCESS_KEYS)),
    supabase
      .from('fee_payments')
      .select('amount, amount_paid, status')
      .eq('student_id', studentId),
    supabase
      .from('student_recording_access')
      .select('override, min_amount')
      .eq('student_id', studentId)
      .maybeSingle(),
  ]);

  if (settingsRes.error) {
    console.error('Error reading recording access settings:', settingsRes.error);
  }
  if (feesRes.error) {
    console.error('Error reading fee balances for recording access:', feesRes.error);
  }
  if (overrideRes.error) {
    console.error('Error reading student recording access override:', overrideRes.error);
  }

  const settingsMap = new Map(
    (settingsRes.data ?? []).map((row) => [row.key, row.value]),
  );
  const enabled =
    (settingsMap.get(RECORDING_ACCESS_KEYS.enabled) ??
      String(DEFAULT_RECORDING_ACCESS_SETTINGS.enabled)) === 'true';
  const globalMinAmount = Math.max(
    0,
    toAmount(
      settingsMap.get(RECORDING_ACCESS_KEYS.minAmount) ??
        DEFAULT_RECORDING_ACCESS_SETTINGS.minAmount,
    ),
  );

  const fees = (feesRes.data ?? []) as Array<{
    amount: number | string | null;
    amount_paid: number | string | null;
    status: string | null;
  }>;

  const totalBilled = fees.reduce((sum, fee) => sum + toAmount(fee.amount), 0);

  // Only money actually confirmed counts. Pending submissions live in
  // fee_payment_submissions and are added to amount_paid after approval.
  const totalPaid = fees
    .filter((fee) => fee.status === 'paid' || fee.status === 'partial')
    .reduce((sum, fee) => sum + toAmount(fee.amount_paid), 0);

  const balance = Math.max(0, totalBilled - totalPaid);

  const overrideRow = overrideRes.data as
    | { override: RecordingAccessOverride | null; min_amount: number | string | null }
    | null;
  const override: RecordingAccessOverride = overrideRow?.override ?? 'inherit';
  const studentMinAmount =
    overrideRow?.min_amount === null || overrideRow?.min_amount === undefined
      ? null
      : Math.max(0, toAmount(overrideRow.min_amount));
  const requiredAmount = studentMinAmount ?? globalMinAmount;

  const base = {
    enabled,
    override,
    studentMinAmount,
    requiredAmount,
    globalMinAmount,
    totalBilled,
    totalPaid,
    balance,
  };

  // Explicit staff decisions win over the global policy.
  if (override === 'block') {
    return { ...base, allowed: false, reason: 'override_block' };
  }
  if (override === 'allow') {
    return { ...base, allowed: true, reason: 'override_allow' };
  }
  if (!enabled) {
    return { ...base, allowed: true, reason: 'disabled' };
  }
  if (balance <= MONEY_TOLERANCE) {
    return { ...base, allowed: true, reason: 'settled' };
  }
  if (requiredAmount > 0 && totalPaid + MONEY_TOLERANCE >= requiredAmount) {
    return { ...base, allowed: true, reason: 'threshold_met' };
  }

  return { ...base, allowed: false, reason: 'balance_outstanding' };
}

export async function hasRecordingAccess(
  supabase: SupabaseServerClient,
  studentId: string,
): Promise<boolean> {
  const access = await getRecordingAccessForStudent(supabase, studentId);
  return access.allowed;
}

export function recordingAccessDeniedMessage(access: RecordingAccessStatus): string {
  if (access.reason === 'override_block') {
    return 'Recorded classes have been disabled for your account. Contact the college administration.';
  }
  if (access.requiredAmount > 0) {
    return `Recorded classes unlock after confirmed fee payments of at least KES ${access.requiredAmount.toLocaleString('en-KE')}. You have paid KES ${access.totalPaid.toLocaleString('en-KE')} so far.`;
  }
  return `Recorded classes are locked because your fee balance of KES ${access.balance.toLocaleString('en-KE')} has not been cleared.`;
}
