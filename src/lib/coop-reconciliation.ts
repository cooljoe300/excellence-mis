import { createAdminClient } from '@/lib/supabase/admin';
import { ADMISSION_FEE, finalizeAdmission } from '@/lib/admissions';
import { logAudit } from '@/lib/audit-logger';
import {
  coopTransactionKey,
  fetchCoopAccountTransactions,
  findCoopTransactionForPayment,
  getCoopPaymentsConfig,
  getCoopPaymentsMissingConfig,
  normalizePaymentReference,
  type CoopTransaction,
} from '@/lib/coop-payments';

type AdminClient = ReturnType<typeof createAdminClient>;

interface PendingFeeSubmission {
  id: string;
  fee_payment_id: string;
  student_id: string;
  amount: number;
  payment_method: string;
  reference_number: string;
  student?: {
    first_name?: string | null;
    last_name?: string | null;
    admission_number?: string | null;
    student_number?: string | null;
  } | null;
}

interface PendingAdmissionPayment {
  id: string;
  application_id: string;
  amount: number;
  claimed_reference: string | null;
  application?: {
    id?: string;
    application_number?: string | null;
    first_name?: string | null;
    last_name?: string | null;
  } | null;
}

export interface CoopAutoApproval {
  kind: 'fee' | 'admission';
  id: string;
  name: string;
  amount: number;
  reference: string;
  transactionReference: string;
  receiptNumber?: string | null;
  admissionNumber?: string | null;
}

export interface CoopReconcileResult {
  error?: string;
  transactionsFetched: number;
  creditTransactions: number;
  feeApproved: number;
  admissionApproved: number;
  approvals: CoopAutoApproval[];
  warnings: string[];
  fetchedAt: string;
  message: string;
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message ?? 'Unknown error');
  }
  return String(error ?? 'Unknown error');
}

function fullName(student?: { first_name?: string | null; last_name?: string | null } | null) {
  return [student?.first_name, student?.last_name].filter(Boolean).join(' ').trim() || 'Unknown student';
}

function transactionLabel(transaction: CoopTransaction) {
  return (
    transaction.transactionReference ||
    transaction.transactionId ||
    transaction.narration ||
    'Co-op Bank credit'
  );
}

async function fallbackApproveFeeSubmission(
  admin: AdminClient,
  submission: PendingFeeSubmission
): Promise<{ ok: boolean; receiptNumber?: string | null; error?: string }> {
  const { data: fee, error: feeError } = await admin
    .from('fee_payments')
    .select('*')
    .eq('id', submission.fee_payment_id)
    .maybeSingle();

  if (feeError) return { ok: false, error: feeError.message };
  if (!fee) return { ok: false, error: 'Fee record not found.' };

  const total = Number(fee.amount ?? 0);
  const newPaid = Number(fee.amount_paid ?? 0) + Number(submission.amount ?? 0);
  if (newPaid > total) {
    return { ok: false, error: 'Approved amount would exceed the invoice total.' };
  }

  const status = newPaid >= total ? 'paid' : newPaid > 0 ? 'partial' : 'pending';
  let receiptNumber: string | null = fee.receipt_number ?? null;

  if (status === 'paid' && !receiptNumber) {
    const year = new Date().getFullYear();
    const prefix = `EOC/RCP/${year}/`;
    const { data: last } = await admin
      .from('fee_payments')
      .select('receipt_number')
      .like('receipt_number', `${prefix}%`)
      .order('receipt_number', { ascending: false })
      .limit(1)
      .maybeSingle();
    let next = 1;
    if (last?.receipt_number) {
      const parsed = parseInt(String(last.receipt_number).split('/')[3] ?? '0', 10);
      if (Number.isFinite(parsed)) next = parsed + 1;
    }
    receiptNumber = `${prefix}${String(next).padStart(6, '0')}`;
  }

  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const { data: updatedFee, error: feeUpdateError } = await admin
    .from('fee_payments')
    .update({
      amount_paid: newPaid,
      status,
      payment_method: submission.payment_method,
      reference_number: submission.reference_number,
      paid_date: newPaid > 0 ? today : fee.paid_date,
      receipt_number: receiptNumber,
      receipt_date: status === 'paid' ? today : fee.receipt_date,
      invoice_date: fee.invoice_date ?? today,
      updated_at: now,
    })
    .eq('id', fee.id)
    .eq('amount_paid', Number(fee.amount_paid ?? 0))
    .eq('amount', total)
    .select('id')
    .maybeSingle();

  if (feeUpdateError) return { ok: false, error: feeUpdateError.message };
  if (!updatedFee) {
    return { ok: false, error: 'Fee record changed while approving this payment. Please try again.' };
  }

  const { data: updated, error: submissionError } = await admin
    .from('fee_payment_submissions')
    .update({
      status: 'approved',
      reviewed_at: now,
      reviewed_by: null,
    })
    .eq('id', submission.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();

  if (submissionError) return { ok: false, error: submissionError.message };
  if (!updated) {
    // Roll back the fee update if another process approved the submission.
    await admin
      .from('fee_payments')
      .update({
        amount_paid: fee.amount_paid,
        status: fee.status,
        payment_method: fee.payment_method,
        reference_number: fee.reference_number,
        paid_date: fee.paid_date,
        receipt_number: fee.receipt_number,
        receipt_date: fee.receipt_date,
        invoice_date: fee.invoice_date,
        updated_at: fee.updated_at,
      })
      .eq('id', fee.id)
      .eq('amount_paid', newPaid)
      .eq('updated_at', now);
    return { ok: false, error: 'This submission has already been processed.' };
  }

  return { ok: true, receiptNumber };
}

async function autoApproveFeeSubmission(
  admin: AdminClient,
  submission: PendingFeeSubmission
): Promise<{ ok: boolean; receiptNumber?: string | null; error?: string }> {
  const rpc = await admin.rpc('auto_approve_fee_payment_submission', {
    p_submission_id: submission.id,
  });

  if (!rpc.error) {
    const result = (rpc.data ?? {}) as {
      error?: string;
      success?: boolean;
      receipt_number?: string | null;
    };
    if (result.error) return { ok: false, error: result.error };
    if (!result.success) return { ok: false, error: 'Payment could not be approved.' };
    return { ok: true, receiptNumber: result.receipt_number ?? null };
  }

  const message = rpc.error.message || '';
  const missingFunction =
    rpc.error.code === 'PGRST202' ||
    /could not find the function|function .* does not exist/i.test(message);
  if (!missingFunction) return { ok: false, error: message };

  // Graceful fallback until migration 074 has been applied in Supabase.
  return fallbackApproveFeeSubmission(admin, submission);
}

export async function reconcileCoopPayments(options?: {
  references?: string[];
  limit?: number;
}): Promise<CoopReconcileResult> {
  const fetchedAt = new Date().toISOString();
  const empty = (
    partial: Partial<CoopReconcileResult> & { message: string }
  ): CoopReconcileResult => ({
    transactionsFetched: 0,
    creditTransactions: 0,
    feeApproved: 0,
    admissionApproved: 0,
    approvals: [],
    warnings: [],
    fetchedAt,
    ...partial,
  });

  if (!getCoopPaymentsConfig()) {
    return empty({
      error: `Co-op Bank payment fetching is not configured (missing: ${getCoopPaymentsMissingConfig().join(
        ', '
      )}).`,
      message: 'Co-op Bank payment fetching is not configured.',
    });
  }

  const admin = createAdminClient();
  const [{ data: submissionsData, error: submissionsError }, { data: admissionsData, error: admissionsError }] =
    await Promise.all([
      admin
        .from('fee_payment_submissions')
        .select(
          'id, fee_payment_id, student_id, amount, payment_method, reference_number, ' +
            'student:students(first_name, last_name, admission_number, student_number)'
        )
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
        .limit(300),
      admin
        .from('admission_application_payments')
        .select(
          'id, application_id, amount, claimed_reference, ' +
            'application:admission_applications(id, application_number, first_name, last_name)'
        )
        .eq('method', 'manual')
        .eq('status', 'pending')
        .not('claimed_reference', 'is', null)
        .order('created_at', { ascending: true })
        .limit(200),
    ]);

  if (submissionsError) {
    return empty({
      error: `Could not load pending fee payments: ${submissionsError.message}`,
      message: 'Could not load pending fee payments.',
    });
  }
  if (admissionsError) {
    return empty({
      error: `Could not load pending admission payments: ${admissionsError.message}`,
      message: 'Could not load pending admission payments.',
    });
  }

  const referenceFilter =
    options?.references && options.references.length > 0
      ? new Set(
          options.references.map((reference) => normalizePaymentReference(reference)).filter(Boolean)
        )
      : null;

  const submissions = ((submissionsData ?? []) as unknown as PendingFeeSubmission[]).filter(
    (submission) =>
      !referenceFilter ||
      referenceFilter.has(normalizePaymentReference(submission.reference_number))
  );
  const admissionPayments = ((admissionsData ?? []) as unknown as PendingAdmissionPayment[]).filter(
    (payment) =>
      !referenceFilter || referenceFilter.has(normalizePaymentReference(payment.claimed_reference))
  );

  if (submissions.length === 0 && admissionPayments.length === 0) {
    return empty({
      message: 'No pending payments to verify right now.',
    });
  }

  let transactions: CoopTransaction[];
  try {
    transactions = await fetchCoopAccountTransactions(options?.limit);
  } catch (error) {
    const message = errorMessage(error);
    return empty({
      error: message,
      message: 'Could not fetch transactions from Co-op Bank.',
    });
  }

  const credits = transactions.filter((transaction) => transaction.creditAmount > 0);
  const usedKeys = new Set<string>();
  const approvals: CoopAutoApproval[] = [];
  const warnings: string[] = [];
  let feeApproved = 0;
  let admissionApproved = 0;

  for (const submission of submissions) {
    const transaction = findCoopTransactionForPayment({
      reference: submission.reference_number,
      amount: Number(submission.amount ?? 0),
      transactions: credits,
      usedKeys,
    });
    if (!transaction) continue;

    const result = await autoApproveFeeSubmission(admin, submission);
    if (!result.ok) {
      if (result.error && !/already been processed/i.test(result.error)) {
        warnings.push(
          `Fee payment ${submission.reference_number}: ${result.error}`
        );
      }
      continue;
    }

    usedKeys.add(coopTransactionKey(transaction));
    feeApproved += 1;
    const studentName = fullName(submission.student);
    const label = transactionLabel(transaction);
    approvals.push({
      kind: 'fee',
      id: submission.id,
      name: studentName,
      amount: Number(submission.amount ?? 0),
      reference: submission.reference_number,
      transactionReference: label,
      receiptNumber: result.receiptNumber ?? null,
    });

    await logAudit({
      action: 'approve',
      module: 'fees',
      entityType: 'fee_payment_submission',
      entityId: submission.id,
      entityName: `${studentName} - ${submission.amount}`,
      details: `Auto-approved from Co-op Bank transaction ${label} (ref ${submission.reference_number})`,
      previousValue: { status: 'pending' },
      newValue: {
        status: 'approved',
        receipt_number: result.receiptNumber ?? null,
        transaction_reference: label,
      },
      actorType: 'SYSTEM',
    });
  }

  for (const payment of admissionPayments) {
    if (!payment.claimed_reference) continue;
    const expectedAmount = Number(payment.amount ?? ADMISSION_FEE) || ADMISSION_FEE;
    const transaction = findCoopTransactionForPayment({
      reference: payment.claimed_reference,
      amount: expectedAmount,
      transactions: credits,
      usedKeys,
      allowOverpayment: true,
    });
    if (!transaction) continue;

    const now = new Date().toISOString();
    const label = transactionLabel(transaction);
    const { data: updatedPayment, error: updateError } = await admin
      .from('admission_application_payments')
      .update({
        status: 'completed',
        result_code: 0,
        result_desc: `Auto-verified from Co-op Bank transaction ${label}`.slice(0, 240),
        mpesa_receipt_number: payment.claimed_reference,
        verified_by: null,
        verified_at: now,
        updated_at: now,
        raw_callback: {
          source: 'coop_bank_account_transactions',
          transaction: transaction.raw,
        },
      })
      .eq('id', payment.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (updateError) {
      warnings.push(`Admission payment ${payment.claimed_reference}: ${updateError.message}`);
      continue;
    }
    if (!updatedPayment) continue;

    const finalized = await finalizeAdmission(payment.application_id);
    if (finalized.error) {
      warnings.push(
        `Admission payment ${payment.claimed_reference}: ${finalized.error}`
      );
    }

    usedKeys.add(coopTransactionKey(transaction));
    admissionApproved += 1;
    const applicant = payment.application;
    const applicantName =
      [applicant?.first_name, applicant?.last_name].filter(Boolean).join(' ').trim() ||
      applicant?.application_number ||
      'Applicant';
    approvals.push({
      kind: 'admission',
      id: payment.id,
      name: applicantName,
      amount: expectedAmount,
      reference: payment.claimed_reference,
      transactionReference: label,
      admissionNumber: finalized.admissionNumber ?? null,
    });

    await logAudit({
      action: 'approve',
      module: 'admissions',
      entityType: 'admission_application_payment',
      entityId: payment.id,
      entityName: `${applicantName} - ${payment.claimed_reference}`,
      details: `Auto-verified admission payment from Co-op Bank transaction ${label}`,
      previousValue: { status: 'pending' },
      newValue: {
        status: 'completed',
        receipt_number: payment.claimed_reference,
        transaction_reference: label,
      },
      actorType: 'SYSTEM',
    });
  }

  const totalApproved = feeApproved + admissionApproved;
  const message =
    totalApproved > 0
      ? `Fetched ${transactions.length} Co-op transaction${
          transactions.length === 1 ? '' : 's'
        } and automatically approved ${feeApproved} fee payment${
          feeApproved === 1 ? '' : 's'
        } and ${admissionApproved} admission payment${admissionApproved === 1 ? '' : 's'}.`
      : `Fetched ${transactions.length} Co-op transaction${
          transactions.length === 1 ? '' : 's'
        }; no pending payments matched yet.`;

  return {
    transactionsFetched: transactions.length,
    creditTransactions: credits.length,
    feeApproved,
    admissionApproved,
    approvals,
    warnings,
    fetchedAt,
    message,
  };
}
