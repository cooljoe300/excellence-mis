export type MpesaEnvironment = 'sandbox' | 'production';

export interface MpesaConfig {
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  shortcode: string;
  callbackUrl: string;
  baseUrl: string;
  environment: MpesaEnvironment;
}

export type MpesaAccountType = 'paybill' | 'till';

export type MpesaProvider = 'daraja' | 'coop';

export function getMpesaProvider(): MpesaProvider {
  const raw = process.env.MPESA_PROVIDER?.trim().toLowerCase();
  if (raw === 'coop' || raw === 'co-op' || raw === 'coopbank' || raw === 'co-operative') {
    return 'coop';
  }
  return 'daraja';
}

export function getMpesaAccountType(): MpesaAccountType {
  const accountType = process.env.MPESA_ACCOUNT_TYPE?.trim().toLowerCase();
  if (accountType === 'till' || accountType === 'buygoods' || accountType === 'buy_goods') {
    return 'till';
  }
  return 'paybill';
}

export function getMpesaTransactionType(): 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline' {
  return getMpesaAccountType() === 'till' ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline';
}

export function getMpesaConfig(): MpesaConfig | null {
  const consumerKey = process.env.MPESA_CONSUMER_KEY?.trim();
  const consumerSecret = process.env.MPESA_CONSUMER_SECRET?.trim();
  const passkey = process.env.MPESA_PASSKEY?.trim();
  const shortcode = process.env.MPESA_SHORTCODE?.trim();
  const environment = (process.env.MPESA_ENVIRONMENT?.trim() || 'sandbox') as MpesaEnvironment;

  const callbackUrl =
    process.env.MPESA_CALLBACK_URL?.trim() ||
    (process.env.NEXT_PUBLIC_APP_URL
      ? `${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}/api/mpesa/callback`
      : '');

  if (!consumerKey || !consumerSecret || !passkey || !shortcode || !callbackUrl) {
    return null;
  }

  const baseUrl =
    environment === 'production'
      ? 'https://api.safaricom.co.ke'
      : 'https://sandbox.safaricom.co.ke';

  return {
    consumerKey,
    consumerSecret,
    passkey,
    shortcode,
    callbackUrl,
    baseUrl,
    environment,
  };
}

function resolveCallbackUrl() {
  return (
    process.env.MPESA_CALLBACK_URL?.trim() ||
    (process.env.NEXT_PUBLIC_APP_URL
      ? `${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}/api/mpesa/callback`
      : '')
  );
}

function getDarajaStkMissingConfig(): string[] {
  const missing: string[] = [];
  if (!process.env.MPESA_CONSUMER_KEY?.trim()) missing.push('MPESA_CONSUMER_KEY');
  if (!process.env.MPESA_CONSUMER_SECRET?.trim()) missing.push('MPESA_CONSUMER_SECRET');
  if (!process.env.MPESA_PASSKEY?.trim()) missing.push('MPESA_PASSKEY');
  if (!process.env.MPESA_SHORTCODE?.trim()) missing.push('MPESA_SHORTCODE');

  const callbackUrl = resolveCallbackUrl();

  if (!callbackUrl) missing.push('MPESA_CALLBACK_URL or NEXT_PUBLIC_APP_URL');

  return missing;
}

function getCoopStkMissingConfig(): string[] {
  const missing: string[] = [];
  if (!process.env.COOP_CONSUMER_KEY?.trim()) missing.push('COOP_CONSUMER_KEY');
  if (!process.env.COOP_CONSUMER_SECRET?.trim()) missing.push('COOP_CONSUMER_SECRET');
  if (!resolveCallbackUrl()) missing.push('MPESA_CALLBACK_URL or NEXT_PUBLIC_APP_URL');
  return missing;
}

export function getMpesaStkMissingConfig(): string[] {
  return getMpesaProvider() === 'coop' ? getCoopStkMissingConfig() : getDarajaStkMissingConfig();
}

export function isMpesaStkConfigured() {
  return getMpesaStkMissingConfig().length === 0;
}

export function mpesaTimestamp() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());

  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}${get('month')}${get('day')}${get('hour')}${get('minute')}${get('second')}`;
}

export function normalizeKenyanPhone(phone: string) {
  const digits = phone.replace(/\D/g, '');

  if (digits.startsWith('254') && digits.length === 12) {
    return digits;
  }

  if (digits.startsWith('0') && digits.length === 10) {
    return `254${digits.slice(1)}`;
  }

  if (digits.length === 9 && digits.startsWith('7')) {
    return `254${digits}`;
  }

  return null;
}

function mpesaPassword(shortcode: string, passkey: string, timestamp: string) {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
}

async function getAccessToken(config: MpesaConfig) {
  const credentials = Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString(
    'base64'
  );

  const response = await fetch(
    `${config.baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
    {
      headers: { Authorization: `Basic ${credentials}` },
      cache: 'no-store',
    }
  );

  const data = (await response.json()) as { access_token?: string; errorMessage?: string };

  if (!response.ok || !data.access_token) {
    throw new Error(data.errorMessage || 'Could not authenticate with M-Pesa.');
  }

  return data.access_token;
}

export interface StkPushResult {
  merchantRequestId: string;
  checkoutRequestId: string;
  responseDescription: string;
}

export interface StkPushParams {
  phoneNumber: string;
  amount: number;
  accountReference: string;
  transactionDesc: string;
  /** Overrides the configured callback URL for this request only. */
  callbackUrl?: string;
}

async function initiateDarajaStkPush(params: StkPushParams) {
  const config = getMpesaConfig();
  if (!config) {
    throw new Error('M-Pesa STK push is not configured on the server.');
  }

  const phone = normalizeKenyanPhone(params.phoneNumber);
  if (!phone) {
    throw new Error('Enter a valid Kenyan mobile number (e.g. 0712 345 678).');
  }

  const amount = Math.round(params.amount);
  if (!Number.isFinite(amount) || amount < 1) {
    throw new Error('Enter a valid payment amount.');
  }

  const timestamp = mpesaTimestamp();
  const password = mpesaPassword(config.shortcode, config.passkey, timestamp);
  const token = await getAccessToken(config);

  const response = await fetch(`${config.baseUrl}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: config.shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: getMpesaTransactionType(),
      Amount: amount,
      PartyA: phone,
      PartyB: config.shortcode,
      PhoneNumber: phone,
      CallBackURL: params.callbackUrl?.trim() || config.callbackUrl,
      AccountReference: params.accountReference.slice(0, 12),
      TransactionDesc: params.transactionDesc.slice(0, 13),
    }),
  });

  const data = (await response.json()) as {
    MerchantRequestID?: string;
    CheckoutRequestID?: string;
    ResponseDescription?: string;
    errorMessage?: string;
    fault?: { faultstring?: string };
  };

  if (!response.ok || !data.CheckoutRequestID || !data.MerchantRequestID) {
    throw new Error(
      data.errorMessage ||
        data.fault?.faultstring ||
        data.ResponseDescription ||
        'M-Pesa could not send the payment prompt.'
    );
  }

  return {
    merchantRequestId: data.MerchantRequestID,
    checkoutRequestId: data.CheckoutRequestID,
    responseDescription: data.ResponseDescription ?? 'STK push sent.',
  } satisfies StkPushResult;
}

interface CoopStkConfig {
  consumerKey: string;
  consumerSecret: string;
  callbackUrl: string;
  tokenUrl: string;
  stkUrl: string;
}

const COOP_STK_PATH = '/stkpush/safaricom/1.0.0';

// Gateway hosts and the STK resource path come from the COOP Connect catalog
// (SafaricomSTKPush 1.0.0). Environment variables can override them if Co-op
// issues different hosts for your onboarding.
function getCoopStkConfig(): CoopStkConfig | null {
  const consumerKey = process.env.COOP_CONSUMER_KEY?.trim();
  const consumerSecret = process.env.COOP_CONSUMER_SECRET?.trim();
  const callbackUrl = resolveCallbackUrl();

  if (!consumerKey || !consumerSecret || !callbackUrl) {
    return null;
  }

  const environment: MpesaEnvironment =
    process.env.COOP_ENVIRONMENT?.trim().toLowerCase() === 'production' ? 'production' : 'sandbox';

  const baseUrl = (
    process.env.COOP_API_BASE_URL?.trim() ||
    (environment === 'production'
      ? 'https://openapi.co-opbank.co.ke'
      : 'https://openapi-sandbox.co-opbank.co.ke')
  ).replace(/\/+$/, '');

  return {
    consumerKey,
    consumerSecret,
    callbackUrl,
    tokenUrl: process.env.COOP_TOKEN_URL?.trim() || `${baseUrl}/token`,
    stkUrl: process.env.COOP_STK_URL?.trim() || `${baseUrl}${COOP_STK_PATH}`,
  };
}

async function getCoopAccessToken(config: CoopStkConfig) {
  const credentials = Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString(
    'base64'
  );

  const response = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
  });

  const data = (await response.json()) as {
    access_token?: string;
    token?: string;
    errorMessage?: string;
    error_description?: string;
    error?: string;
  };

  const token = data.access_token ?? data.token;
  if (!response.ok || !token) {
    throw new Error(
      data.errorMessage ||
        data.error_description ||
        data.error ||
        'Could not authenticate with Co-op Bank.'
    );
  }

  return token;
}

// Co-op's SafaricomSTKPush API pays into the Co-op account tied to the
// merchant credentials. There is no AccountReference field: the student or
// application reference travels in TransactionNarration (max 30 chars).
async function initiateCoopStkPush(params: StkPushParams) {
  const config = getCoopStkConfig();
  if (!config) {
    throw new Error('Co-op Bank M-Pesa STK push is not configured on the server.');
  }

  const phone = normalizeKenyanPhone(params.phoneNumber);
  if (!phone) {
    throw new Error('Enter a valid Kenyan mobile number (e.g. 0712 345 678).');
  }

  const amount = Math.round(params.amount);
  if (!Number.isFinite(amount) || amount < 1) {
    throw new Error('Enter a valid payment amount.');
  }
  if (amount > 9_999_999) {
    throw new Error('The amount exceeds the M-Pesa limit of KES 9,999,999.');
  }

  const messageReference = `FEE${Date.now().toString(36).toUpperCase()}${Math.random()
    .toString(36)
    .slice(2, 5)
    .toUpperCase()}`.slice(0, 27);
  const narration =
    `${params.transactionDesc} ${params.accountReference}`.replace(/\s+/g, ' ').trim().slice(0, 30) ||
    'Fee payment';
  const token = await getCoopAccessToken(config);

  const response = await fetch(config.stkUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      MessageReference: messageReference,
      TargetMSISDN: phone,
      CallBackUrl: params.callbackUrl?.trim() || config.callbackUrl,
      TransactionAmount: String(amount),
      TransactionNarration: narration,
    }),
  });

  const data = (await response.json()) as {
    MessageReference?: string;
    MessageCode?: string | number;
    MessageDescription?: string;
    TelcoRef?: string;
    fault?: { code?: string; message?: string; description?: string };
    errorMessage?: string;
  };

  const messageCode =
    data.MessageCode === undefined || data.MessageCode === null ? '' : String(data.MessageCode);

  if (!response.ok || messageCode !== '0') {
    throw new Error(
      data.fault?.description ||
        data.fault?.message ||
        data.MessageDescription ||
        data.errorMessage ||
        'M-Pesa could not send the payment prompt.'
    );
  }

  // Co-op answers synchronously with an acknowledgement; the M-Pesa checkout
  // id only exists inside the callback, so TelcoRef is the matchable handle.
  const telcoRef = data.TelcoRef?.trim() || '';
  return {
    merchantRequestId: data.MessageReference ?? messageReference,
    checkoutRequestId: telcoRef || data.MessageReference || messageReference,
    responseDescription: data.MessageDescription ?? 'STK push sent.',
  } satisfies StkPushResult;
}

export async function initiateStkPush(params: StkPushParams) {
  return getMpesaProvider() === 'coop'
    ? initiateCoopStkPush(params)
    : initiateDarajaStkPush(params);
}

export function extractStkCallbackMetadata(
  items: { Name?: string; Value?: string | number }[] | undefined
) {
  const map = new Map<string, string>();

  for (const item of items ?? []) {
    if (item.Name) {
      map.set(item.Name, String(item.Value ?? ''));
    }
  }

  return {
    amount: Number(map.get('Amount') ?? 0),
    mpesaReceiptNumber: map.get('MpesaReceiptNumber') ?? '',
    phoneNumber: map.get('PhoneNumber') ?? '',
    transactionDate: map.get('TransactionDate') ?? '',
  };
}

export interface ParsedStkCallback {
  checkoutRequestId: string;
  merchantRequestId: string;
  resultCode: number;
  resultDesc: string;
  amount: number;
  mpesaReceiptNumber: string;
  phoneNumber: string;
  transactionDate: string;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function pickString(source: JsonRecord, keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

// Safaricom posts `Body.stkCallback` with a CallbackMetadata.Item array; Co-op
// relays its own flat shape. Accept both so one callback URL serves either
// provider.
export function parseStkCallback(body: unknown): ParsedStkCallback | null {
  const root = asRecord(body);
  if (!root) return null;

  const bodyRecord = asRecord(root.Body);
  const dataRecord = asRecord(root.data);
  const candidates = [
    asRecord(bodyRecord?.stkCallback),
    bodyRecord,
    dataRecord,
    root,
  ].filter((candidate): candidate is JsonRecord => candidate !== null);

  const checkoutRequestId =
    candidates
      .map((candidate) =>
        pickString(candidate, [
          'CheckoutRequestID',
          'CheckoutRequestId',
          'checkoutRequestId',
          'TelcoRef',
          'telcoRef',
        ])
      )
      .find(Boolean) ?? '';

  const merchantRequestId =
    candidates
      .map((candidate) =>
        pickString(candidate, [
          'MerchantRequestID',
          'MerchantRequestId',
          'merchantRequestId',
          'MessageReference',
          'messageReference',
        ])
      )
      .find(Boolean) ?? '';

  const receiptNumber =
    candidates
      .map((candidate) =>
        pickString(candidate, [
          'MpesaReceiptNumber',
          'MpesaReceipt',
          'ReceiptNumber',
          'ReceiptNo',
          'TransactionReceipt',
          // Co-op callback: 14-char M-Pesa reference.
          'TransactionID',
          'TransID',
          'TransId',
        ])
      )
      .find(Boolean) ?? '';

  const structuredMetadata =
    candidates
      .map((candidate) => {
        const metadata = asRecord(candidate.CallbackMetadata);
        return metadata
          ? extractStkCallbackMetadata(
              metadata.Item as { Name?: string; Value?: string | number }[]
            )
          : null;
      })
      .find(
        (metadata) =>
          metadata !== null &&
          Boolean(
            metadata.mpesaReceiptNumber || metadata.amount || metadata.phoneNumber
          )
      ) ?? null;

  const amountRaw = candidates
    .map((candidate) =>
      pickString(candidate, ['Amount', 'TransAmount', 'TransactionAmount', 'PaidAmount'])
    )
    .find(Boolean);
  const amount = amountRaw ? Number(amountRaw) : structuredMetadata?.amount ?? 0;

  const receiverPartyName =
    candidates
      .map((candidate) => pickString(candidate, ['ReceiverPartyPublicName']))
      .find(Boolean) ?? '';
  const phoneFromReceiver = receiverPartyName.match(/(?:\+?254|0)\d{9}/)?.[0] ?? '';

  const phoneNumber =
    candidates
      .map((candidate) =>
        pickString(candidate, ['PhoneNumber', 'MSISDN', 'Msisdn', 'MobileNumber', 'CustomerMobile'])
      )
      .find(Boolean) ??
    structuredMetadata?.phoneNumber ??
    phoneFromReceiver;

  const transactionDate =
    candidates
      .map((candidate) =>
        pickString(candidate, [
          'TransactionDate',
          'TransactionCompletedDateTime',
          'TransTime',
          'TransactionTime',
        ])
      )
      .find(Boolean) ?? structuredMetadata?.transactionDate ?? '';

  const resultDesc =
    candidates
      .map((candidate) =>
        pickString(candidate, [
          'ResultDesc',
          'ResultDescription',
          'MessageDescription',
          'ResponseDescription',
          'ResponseDesc',
          'Description',
        ])
      )
      .find(Boolean) ?? '';

  const resultCodeRaw =
    candidates
      .map((candidate) =>
        pickString(candidate, [
          'ResultCode',
          'MessageCode',
          'ResponseCode',
          'StatusCode',
          'Status',
        ])
      )
      .find(Boolean) ?? '';

  let resultCode = 1;
  if (resultCodeRaw) {
    const numeric = Number(resultCodeRaw);
    resultCode = Number.isFinite(numeric)
      ? numeric
      : /success|completed|ok/i.test(resultCodeRaw)
        ? 0
        : 1;
  } else if (receiptNumber) {
    resultCode = 0;
  }

  if (!checkoutRequestId && !merchantRequestId) return null;

  return {
    checkoutRequestId,
    merchantRequestId,
    resultCode,
    resultDesc,
    amount: Number.isFinite(amount) ? amount : 0,
    mpesaReceiptNumber: receiptNumber,
    phoneNumber,
    transactionDate,
  };
}
