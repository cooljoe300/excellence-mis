'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { getCurrentUserRole } from '@/lib/auth';
import {
  ADMISSION_FORMAT_TOKENS,
  ADMISSION_YEAR_KEY,
  ADMISSION_YEAR_MAX,
  ADMISSION_YEAR_MIN,
  DEFAULT_ADMISSION_NUMBER_FORMAT,
  DEFAULT_RECORDING_ACCESS_SETTINGS,
  DEFAULT_RETAKE_FEE_PER_UNIT,
  RECORDING_ACCESS_KEYS,
  RETAKE_FEE_KEY,
  currentAdmissionYear,
  normalizeAdmissionYear,
  normalizeRetakeFee,
  type PaymentSettings,
  type RecordingAccessSettings,
  type RetakeFeeSettings,
} from '@/lib/system-settings';

export async function getAdmissionNumberFormat(): Promise<string> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', 'admission_number_format')
    .maybeSingle();

  if (error) return DEFAULT_ADMISSION_NUMBER_FORMAT;
  return data?.value ?? DEFAULT_ADMISSION_NUMBER_FORMAT;
}

export async function getAdmissionYear(): Promise<number> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', ADMISSION_YEAR_KEY)
    .maybeSingle();

  return normalizeAdmissionYear(data?.value) ?? currentAdmissionYear();
}

async function requireSettingsAdmin() {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin') {
    return { error: 'Only administrators can change system settings.' as string };
  }
  return { error: null };
}

export async function setAdmissionNumberFormat(
  value: string,
  year?: string | number | null
) {
  const guard = await requireSettingsAdmin();
  if (guard.error) return { error: guard.error };

  const supabase = await createClient();
  const trimmed = value.trim();
  if (!trimmed) return { error: 'Format cannot be empty.' };
  if (!trimmed.includes('{CODE}')) {
    return { error: 'Format must include {CODE} — the program admission prefix (e.g. CIFA, CPAF).' };
  }
  if (!/\{SEQ(?::\d+)?\}|\{SEQ3\}|\{SEQ4\}/.test(trimmed)) {
    return {
      error:
        'Format must include a sequence token such as {SEQ3}, {SEQ4} or {SEQ:5} so numbers stay unique.',
    };
  }

  const tokens = Array.from(trimmed.matchAll(/\{([^}]+)\}/g)).map((match) => match[1]);
  const unknown = tokens.filter((token) => {
    if ((ADMISSION_FORMAT_TOKENS as readonly string[]).includes(token)) return false;
    return !/^SEQ:\d+$/.test(token);
  });
  if (unknown.length > 0) {
    return {
      error: `Unknown admission format token${unknown.length === 1 ? '' : 's'}: ${unknown
        .map((token) => `{${token}}`)
        .join(', ')}.`,
    };
  }

  const rawYear = year === null || year === undefined ? '' : String(year).trim();
  const normalizedYear = rawYear === '' ? null : normalizeAdmissionYear(rawYear);
  if (rawYear !== '' && normalizedYear === null) {
    return {
      error: `Admission year must be a four-digit year between ${ADMISSION_YEAR_MIN} and ${ADMISSION_YEAR_MAX}.`,
    };
  }

  const { error } = await supabase
    .from('system_settings')
    .upsert(
      { key: 'admission_number_format', value: trimmed },
      { onConflict: 'key' }
    );
  if (error) return { error: error.message };

  if (normalizedYear === null) {
    // Blank year means "use the current calendar year".
    const { error: deleteError } = await supabase
      .from('system_settings')
      .delete()
      .eq('key', ADMISSION_YEAR_KEY);
    if (deleteError) return { error: deleteError.message };
  } else {
    const { error: yearError } = await supabase
      .from('system_settings')
      .upsert(
        { key: ADMISSION_YEAR_KEY, value: String(normalizedYear) },
        { onConflict: 'key' }
      );
    if (yearError) return { error: yearError.message };
  }

  revalidatePath('/dashboard/settings');
  return { success: true };
}

const PAYMENT_SETTING_KEYS = {
  mpesaPaybill: 'mpesa_paybill',
  mpesaPaybillAccount: 'mpesa_paybill_account',
  mpesaAccountLabel: 'mpesa_account_label',
  mpesaStkEnabled: 'mpesa_stk_enabled',
  pesapalEnabled: 'pesapal_enabled',
  bankName: 'bank_name',
  bankAccount: 'bank_account',
  bankBranch: 'bank_branch',
} as const;

export async function getPaymentSettings(): Promise<PaymentSettings> {
  const supabase = await createClient();
  const keys = Object.values(PAYMENT_SETTING_KEYS);
  const { data, error } = await supabase
    .from('system_settings')
    .select('key, value')
    .in('key', keys);

  if (error) {
    console.error('Failed to load payment settings:', error);
  }

  const map = new Map((data ?? []).map((row) => [row.key, row.value]));
  return {
    mpesaPaybill: map.get(PAYMENT_SETTING_KEYS.mpesaPaybill) ?? '',
    mpesaPaybillAccount: map.get(PAYMENT_SETTING_KEYS.mpesaPaybillAccount) ?? '',
    mpesaAccountLabel: map.get(PAYMENT_SETTING_KEYS.mpesaAccountLabel) ?? '',
    mpesaStkEnabled: map.get(PAYMENT_SETTING_KEYS.mpesaStkEnabled) === 'true',
    pesapalEnabled: map.get(PAYMENT_SETTING_KEYS.pesapalEnabled) === 'true',
    bankName: map.get(PAYMENT_SETTING_KEYS.bankName) ?? '',
    bankAccount: map.get(PAYMENT_SETTING_KEYS.bankAccount) ?? '',
    bankBranch: map.get(PAYMENT_SETTING_KEYS.bankBranch) ?? '',
  };
}

export async function setPaymentSettings(settings: PaymentSettings) {
  const guard = await requireSettingsAdmin();
  if (guard.error) return { error: guard.error };

  const supabase = await createClient();
  const rows = [
    { key: PAYMENT_SETTING_KEYS.mpesaPaybill, value: settings.mpesaPaybill.trim() },
    {
      key: PAYMENT_SETTING_KEYS.mpesaPaybillAccount,
      value: settings.mpesaPaybillAccount.trim(),
    },
    { key: PAYMENT_SETTING_KEYS.mpesaAccountLabel, value: settings.mpesaAccountLabel.trim() },
    {
      key: PAYMENT_SETTING_KEYS.mpesaStkEnabled,
      value: settings.mpesaStkEnabled ? 'true' : 'false',
    },
    {
      key: PAYMENT_SETTING_KEYS.pesapalEnabled,
      value: settings.pesapalEnabled ? 'true' : 'false',
    },
    { key: PAYMENT_SETTING_KEYS.bankName, value: settings.bankName.trim() },
    { key: PAYMENT_SETTING_KEYS.bankAccount, value: settings.bankAccount.trim() },
    { key: PAYMENT_SETTING_KEYS.bankBranch, value: settings.bankBranch.trim() },
  ];

  if (!rows[0].value) return { error: 'M-Pesa paybill is required.' };

  const { error } = await supabase.from('system_settings').upsert(rows, { onConflict: 'key' });
  if (error) return { error: error.message };

  revalidatePath('/student/fees', 'layout');
  revalidatePath('/dashboard/fees', 'layout');
  revalidatePath('/apply', 'layout');
  revalidatePath('/dashboard/settings');
  return { success: true };
}

export async function getSystemSettings() {
  const supabase = await createClient();
  const { data, error } = await supabase.from('system_settings').select('*');
  
  if (error) {
    console.error('Failed to fetch system settings:', error);
    return [];
  }
  
  return data || [];
}

export async function getRetakeFeeSettings(): Promise<RetakeFeeSettings> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', RETAKE_FEE_KEY)
    .maybeSingle();

  return {
    feePerUnit: normalizeRetakeFee(data?.value) ?? DEFAULT_RETAKE_FEE_PER_UNIT,
  };
}

export async function setRetakeFeeSettings(settings: RetakeFeeSettings) {
  const guard = await requireSettingsAdmin();
  if (guard.error) return { error: guard.error };

  const feePerUnit = normalizeRetakeFee(settings.feePerUnit);
  if (feePerUnit === null) {
    return { error: 'Retake fee must be zero or a positive amount.' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('system_settings')
    .upsert(
      { key: RETAKE_FEE_KEY, value: String(feePerUnit) },
      { onConflict: 'key' }
    );
  if (error) return { error: error.message };

  revalidatePath('/dashboard/settings');
  revalidatePath('/student/retake');
  revalidatePath('/student/fees');
  return { success: true };
}

export async function getRecordingAccessSettings(): Promise<RecordingAccessSettings> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('system_settings')
    .select('key, value')
    .in('key', Object.values(RECORDING_ACCESS_KEYS));

  const map = new Map((data ?? []).map((row) => [row.key, row.value]));
  const enabled =
    (map.get(RECORDING_ACCESS_KEYS.enabled) ?? String(DEFAULT_RECORDING_ACCESS_SETTINGS.enabled)) ===
    'true';
  const rawMin = Number(
    map.get(RECORDING_ACCESS_KEYS.minAmount) ?? DEFAULT_RECORDING_ACCESS_SETTINGS.minAmount,
  );

  return {
    enabled,
    minAmount: Number.isFinite(rawMin) && rawMin > 0 ? rawMin : 0,
  };
}

export async function setRecordingAccessSettings(settings: RecordingAccessSettings) {
  const guard = await requireSettingsAdmin();
  if (guard.error) return { error: guard.error };

  const supabase = await createClient();

  if (!Number.isFinite(settings.minAmount) || settings.minAmount < 0) {
    return { error: 'Minimum payment must be zero or a positive amount.' };
  }

  const rows = [
    {
      key: RECORDING_ACCESS_KEYS.enabled,
      value: settings.enabled ? 'true' : 'false',
    },
    {
      key: RECORDING_ACCESS_KEYS.minAmount,
      value: String(Math.round(settings.minAmount * 100) / 100),
    },
  ];

  const { error } = await supabase.from('system_settings').upsert(rows, { onConflict: 'key' });
  if (error) return { error: error.message };

  revalidatePath('/dashboard/settings');
  revalidatePath('/student/lms/my-learning');
  revalidatePath('/student/dashboard');
  return { success: true };
}

