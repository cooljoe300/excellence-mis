'use server';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const STAFF_ROLES = ['superadmin', 'admin', 'staff', 'teacher'];

export interface PendingApprovalQueue {
  id: string;
  title: string;
  description: string;
  count: number;
  route: string;
}

export interface PendingApprovalSummary {
  total: number;
  queues: PendingApprovalQueue[];
  /** Changes whenever the set of pending approvals changes, e.g. "fee-payments:2|deregistrations:1". */
  signature: string;
}

const EMPTY_SUMMARY: PendingApprovalSummary = {
  total: 0,
  queues: [],
  signature: '',
};

/**
 * Single source of truth for every queue that needs a human approval.
 * Add new approval queues here so every surface (popups, badges) picks them up.
 */
export async function getPendingApprovalSummary(): Promise<PendingApprovalSummary> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await (supabase.auth as any).getUser();

  if (!user) return EMPTY_SUMMARY;

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  if (!profile || !STAFF_ROLES.includes(profile.role)) {
    return EMPTY_SUMMARY;
  }

  const admin = createAdminClient();

  const [feeSubmissions, deregistrationRequests, pendingAdmissionPayments, retakeApplications, portalRetakeRequests] =
    await Promise.all([
      admin
        .from('fee_payment_submissions')
        .select('amount', { count: 'exact' })
        .eq('status', 'pending'),
      admin
        .from('student_deregistration_requests')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending'),
      admin
        .from('admission_application_payments')
        .select('*', { count: 'exact', head: true })
        .eq('method', 'manual')
        .eq('status', 'pending'),
      (async () => {
        const primary = await admin
          .from('admission_applications')
          .select('*', { count: 'exact', head: true })
          .eq('applicant_type', 'retake')
          .eq('retake_review_status', 'pending')
          .not('status', 'in', '(admitted,rejected,withdrawn)');

        if (!primary.error) return primary;
        if (primary.error.code !== '42703' && !primary.error.message.includes('retake_review_status')) {
          return primary;
        }

        // Databases that have not applied migration 083 yet: legacy retake
        // applications awaiting review have no retake_review_status column.
        return admin
          .from('admission_applications')
          .select('*', { count: 'exact', head: true })
          .eq('applicant_type', 'retake')
          .not('status', 'in', '(admitted,rejected,withdrawn)');
      })(),
      admin
        .from('student_retake_requests')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending'),
    ]);

  const queues: PendingApprovalQueue[] = [];

  const feeCount = feeSubmissions.error ? 0 : feeSubmissions.count ?? 0;
  if (feeCount > 0) {
    const totalAmount =
      feeSubmissions.data?.reduce((sum, row: any) => sum + Number(row.amount || 0), 0) ?? 0;
    queues.push({
      id: 'fee-payments',
      title: 'Fee payment approvals',
      description:
        totalAmount > 0
          ? `${feeCount} payment${feeCount === 1 ? '' : 's'} waiting — KES ${totalAmount.toLocaleString()}`
          : `${feeCount} payment${feeCount === 1 ? '' : 's'} waiting for approval`,
      count: feeCount,
      route: '/dashboard/fees',
    });
  }

  const admissionPaymentCount =
    pendingAdmissionPayments.error ? 0 : pendingAdmissionPayments.count ?? 0;
  if (admissionPaymentCount > 0) {
    queues.push({
      id: 'admission-payments',
      title: 'Admission payment approvals',
      description: `${admissionPaymentCount} M-Pesa transaction${admissionPaymentCount === 1 ? '' : 's'} awaiting confirmation`,
      count: admissionPaymentCount,
      route: '/dashboard/admissions',
    });
  }

  const retakeApplicationCount = retakeApplications.error ? 0 : retakeApplications.count ?? 0;
  if (retakeApplicationCount > 0) {
    queues.push({
      id: 'retake-applications',
      title: 'Retake application review',
      description: `${retakeApplicationCount} retake application${retakeApplicationCount === 1 ? '' : 's'} awaiting result slip verification`,
      count: retakeApplicationCount,
      route: '/dashboard/admissions',
    });
  }

  const portalRetakeCount = portalRetakeRequests.error ? 0 : portalRetakeRequests.count ?? 0;
  if (portalRetakeCount > 0) {
    queues.push({
      id: 'portal-retakes',
      title: 'Portal retake result slips',
      description: `${portalRetakeCount} retake unit request${portalRetakeCount === 1 ? '' : 's'} awaiting result slip review`,
      count: portalRetakeCount,
      route: '/dashboard/admissions',
    });
  }

  const deregCount = deregistrationRequests.error ? 0 : deregistrationRequests.count ?? 0;
  if (deregCount > 0) {
    queues.push({
      id: 'deregistrations',
      title: 'Deregistration requests',
      description: `${deregCount} request${deregCount === 1 ? '' : 's'} awaiting review`,
      count: deregCount,
      route: '/dashboard/enrollments',
    });
  }

  const total = queues.reduce((sum, queue) => sum + queue.count, 0);
  const signature = queues.map((queue) => `${queue.id}:${queue.count}`).join('|');

  return { total, queues, signature };
}
