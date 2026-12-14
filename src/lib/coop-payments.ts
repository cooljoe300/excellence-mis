/**
 * Co-op Bank Co-op Connect enquiry client.
 *
 * Used to pull recent account transactions so pending manual fee / admission
 * payments submitted with a transaction reference can be matched against the
 * bank feed and approved automatically (replacing M-Pesa STK Push on the
 * frontend).
 *
 * Credentials reuse the existing COOP_CONSUMER_KEY / COOP_CONSUMER_SECRET
 * environment variables; the account to query comes from COOP_ACCOUNT_NUMBER
 * (or COOP_TRANSACTIONS_ACCOUNT_NUMBER if a separate account is needed).
 */

export type CoopEnvironment = 'sandbox' | 'production';

export interface CoopPaymentsConfig {
  consumerKey: string;
  consumerSecret: string;
  accountNumber: string;
  tokenUrl: string;
  transactionsUrl: string;
  transactionCount: number;
}

export interface CoopTransaction {
  transactionId: string;
  transactionDate: string;
  valueDate: string;
  narration: string;
  transactionType: string;
  servicePoint: string;
  transactionReference: string;
  creditAmount: number;
  debitAmount: number;
  raw: Record<string, unknown>;
}

const COOP_TRANSACTIONS_PATH = '/Enquiry/AccountTransactions/1.0.0';

export function getCoopPaymentsMissingConfig(): string[] {
  const missing: string[] = [];
  if (!process.env.COOP_CONSUMER_KEY?.trim()) missing.push('COOP_CONSUMER_KEY');
  if (!process.env.COOP_CONSUMER_SECRET?.trim()) missing.push('COOP_CONSUMER_SECRET');
  if (
    !process.env.COOP_ACCOUNT_NUMBER?.trim() &&
    !process.env.COOP_TRANSACTIONS_ACCOUNT_NUMBER?.trim()
  ) {
    missing.push('COOP_ACCOUNT_NUMBER');
  }
  return missing;
}

export function isCoopPaymentsConfigured() {
  return getCoopPaymentsMissingConfig().length === 0;
}

export function getCoopPaymentsConfig(): CoopPaymentsConfig | null {
  const consumerKey = process.env.COOP_CONSUMER_KEY?.trim();
  const consumerSecret = process.env.COOP_CONSUMER_SECRET?.trim();
  const accountNumber = (
    process.env.COOP_TRANSACTIONS_ACCOUNT_NUMBER?.trim() ||
    process.env.COOP_ACCOUNT_NUMBER?.trim() ||
    ''
  ).trim();

  if (!consumerKey || !consumerSecret || !accountNumber) return null;

  const environment: CoopEnvironment =
    process.env.COOP_ENVIRONMENT?.trim().toLowerCase() === 'production'
      ? 'production'
      : 'sandbox';

  const baseUrl = (
    process.env.COOP_API_BASE_URL?.trim() ||
    (environment === 'production'
      ? 'https://openapi.co-opbank.co.ke'
      : 'https://openapi-sandbox.co-opbank.co.ke')
  ).replace(/\/+$/, '');

  const parsedCount = Number(process.env.COOP_TRANSACTIONS_COUNT?.trim() || 100);
  const transactionCount =
    Number.isFinite(parsedCount) && parsedCount > 0
      ? Math.min(Math.floor(parsedCount), 500)
      : 100;

  return {
    consumerKey,
    consumerSecret,
    accountNumber,
    tokenUrl: process.env.COOP_TOKEN_URL?.trim() || `${baseUrl}/token`,
    transactionsUrl:
      process.env.COOP_TRANSACTIONS_URL?.trim() || `${baseUrl}${COOP_TRANSACTIONS_PATH}`,
    transactionCount,
  };
}

async function getCoopAccessToken(config: CoopPaymentsConfig) {
  const credentials = Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString(
    'base64'
  );

  const response = await fetch(config.tokenUrl, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
  });

  const text = await response.text();
  let data: {
    access_token?: string;
    token?: string;
    errorMessage?: string;
    error_description?: string;
    error?: string;
  } = {};
  try {
    data = JSON.parse(text) as typeof data;
  } catch {
    // Non-JSON response from a gateway/proxy.
  }

  const token = data.access_token ?? data.token;
  if (!response.ok || !token) {
    throw new Error(
      data.errorMessage ||
        data.error_description ||
        data.error ||
        `Could not authenticate with Co-op Bank (HTTP ${response.status}).`
    );
  }

  return token;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function field(record: JsonRecord, names: string[]): unknown {
  const lower = new Map<string, unknown>();
  for (const [key, value] of Object.entries(record)) {
    lower.set(key.toLowerCase(), value);
  }
  for (const name of names) {
    const value = lower.get(name.toLowerCase());
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function toText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function toNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9.-]/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function findTransactionsArray(root: unknown): unknown[] | null {
  const record = asRecord(root);
  if (!record) return null;

  const direct = field(record, ['Transactions', 'TransactionList', 'Items']);
  if (Array.isArray(direct)) return direct;

  const data = asRecord(field(record, ['Data', 'data', 'Result', 'result']));
  if (data) {
    const nested = findTransactionsArray(data);
    if (nested) return nested;
  }
  return null;
}

function mapTransaction(value: unknown): CoopTransaction | null {
  const record = asRecord(value);
  if (!record) return null;

  const transactionId = toText(field(record, ['TransactionId', 'TransactionID', 'Id']));
  const transactionReference = toText(
    field(record, ['TransactionReference', 'TransactionRef', 'Reference', 'Ref'])
  );
  const narration = toText(
    field(record, ['Narration', 'Description', 'Remarks', 'Particulars', 'Details'])
  );
  const creditAmount = toNumber(
    field(record, ['CreditAmount', 'Credit', 'DepositAmount', 'PaidIn'])
  );
  const debitAmount = toNumber(
    field(record, ['DebitAmount', 'Debit', 'WithdrawalAmount', 'PaidOut'])
  );

  if (!transactionId && !transactionReference && !narration) return null;

  return {
    transactionId,
    transactionDate: toText(field(record, ['TransactionDate', 'Date', 'PostingDate'])),
    valueDate: toText(field(record, ['ValueDate'])),
    narration,
    transactionType: toText(field(record, ['TransactionType', 'Type'])),
    servicePoint: toText(field(record, ['ServicePoint', 'Channel'])),
    transactionReference,
    creditAmount,
    debitAmount,
    raw: record,
  };
}

export async function fetchCoopAccountTransactions(
  countOverride?: number
): Promise<CoopTransaction[]> {
  const config = getCoopPaymentsConfig();
  if (!config) {
    throw new Error(
      `Co-op Bank payment fetching is not configured (missing: ${getCoopPaymentsMissingConfig().join(
        ', '
      )}).`
    );
  }

  const token = await getCoopAccessToken(config);
  const count =
    countOverride && Number.isFinite(countOverride) && countOverride > 0
      ? Math.min(Math.floor(countOverride), 500)
      : config.transactionCount;
  const messageReference =
    `TXN${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      .toUpperCase()
      .slice(0, 27);

  const response = await fetch(config.transactionsUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      MessageReference: messageReference,
      AccountNumber: config.accountNumber,
      NoOfTransactions: count,
    }),
    cache: 'no-store',
  });

  const text = await response.text();
  let payload: JsonRecord = {};
  try {
    const parsed = JSON.parse(text) as unknown;
    payload = asRecord(parsed) ?? {};
  } catch {
    throw new Error(
      `Co-op Bank returned a non-JSON response (HTTP ${response.status}). Check the transaction API URL and credentials.`
    );
  }

  const fault = asRecord(field(payload, ['fault', 'error']));
  const messageCode = toText(field(payload, ['MessageCode', 'ResponseCode', 'StatusCode']));
  const messageDescription =
    toText(field(payload, ['MessageDescription', 'Message', 'ResponseDescription'])) ||
    (fault ? toText(field(fault, ['description', 'message', 'faultstring'])) : '');

  const transactionsRaw = findTransactionsArray(payload);
  const codeOk = ['', '0', '00', '000'].includes(messageCode);
  const hasAccountNumber = Boolean(
    toText(field(payload, ['AccountNumber', 'AccountNo', 'Account']))
  );

  if (!response.ok || (!codeOk && !transactionsRaw) || (!transactionsRaw && !hasAccountNumber)) {
    throw new Error(
      messageDescription ||
        `Co-op Bank could not fetch account transactions (HTTP ${response.status}).`
    );
  }

  return (transactionsRaw ?? [])
    .map(mapTransaction)
    .filter((transaction): transaction is CoopTransaction => transaction !== null);
}

export function normalizePaymentReference(value: string | null | undefined) {
  return (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function coopTransactionKey(transaction: CoopTransaction) {
  return (
    transaction.transactionId ||
    `${transaction.transactionReference}|${transaction.transactionDate}|${transaction.creditAmount}`
  );
}

function transactionSearchTexts(transaction: CoopTransaction) {
  const texts: string[] = [
    transaction.transactionReference,
    transaction.transactionId,
    transaction.narration,
    transaction.transactionType,
  ];

  for (const [key, value] of Object.entries(transaction.raw)) {
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    if (!/(ref|narr|desc|remark|detail|particular|transaction)/i.test(key)) continue;
    texts.push(String(value));
  }

  return texts.map(normalizePaymentReference).filter(Boolean);
}

export function findCoopTransactionForPayment(params: {
  reference: string | null | undefined;
  amount: number;
  transactions: CoopTransaction[];
  usedKeys?: Set<string>;
  /** Admission fee callbacks accept any credit that covers the fee. */
  allowOverpayment?: boolean;
}): CoopTransaction | null {
  const code = normalizePaymentReference(params.reference);
  if (code.length < 4) return null;

  const expected = Number(params.amount);
  if (!Number.isFinite(expected) || expected <= 0) return null;

  for (const transaction of params.transactions) {
    if (transaction.creditAmount <= 0) continue;
    const key = coopTransactionKey(transaction);
    if (params.usedKeys?.has(key)) continue;

    const amountMatches = params.allowOverpayment
      ? transaction.creditAmount + 0.5 >= expected
      : Math.abs(transaction.creditAmount - expected) <= 0.5;
    if (!amountMatches) continue;

    const haystacks = transactionSearchTexts(transaction);
    if (haystacks.some((text) => text.includes(code))) return transaction;
  }

  return null;
}
