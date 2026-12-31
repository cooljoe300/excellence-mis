import type { createClient } from '@/lib/supabase/server';
import {
  DEFAULT_RECORDING_ACCESS_SETTINGS,
  RECORDING_ACCESS_KEYS,
} from '@/lib/system-settings';
import { isAdmissionFeeInvoice } from '@/lib/fee-money';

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

export interface RecordingAccessInputs {
  enabled: boolean;
  globalMinAmount: number;
  override: RecordingAccessOverride;
  studentMinAmount: number | null;
  totalBilled: number;
  totalPaid: number;
}

const MONEY_TOLERANCE = 0.01;
const BULK_CHUNK_SIZE = 100;

function toAmount(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

/**
 * Pure decision function so the same policy can be applied to a single
 * student or to a whole list without duplicate queries.
 */
export function evaluateRecordingAccess(inputs: RecordingAccessInputs): RecordingAccessStatus {
  const globalMinAmount = Math.max(0, toAmount(inputs.globalMinAmount));
  const totalBilled = Math.max(0, toAmount(inputs.totalBilled));
  const totalPaid = Math.max(0, toAmount(inputs.totalPaid));
  const balance = Math.max(0, totalBilled - totalPaid);
  const studentMinAmount =
    inputs.studentMinAmount === null || inputs.studentMinAmount === undefined
      ? null
      : Math.max(0, toAmount(inputs.studentMinAmount));
  const requiredAmount = studentMinAmount ?? globalMinAmount;

  const base = {
    enabled: inputs.enabled,
    override: inputs.override,
    studentMinAmount,
    requiredAmount,
    globalMinAmount,
    totalBilled,
    totalPaid,
    balance,
  };

  // Explicit staff decisions win over the global policy.
  if (inputs.override === 'block') {
    return { ...base, allowed: false, reason: 'override_block' };
  }
  if (inputs.override === 'allow') {
    return { ...base, allowed: true, reason: 'override_allow' };
  }
  if (!inputs.enabled) {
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

async function loadRecordingAccessSettings(
  supabase: SupabaseServerClient,
): Promise<{ enabled: boolean; globalMinAmount: number }> {
  const { data, error } = await supabase
    .from('system_settings')
    .select('key, value')
    .in('key', Object.values(RECORDING_ACCESS_KEYS));

  if (error) {
    console.error('Error reading recording access settings:', error);
  }

  const settingsMap = new Map(
    ((data ?? []) as Array<{ key: string; value: string | null }>).map((row) => [
      row.key,
      row.value,
    ]),
  );

  return {
    enabled:
      (settingsMap.get(RECORDING_ACCESS_KEYS.enabled) ??
        String(DEFAULT_RECORDING_ACCESS_SETTINGS.enabled)) === 'true',
    globalMinAmount: Math.max(
      0,
      toAmount(
        settingsMap.get(RECORDING_ACCESS_KEYS.minAmount) ??
          DEFAULT_RECORDING_ACCESS_SETTINGS.minAmount,
      ),
    ),
  };
}

async function loadFeeTotals(
  supabase: SupabaseServerClient,
  studentIds: string[],
): Promise<Map<string, { billed: number; paid: number }>> {
  const totals = new Map<string, { billed: number; paid: number }>();

  for (const batch of chunk(studentIds, BULK_CHUNK_SIZE)) {
    const { data, error } = await supabase
      .from('fee_payments')
      .select('student_id, amount, amount_paid, status, description')
      .in('student_id', batch);

    if (error) {
      console.error('Error reading fee balances for recording access:', error);
      continue;
    }

    const fees = (data ?? []) as Array<{
      student_id: string;
      amount: number | string | null;
      amount_paid: number | string | null;
      status: string | null;
      description?: string | null;
    }>;

    for (const fee of fees) {
      // Admission fees are paid separately and must not count toward the
      // tuition threshold for recorded-class access.
      if (isAdmissionFeeInvoice(fee)) continue;
      const entry = totals.get(fee.student_id) ?? { billed: 0, paid: 0 };
      entry.billed += toAmount(fee.amount);
      // Only money actually confirmed counts. Pending submissions live in
      // fee_payment_submissions and are added to amount_paid after approval.
      if (fee.status === 'paid' || fee.status === 'partial') {
        entry.paid += toAmount(fee.amount_paid);
      }
      totals.set(fee.student_id, entry);
    }
  }

  return totals;
}

async function loadAccessOverrides(
  supabase: SupabaseServerClient,
  studentIds: string[],
): Promise<
  Map<string, { override: RecordingAccessOverride; studentMinAmount: number | null }>
> {
  const overrides = new Map<
    string,
    { override: RecordingAccessOverride; studentMinAmount: number | null }
  >();

  for (const batch of chunk(studentIds, BULK_CHUNK_SIZE)) {
    const { data, error } = await supabase
      .from('student_recording_access')
      .select('student_id, override, min_amount')
      .in('student_id', batch);

    if (error) {
      console.error('Error reading student recording access overrides:', error);
      continue;
    }

    const rows = (data ?? []) as Array<{
      student_id: string;
      override: RecordingAccessOverride | null;
      min_amount: number | string | null;
    }>;

    for (const row of rows) {
      overrides.set(row.student_id, {
        override: row.override ?? 'inherit',
        studentMinAmount:
          row.min_amount === null || row.min_amount === undefined
            ? null
            : Math.max(0, toAmount(row.min_amount)),
      });
    }
  }

  return overrides;
}

async function loadProvisionalStudents(
  supabase: SupabaseServerClient,
  studentIds: string[],
): Promise<Set<string>> {
  const provisional = new Set<string>();

  for (const batch of chunk(studentIds, BULK_CHUNK_SIZE)) {
    const { data, error } = await supabase
      .from('students')
      .select('id')
      .in('id', batch)
      .eq('provisional', true);

    if (error) {
      // Older databases may not have the provisional column yet.
      console.error('Error reading provisional student flags:', error);
      continue;
    }

    for (const row of data ?? []) {
      if (row.id) provisional.add(row.id as string);
    }
  }

  return provisional;
}

export async function getRecordingAccessForStudents(
  supabase: SupabaseServerClient,
  studentIds: string[],
): Promise<Map<string, RecordingAccessStatus>> {
  const statuses = new Map<string, RecordingAccessStatus>();
  const ids = Array.from(new Set(studentIds.filter(Boolean)));
  if (ids.length === 0) return statuses;

  const [settings, feeTotals, overrides, provisional] = await Promise.all([
    loadRecordingAccessSettings(supabase),
    loadFeeTotals(supabase, ids),
    loadAccessOverrides(supabase, ids),
    loadProvisionalStudents(supabase, ids),
  ]);

  for (const id of ids) {
    const totals = feeTotals.get(id) ?? { billed: 0, paid: 0 };
    const overrideRow = overrides.get(id);

    const status = evaluateRecordingAccess({
      enabled: settings.enabled,
      globalMinAmount: settings.globalMinAmount,
      override: overrideRow?.override ?? 'inherit',
      studentMinAmount: overrideRow?.studentMinAmount ?? null,
      totalBilled: totals.billed,
      totalPaid: totals.paid,
    });

    // Admission does not grant a student place on its own: provisional
    // students stay locked until their fees are cleared (unless staff
    // explicitly allowed them).
    if (provisional.has(id) && status.allowed && status.override !== 'allow') {
      statuses.set(id, { ...status, allowed: false, reason: 'balance_outstanding' });
      continue;
    }

    statuses.set(id, status);
  }

  return statuses;
}

export async function getRecordingAccessForStudent(
  supabase: SupabaseServerClient,
  studentId: string,
): Promise<RecordingAccessStatus> {
  const statuses = await getRecordingAccessForStudents(supabase, [studentId]);
  const status = statuses.get(studentId);
  if (status) return status;

  // No student id was resolvable: fail closed rather than exposing recordings.
  return {
    ...evaluateRecordingAccess({
      enabled: DEFAULT_RECORDING_ACCESS_SETTINGS.enabled,
      globalMinAmount: DEFAULT_RECORDING_ACCESS_SETTINGS.minAmount,
      override: 'inherit',
      studentMinAmount: null,
      totalBilled: 0,
      totalPaid: 0,
    }),
    allowed: false,
    reason: 'balance_outstanding',
  };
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
