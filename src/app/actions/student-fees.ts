'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { getPaymentSettings } from '@/app/actions/system-settings';
import { getMyStudentRecord } from '@/app/actions/student-self';
import { getFeePayment } from '@/app/actions/fees';
import type { FeePayment } from '@/lib/types';
import { isRestrictedStudentStatus } from '@/lib/student-deregistration-fees';
import { notifyApprovers } from '@/lib/approval-notifications';
import { logAudit } from '@/lib/audit-logger';
import { isCoopPaymentsConfigured } from '@/lib/coop-payments';
import { reconcileCoopPayments } from '@/lib/coop-reconciliation';
import { splitFeeInvoices } from '@/lib/fee-money';

export async function getMyFeesPageData() {
  const student = await getMyStudentRecord();
  if (!student) return null;

  console.log('[getMyFeesPageData] Student ID:', student.id);
  console.log('[getMyFeesPageData] Student email:', student.email);
  console.log('[getMyFeesPageData] Student profile_id:', student.profile_id);

  const supabase = await createClient();
  const [paymentSettings, feesRes] = await Promise.all([
    getPaymentSettings(),
    supabase
      .from('fee_payments')
      .select(
        '*, term:academic_terms(name), items:fee_payment_items(*, course:courses(code, name)), submissions:fee_payment_submissions(*)'
      )
      .eq('student_id', student.id)
      .order('created_at', { ascending: false }),
  ]);

  console.log('[getMyFeesPageData] Fees query error:', feesRes.error);
  console.log('[getMyFeesPageData] Fees count:', feesRes.data?.length || 0);

  let fees = (feesRes.data ?? []) as FeePayment[];

  if (feesRes.error) {
    const fallback = await supabase
      .from('fee_payments')
      .select('*, term:academic_terms(name), items:fee_payment_items(*, course:courses(code, name))')
      .eq('student_id', student.id)
      .order('created_at', { ascending: false });

    if (fallback.error) throw new Error(fallback.error.message);
    fees = (fallback.data ?? []) as FeePayment[];
  }

  // Admission/application fees are paid separately from tuition, so keep them
  // out of tuition totals and outstanding balances.
  const { tuitionFees, admissionFees } = splitFeeInvoices(fees);

  // `fee.amount` is already net of discounts and of deregistered units, so the
  // student portal, the staff fees page and the reports all agree.
  const totalBilled = tuitionFees.reduce((sum, fee) => sum + Number(fee.amount ?? 0), 0);
  const totalPaid = tuitionFees.reduce((sum, fee) => sum + Number(fee.amount_paid ?? 0), 0);
  // Net the student's invoices as a whole (reports do the same) so a credit on
  // one invoice offsets a balance on another instead of being double counted.
  const totalDue = Math.max(0, totalBilled - totalPaid);
  const admissionFeePaid = admissionFees.reduce(
    (sum, fee) => sum + Number(fee.amount_paid ?? 0),
    0
  );

  return {
    student,
    paymentSettings,
    fees: tuitionFees,
    admissionFees,
    totalDue,
    totalPaid,
    totalBilled,
    admissionFeePaid,
  };
}

export async function submitMyFeePayment(
  feePaymentId: string,
  amount: number,
  paymentMethod: string,
  referenceNumber: string
) {
  const student = await getMyStudentRecord();
  if (!student) return { error: 'Student record not found.' };
  // Provisional admissions (offer letter issued, no unit-fee payment recorded
  // yet) must be able to pay; only withdrawn/suspended students are blocked.
  if (isRestrictedStudentStatus(student.status) && !student.provisional) {
    return {
      error:
        'Your student account is not active. Contact the college administration about your fees.',
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('submit_student_fee_payment', {
    p_fee_payment_id: feePaymentId,
    p_amount: amount,
    p_payment_method: paymentMethod,
    p_reference_number: referenceNumber,
  });

  if (error) {
    if (error.message.includes('submit_student_fee_payment')) {
      return {
        error: 'Payment system is not set up yet. Ask admin to run migrations 009 and 011 in Supabase.',
      };
    }
    return { error: error.message };
  }

  const result = data as {
    error?: string;
    success?: boolean;
    submission_id?: string;
    amount_paid?: number;
    pending_amount?: number;
    balance?: number;
    status?: string;
  };

  if (result?.error) return { error: result.error };
  if (!result?.success) return { error: 'Payment could not be recorded.' };

  // Log payment submission for approval
  await logAudit({
    action: 'submit',
    module: 'fees',
    entityType: 'fee_payment_submission',
    entityId: result.submission_id,
    entityName: `${student.first_name} ${student.last_name} - ${amount}`,
    details: `Student submitted fee payment for approval: ${amount} via ${paymentMethod}, Reference: ${referenceNumber}`,
    newValue: { amount, payment_method: paymentMethod, reference_number: referenceNumber, status: 'pending' },
    actorType: 'STUDENT',
  });

  // Try to verify the payment immediately against the Co-op Bank transaction
  // feed. If the credit is not visible yet the submission stays pending and
  // the dashboard/cron fetch will approve it later.
  let autoApproved = false;
  let autoReceiptNumber: string | null = null;
  let autoApprovalError: string | null = null;

  if (isCoopPaymentsConfigured()) {
    try {
      const sync = await reconcileCoopPayments({ references: [referenceNumber] });
      if (sync.error) autoApprovalError = sync.error;
      const match = sync.approvals.find(
        (approval) =>
          approval.kind === 'fee' &&
          result.submission_id &&
          approval.id === result.submission_id
      );
      if (match) {
        autoApproved = true;
        autoReceiptNumber = match.receiptNumber ?? null;
      }
    } catch (error) {
      console.error('Automatic Co-op payment verification failed:', error);
      autoApprovalError =
        error instanceof Error ? error.message : 'Automatic verification failed.';
    }
  }

  // Alert approvers on WhatsApp and email only when manual verification is
  // still needed.
  const currentDate = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  let approvalNotify: Awaited<ReturnType<typeof notifyApprovers>> | null = null;
  if (!autoApproved) {
    approvalNotify = await notifyApprovers({
      kind: 'fee_payment',
      title: 'Fee payment awaiting approval',
      summary: `${student.first_name} ${student.last_name} submitted a fee payment for approval.`,
      details: [
        { label: 'Student', value: `${student.first_name} ${student.last_name}` },
        { label: 'Admission No', value: student.student_number || 'N/A' },
        { label: 'Amount', value: `KES ${Number(amount).toLocaleString('en-KE')}` },
        { label: 'Payment Method', value: paymentMethod },
        { label: 'Reference', value: referenceNumber },
        { label: 'Date', value: currentDate },
      ],
      linkPath: `/dashboard/fees?submission=${result.submission_id}`,
      paymentId: feePaymentId,
      studentId: student.id,
    });
  }

  revalidatePath('/student/fees');
  revalidatePath('/student');
  revalidatePath('/dashboard/fees');

  return {
    success: true,
    submissionId: result.submission_id as string | undefined,
    pendingAmount: result.pending_amount,
    balance: result.balance,
    status: result.status,
    autoApproved,
    autoReceiptNumber,
    autoApprovalError,
    whatsappNotified: approvalNotify?.whatsapp.success ?? false,
    whatsappError: approvalNotify?.whatsapp.error,
    emailNotified: approvalNotify?.email.success ?? false,
    emailError: approvalNotify?.email.error,
  };
}

export async function getMyFeePaymentSubmission(submissionId: string) {
  const student = await getMyStudentRecord();
  if (!student) return null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('fee_payment_submissions')
    .select(
      '*, fee_payment:fee_payments(*, term:academic_terms(name), items:fee_payment_items(*, course:courses(code, name)))'
    )
    .eq('id', submissionId)
    .single();

  if (error || !data) return null;
  if (data.student_id !== student.id) return null;

  return {
    submission: data,
    fee: data.fee_payment as FeePayment,
    student,
  };
}

export async function getMyFeePayment(feePaymentId: string) {
  const student = await getMyStudentRecord();
  if (!student) return null;

  let fee;
  try {
    fee = await getFeePayment(feePaymentId);
  } catch {
    return null;
  }

  if (fee.student_id !== student.id) return null;
  return { fee, student };
}
