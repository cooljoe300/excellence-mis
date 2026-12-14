'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUserRole } from '@/lib/auth';
import {
  reconcileCoopPayments,
  type CoopReconcileResult,
} from '@/lib/coop-reconciliation';

/**
 * Fetch recent Co-op Bank account transactions and automatically approve any
 * pending fee / admission payments whose reference and amount match the bank
 * feed. Staff trigger this from the approvals queues; reconciled results are
 * revalidated so both dashboards update immediately.
 */
export async function fetchAndAutoApproveCoopPayments(
  references?: string[]
): Promise<CoopReconcileResult> {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin' && role !== 'staff') {
    return {
      error: 'You do not have permission to fetch bank payments.',
      transactionsFetched: 0,
      creditTransactions: 0,
      feeApproved: 0,
      admissionApproved: 0,
      approvals: [],
      warnings: [],
      fetchedAt: new Date().toISOString(),
      message: 'You do not have permission to fetch bank payments.',
    };
  }

  const result = await reconcileCoopPayments({ references });

  if (result.feeApproved > 0 || result.admissionApproved > 0) {
    revalidatePath('/dashboard/fees');
    revalidatePath('/dashboard/admissions');
    revalidatePath('/student/fees');
    revalidatePath('/student');
  }

  return result;
}
