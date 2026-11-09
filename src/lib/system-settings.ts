export const DEFAULT_ADMISSION_NUMBER_FORMAT = 'EOC/{CODE}/{SEQ3}/{YY}';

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
  mpesaAccountLabel: string;
  mpesaStkEnabled: boolean;
  pesapalEnabled: boolean;
  bankName: string;
  bankAccount: string;
  bankBranch: string;
}
