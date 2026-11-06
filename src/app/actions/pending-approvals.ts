'use server';

import { createClient } from '@/lib/supabase/server';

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

  const [feeSubmissions, deregistrationRequests] = await Promise.all([
    supabase
      .from('fee_payment_submissions')
      .select('amount', { count: 'exact' })
      .eq('status', 'pending'),
    supabase
      .from('student_deregistration_requests')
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
