export const DEFAULT_ADMISSION_NUMBER_FORMAT = 'EOC/{CODE}/{SEQ3}/{YY}';

/** Setting key for the year stamped into admission numbers. */
export const ADMISSION_YEAR_KEY = 'admission_year';

export const ADMISSION_YEAR_MIN = 2000;
export const ADMISSION_YEAR_MAX = 2100;

export const ADMISSION_FORMAT_TOKENS = [
  'CODE',
  'YYYY',
  'YY',
  'AY',
  'INTAKE',
  'MODE',
  'CAMPUS',
  'SEQ',
  'SEQ3',
  'SEQ4',
] as const;

export function currentAdmissionYear(): number {
  return new Date().getFullYear();
}

/**
 * Parse the admin-editable admission year. Returns null when the value is not
 * a plausible four-digit year, so callers can fall back to the current year.
 */
export function normalizeAdmissionYear(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (!/^\d{4}$/.test(text)) return null;
  const year = Number(text);
  if (year < ADMISSION_YEAR_MIN || year > ADMISSION_YEAR_MAX) return null;
  return year;
}

export const RECORDING_ACCESS_KEYS = {
  enabled: 'recording_access_enabled',
  minAmount: 'recording_access_min_amount',
} as const;

export interface RecordingAccessSettings {
  enabled: boolean;
  /** Minimum total confirmed payments that unlock recordings. 0 means the
   *  whole fee balance must be cleared. */
  minAmount: number;
}

export const DEFAULT_RECORDING_ACCESS_SETTINGS: RecordingAccessSettings = {
  enabled: true,
  minAmount: 0,
};

export interface PaymentSettings {
  mpesaPaybill: string;
  mpesaPaybillAccount: string;
  mpesaAccountLabel: string;
  mpesaStkEnabled: boolean;
  pesapalEnabled: boolean;
  bankName: string;
  bankAccount: string;
  bankBranch: string;
}

export const RETAKE_FEE_KEY = 'retake_fee_per_unit';

/** Seeded into system_settings by migration 080; admins can change it in Settings. */
export const DEFAULT_RETAKE_FEE_PER_UNIT = 1000;

export interface RetakeFeeSettings {
  feePerUnit: number;
}

export function normalizeRetakeFee(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 100) / 100;
}
