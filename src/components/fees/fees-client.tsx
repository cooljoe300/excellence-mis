'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { PageHeader, DataTable } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import Select from '@/components/ui/select';
import { Modal } from '@/components/ui/modal';
import { Alert } from '@/components/ui/alert';
import { useToast } from '@/components/ui/toast';
import { FeeDiscountModal } from '@/components/fees/fee-discount-modal';
import { createFeePayment, approveFeePaymentSubmission, markFeeAsPaid, rejectFeePaymentSubmission } from '@/app/actions/fees';
import { CoopSyncButton } from '@/components/payments/coop-sync-button';
import { feeDisplayDescription, isAdmissionFeeInvoice, splitFeeInvoices } from '@/lib/fee-money';
import type { AcademicTerm, FeePayment, FeePaymentSubmission, Student } from '@/lib/types';
import {
  formatCurrency,
  formatDate,
  getFeeBalance,
  getStudentFeeDisplayStatus,
  getOriginalFeeAmount,
  getDiscountAmount,
  cn,
} from '@/lib/utils';
import { CheckCircle2, XCircle, MessageCircle, Bell, Percent, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';

type PendingApproval = {
  submission: FeePaymentSubmission;
  fee: FeePayment;
  student: Student;
};

type SortKey =
  | 'admission'
  | 'student'
  | 'intakes'
  | 'admissionFee'
  | 'description'
  | 'amount'
  | 'paid'
  | 'balance'
  | 'status'
  | 'paymentRef';

function FeeFormModal({
  students,
  terms,
  onClose,
}: {
  students: Student[];
  terms: AcademicTerm[];
  onClose: () => void;
}) {
  const router = useRouter();
  const { success } = useToast();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    const result = await createFeePayment(new FormData(e.currentTarget));
    if (result.error) {
      setError(result.error);
      setLoading(false);
      return;
    }
    success('Fee payment recorded successfully');
    router.refresh();
    onClose();
  }

  return (
    <Modal open onClose={onClose} title="Record Fee Payment" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
          <Select
            name="student_id"
            label="Student"
            options={[
              { value: '', label: 'Select student' },
              ...students.map((s) => ({
                value: s.id,
                label: `${s.student_number} — ${s.first_name} ${s.last_name}`,
              })),
            ]}
            required
          />
          <Select
            name="term_id"
            label="Academic term"
            options={[
              { value: '', label: 'No term' },
              ...terms.map((t) => ({ value: t.id, label: t.name })),
            ]}
          />
          <div className="grid grid-cols-2 gap-4">
            <Input name="amount" label="Amount (KES)" type="number" step="0.01" required />
            <Input name="amount_paid" label="Amount paid (KES)" type="number" step="0.01" defaultValue="0" />
          </div>
          <Input name="due_date" label="Due date" type="date" />
          <Input name="payment_method" label="Payment method" placeholder="M-Pesa, Bank, Cash" />
          <Input name="reference_number" label="Reference number" />
          <Input name="description" label="Description" placeholder="Tuition fee - Term 1" />
          {error && <Alert variant="error">{error}</Alert>}
          <div className="flex flex-col-reverse sm:flex-row gap-2 justify-end pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={loading}>{loading ? 'Saving...' : 'Record'}</Button>
          </div>
        </form>
    </Modal>
  );
}

function MarkAsPaidModal({
  fee,
  onClose,
}: {
  fee: FeePayment;
  onClose: () => void;
}) {
  const router = useRouter();
  const { success } = useToast();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError('');
    
    const result = await markFeeAsPaid(fee.id, new FormData(e.currentTarget));
    if (result.error) {
      setError(result.error);
      setLoading(false);
      return;
    }
    success('Fee payment marked as paid successfully');
    router.refresh();
    onClose();
  }

  const student = fee.student as Student;
  const balance = getFeeBalance(fee);

  return (
    <Modal open onClose={onClose} title="Mark Fee as Paid" size="md">
      <div className="mb-4 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4">
        <div className="flex justify-between">
          <span className="text-sm text-slate-600">Student:</span>
          <span className="text-sm font-medium text-slate-900">
            {student?.first_name} {student?.last_name}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-sm text-slate-600">Admission Number:</span>
          <span className="text-sm font-mono text-slate-900">{student?.admission_number || '—'}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-sm text-slate-600">Total Amount:</span>
          <span className="text-sm font-semibold text-slate-900">{formatCurrency(fee.amount)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-sm text-slate-600">Current Status:</span>
          <Badge status={fee.status}>{fee.status}</Badge>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input 
          name="amount_paid" 
          label="Amount Received Now (KES)" 
          type="number" 
          step="0.01" 
          min="0.01"
          max={balance > 0 ? balance : undefined}
          defaultValue={balance > 0 ? balance : fee.amount}
          required
        />
        <Select
          name="payment_method"
          label="Payment method"
          options={[
            { value: '', label: 'Select method' },
            { value: 'M-Pesa', label: 'M-Pesa' },
            { value: 'Bank', label: 'Bank' },
            { value: 'Cash', label: 'Cash' },
            { value: 'Card', label: 'Card' },
            { value: 'Other', label: 'Other' },
          ]}
          defaultValue={fee.payment_method || ''}
        />
        <Input name="reference_number" label="Reference number / Receipt number" defaultValue={fee.reference_number || ''} />
        <Input name="payment_date" label="Payment date" type="date" defaultValue={new Date().toISOString().split('T')[0]} />
        <Input name="notes" label="Notes (optional)" placeholder="Additional details about this payment" />
        {error && <Alert variant="error">{error}</Alert>}
        <div className="flex flex-col-reverse sm:flex-row gap-2 justify-end pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Processing...' : 'Confirm Payment'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function RejectModal({
  isOpen,
  onClose,
  onConfirm,
  loading,
  rejectionReason,
  onReasonChange,
}: {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading: boolean;
  rejectionReason: string;
  onReasonChange: (reason: string) => void;
}) {
  return (
    <Modal open={isOpen} onClose={onClose} title="Reject Payment" size="md">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Please provide a reason for rejecting this payment. This will be communicated to the student.
        </p>
        <textarea
          value={rejectionReason}
          onChange={(e) => onReasonChange(e.target.value)}
          placeholder="e.g., Transaction reference could not be verified"
          className="w-full rounded-lg border border-slate-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          rows={3}
          required
        />
        <div className="flex flex-col-reverse sm:flex-row gap-2 justify-end pt-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={loading || !rejectionReason.trim()} variant="danger">
            {loading ? 'Rejecting...' : 'Reject Payment'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function FeesClient({
  fees,
  students,
  terms,
  pendingApprovals,
  approvalSetup,
  initialStudentId,
  coopConfigured = false,
}: {
  fees: FeePayment[];
  students: Student[];
  terms: AcademicTerm[];
  pendingApprovals: PendingApproval[];
  approvalSetup: { ready: boolean; message?: string };
  initialStudentId?: string;
  coopConfigured?: boolean;
}) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [studentFilter, setStudentFilter] = useState(initialStudentId ?? '');
  const [markAsPaidFee, setMarkAsPaidFee] = useState<FeePayment | null>(null);
  const [discountFee, setDiscountFee] = useState<FeePayment | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [approveSuccess, setApproveSuccess] = useState<string | null>(null);
  const [whatsappStatus, setWhatsappStatus] = useState<{ notified: boolean; error?: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [programmeFilter, setProgrammeFilter] = useState('');
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [perPage, setPerPage] = useState<number | 'all'>(10);
  const [page, setPage] = useState(1);

  const { tuitionFees, admissionFees } = splitFeeInvoices(fees);
  const totalOutstanding = tuitionFees.reduce((sum, f) => sum + getFeeBalance(f), 0);
  const tuitionPaid = tuitionFees.reduce((sum, f) => sum + Number(f.amount_paid ?? 0), 0);
  const admissionFeesPaid = admissionFees.reduce(
    (sum, f) => sum + Number(f.amount_paid ?? 0),
    0
  );
  const totalPaid = tuitionPaid + admissionFeesPaid;
  const pendingCount = pendingApprovals.length;

  const pendingByFeeId = new Map<string, PendingApproval[]>();
  for (const item of pendingApprovals) {
    const feeId = item.submission.fee_payment_id;
    const list = pendingByFeeId.get(feeId) ?? [];
    list.push(item);
    pendingByFeeId.set(feeId, list);
  }

  // Admission fees are shown in their own column, aggregated per student
  // (deposit receipts never replace the tuition invoice rows).
  const admissionFeeByStudent = new Map<
    string,
    { billed: number; paid: number; receiptFee: FeePayment | null }
  >();
  for (const fee of admissionFees) {
    const current = admissionFeeByStudent.get(fee.student_id) ?? {
      billed: 0,
      paid: 0,
      receiptFee: null as FeePayment | null,
    };
    current.billed += Number(fee.amount ?? 0);
    current.paid += Number(fee.amount_paid ?? 0);
    if (Number(fee.amount_paid ?? 0) > 0) current.receiptFee = fee;
    admissionFeeByStudent.set(fee.student_id, current);
  }

  // Normally every student with an admission fee has a tuition invoice, so the
  // admission fee only appears in the column. Keep admission-only applicants
  // visible as their own row so their receipt is not lost.
  const tuitionStudentIds = new Set(tuitionFees.map((fee) => fee.student_id));
  const admissionOnlyFees = admissionFees.filter(
    (fee) => !tuitionStudentIds.has(fee.student_id)
  );
  const tableFees = [...tuitionFees, ...admissionOnlyFees];

  function getSortValue(fee: FeePayment, key: SortKey): string | number {
    const student = fee.student as Student | undefined;
    switch (key) {
      case 'admission':
        return student?.admission_number ?? '';
      case 'student':
        return `${student?.first_name ?? ''} ${student?.last_name ?? ''}`;
      case 'intakes': {
        const intakes = (student as any)?.intakes;
        return Array.isArray(intakes) && intakes.length > 0
          ? intakes.map((i: any) => i.name).join(', ')
          : '';
      }
      case 'admissionFee':
        return admissionFeeByStudent.get(fee.student_id)?.paid ?? 0;
      case 'description':
        return fee.description ?? '';
      case 'amount':
        return Number(fee.amount);
      case 'paid':
        return Number(fee.amount_paid ?? 0);
      case 'balance':
        return getFeeBalance(fee);
      case 'status': {
        const pending = (pendingByFeeId.get(fee.id) ?? []).reduce(
          (sum, { submission }) => sum + Number(submission.amount),
          0
        );
        return pending > 0 ? 'pending approval' : getStudentFeeDisplayStatus(fee);
      }
      case 'paymentRef': {
        const subs = (fee.submissions ?? []) as FeePaymentSubmission[];
        return fee.reference_number ?? subs[0]?.reference_number ?? '';
      }
    }
  }

  const query = searchQuery.trim().toLowerCase();
  const programmeOptions = [
    ...new Map(
      fees
        .map((fee) => (fee.student as Student | undefined)?.program)
        .filter((p): p is NonNullable<typeof p> => !!p)
        .map((p) => [p.id, p.name] as [string, string])
    ).entries(),
  ]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, name]) => ({ value: id, label: name }));

  const filteredFees = tableFees.filter((fee) => {
    if (studentFilter && fee.student_id !== studentFilter) return false;
    if (programmeFilter && (fee.student as Student | undefined)?.program?.id !== programmeFilter) {
      return false;
    }
    if (!query) return true;
    const student = fee.student as Student | undefined;
    const name = `${student?.first_name ?? ''} ${student?.last_name ?? ''}`.toLowerCase();
    const admission = (student?.admission_number ?? '').toLowerCase();
    return name.includes(query) || admission.includes(query);
  });

  const filteredStudent = studentFilter
    ? ((fees.find((fee) => fee.student_id === studentFilter)?.student as Student | undefined) ??
      students.find((student) => student.id === studentFilter))
    : undefined;

  const sortedFees = sortKey
    ? [...filteredFees].sort((a, b) => {
        const av = getSortValue(a, sortKey);
        const bv = getSortValue(b, sortKey);
        const cmp =
          typeof av === 'number' && typeof bv === 'number'
            ? av - bv
            : String(av).toLowerCase().localeCompare(String(bv).toLowerCase());
        return sortDir === 'asc' ? cmp : -cmp;
      })
    : filteredFees;

  const effectivePageSize = perPage === 'all' ? Math.max(sortedFees.length, 1) : perPage;
  const totalPages = Math.max(1, Math.ceil(sortedFees.length / effectivePageSize));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * effectivePageSize;
  const endIndex =
    perPage === 'all' ? sortedFees.length : Math.min(startIndex + perPage, sortedFees.length);
  const pagedFees = sortedFees.slice(startIndex, endIndex);

  function SortableTh({ label, sortId, className }: { label: string; sortId: SortKey; className?: string }) {
    const active = sortKey === sortId;
    return (
      <th className={`whitespace-nowrap px-2 py-2 text-left font-medium text-slate-500 ${className ?? ''}`}>
        <button
          type="button"
          onClick={() => {
            if (active) {
              setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
            } else {
              setSortKey(sortId);
              setSortDir('asc');
            }
            setPage(1);
          }}
          className={`inline-flex items-center gap-1 ${active ? 'text-slate-900' : 'hover:text-slate-700'}`}
        >
          {label}
          {active ? (
            sortDir === 'asc' ? (
              <ArrowUp className="h-3.5 w-3.5" />
            ) : (
              <ArrowDown className="h-3.5 w-3.5" />
            )
          ) : (
            <ArrowUpDown className="h-3.5 w-3.5 opacity-40" />
          )}
        </button>
      </th>
    );
  }

  async function handleApprove(submissionId: string) {
    setApprovingId(submissionId);
    setApproveError(null);
    setApproveSuccess(null);
    setWhatsappStatus(null);
    const result = await approveFeePaymentSubmission(submissionId);
    if (result.error) {
      setApproveError(result.error);
      setApprovingId(null);
      return;
    }
    setApprovingId(null);
    setApproveSuccess('Payment approved successfully.');
    setWhatsappStatus({
      notified: result.whatsappNotified || false,
      error: result.whatsappError || undefined,
    });
    router.refresh();
  }

  function handleRejectClick(submissionId: string) {
    setRejectingId(submissionId);
    setRejectionReason('');
    setShowRejectModal(true);
  }

  async function handleRejectConfirm() {
    if (!rejectingId || !rejectionReason.trim()) {
      setApproveError('Please provide a rejection reason.');
      return;
    }
    
    setApproveError(null);
    const result = await rejectFeePaymentSubmission(rejectingId, rejectionReason);
    if (result.error) {
      setApproveError(result.error);
      return;
    }
    
    setRejectingId(null);
    setShowRejectModal(false);
    setRejectionReason('');
    setWhatsappStatus({
      notified: result.whatsappNotified || false,
      error: result.whatsappError || undefined,
    });
    setApproveSuccess('Payment rejected successfully.');
    router.refresh();
  }

  return (
    <div>
      <PageHeader
        title="Fees & Payments"
        description={`Tuition collected: ${formatCurrency(tuitionPaid)} · Admission fees: ${formatCurrency(admissionFeesPaid)} · Total collected: ${formatCurrency(totalPaid)} · Tuition outstanding: ${formatCurrency(totalOutstanding)}${pendingCount > 0 ? ` · ${pendingCount} pending approval` : ''}`}
        action={<Button onClick={() => setShowForm(true)}>+ Record Payment</Button>}
      />

      {approveError && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{approveError}</div>
      )}

      {approveSuccess && (
        <div className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {approveSuccess}
          {whatsappStatus && !whatsappStatus.notified && whatsappStatus.error && (
            <span className="block mt-1 text-amber-700">
              WhatsApp notification failed: {whatsappStatus.error}
            </span>
          )}
        </div>
      )}

      {!approvalSetup.ready && approvalSetup.message && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {approvalSetup.message}
        </div>
      )}

      <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/60">
        <div className="border-b border-amber-200 px-6 py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="font-semibold text-amber-900">
                Pending approval{pendingCount > 0 ? ` (${pendingCount})` : ''}
              </h2>
              <p className="mt-1 text-sm text-amber-800">
                Student payment codes are matched automatically against fetched Co-op Bank
                transactions and approved when the code and amount match. You can still verify a
                reference and click <strong>Approve</strong> manually.
              </p>
            </div>
            <CoopSyncButton
              configured={coopConfigured}
              autoRun={pendingCount > 0}
              compact
            />
          </div>
        </div>

        {pendingCount === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-slate-600">
            No payments waiting for approval right now.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-amber-200/80 bg-amber-100/50 text-left text-amber-900">
                <tr>
                  <th className="w-8 px-2 py-2 font-medium">S/N</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Student</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Invoice</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Amount</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Method</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Reference</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Submitted</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">WhatsApp</th>
                  <th className="whitespace-nowrap px-2 py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-200/60">
                {pendingApprovals.map(({ submission, fee, student }, index) => (
                  <tr key={submission.id} className="bg-white/70">
                    <td className="px-2 py-2 text-slate-600">{index + 1}</td>
                    <td className="whitespace-nowrap px-2 py-2 font-medium text-slate-900">
                      {student?.first_name} {student?.last_name}
                    </td>
                    <td className="px-2 py-2 text-slate-600">{fee.description ?? 'Fee invoice'}</td>
                    <td className="whitespace-nowrap px-2 py-2 font-semibold text-slate-900">
                      {formatCurrency(submission.amount)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-slate-600">{submission.payment_method}</td>
                    <td className="whitespace-nowrap px-2 py-2 font-mono text-[11px] text-slate-800">{submission.reference_number}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-slate-500">{formatDate(submission.created_at)}</td>
                    <td className="px-2 py-2">
                      <MessageCircle className="h-4 w-4 text-slate-400" />
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex flex-wrap gap-1">
                        <Button
                          size="sm"
                          className="gap-1 px-2 bg-emerald-600 hover:bg-emerald-700"
                          disabled={approvingId === submission.id}
                          onClick={() => handleApprove(submission.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {approvingId === submission.id ? 'Approving...' : 'Approve'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          className="gap-1 px-2"
                          onClick={() => handleRejectClick(submission.id)}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                        <Link href={`/dashboard/fees/receipt/${submission.id}`} target="_blank">
                          <Button size="sm" variant="secondary" className="px-2">
                            Receipt
                          </Button>
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {fees.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white py-16 text-center text-slate-500">
          No fee records yet.
        </div>
      ) : (
        <>
          {studentFilter && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-slate-700">
              <span>
                Showing invoices for{' '}
                <strong>
                  {filteredStudent
                    ? `${filteredStudent.first_name} ${filteredStudent.last_name ?? ''}`.trim()
                    : 'the selected applicant'}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setStudentFilter('');
                  setPage(1);
                }}
                className="text-sm font-semibold text-primary hover:underline"
              >
                Show all students
              </button>
            </div>
          )}
          <div className="mb-4 flex flex-wrap items-end gap-4">
            <Input
              type="search"
              placeholder="Search by student name or admission no..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="max-w-sm"
            />
            {programmeOptions.length > 0 && (
              <Select
                label="Programme"
                options={[
                  { value: '', label: 'All programmes' },
                  ...programmeOptions,
                ]}
                value={programmeFilter}
                onChange={(value) => {
                  setProgrammeFilter(value);
                  setPage(1);
                }}
                className="w-64"
              />
            )}
            {(query || programmeFilter || studentFilter) && (
              <span className="pb-2.5 text-sm text-slate-500">
                {filteredFees.length} of {tableFees.length} records
              </span>
            )}
          </div>
          <DataTable>
            <table className="w-full text-[13px]">
              <thead className="border-b border-slate-100 bg-slate-50">
                <tr>
                  <th className="w-8 px-2 py-2 text-left font-medium text-slate-500">S/N</th>
                  <SortableTh label="Student" sortId="student" />
                  <SortableTh label="Admission No." sortId="admission" />
                  <SortableTh label="Intake(s)" sortId="intakes" />
                  <SortableTh label="Admission Fee" sortId="admissionFee" />
                  <SortableTh label="Description" sortId="description" />
                  <SortableTh label="Amount" sortId="amount" />
                  <SortableTh label="Paid" sortId="paid" />
                  <SortableTh label="Balance" sortId="balance" />
                  <SortableTh label="Status" sortId="status" />
                  <SortableTh label="Payment ref" sortId="paymentRef" />
                  <th className="whitespace-nowrap px-2 py-2 text-left font-medium text-slate-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedFees.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-2 py-12 text-center text-slate-500">
                    {studentFilter
                      ? 'This applicant has no fee invoice yet. Raise one with “Record fee payment”.'
                      : `No records match “${searchQuery}”.`}
                  </td>
                </tr>
              ) : (
              pagedFees.map((fee, index) => {
                const balance = getFeeBalance(fee);
                const pendingSubmissions = pendingByFeeId.get(fee.id) ?? [];
                const submissions = [...((fee.submissions ?? []) as FeePaymentSubmission[])].sort(
                  (a, b) => b.created_at.localeCompare(a.created_at)
                );
                const pendingAmount = pendingSubmissions.reduce(
                  (sum, { submission }) => sum + Number(submission.amount),
                  0
                );
                const displayStatus =
                  pendingAmount > 0 ? 'pending approval' : getStudentFeeDisplayStatus(fee);
                
                // Get unit details from fee_payment_items if available
                const feeItems = (fee as any).items || [];
                // When unit items are listed below, the auto-generated unit
                // list in the description is redundant — strip it but keep any
                // trailing note like "[Units deregistered — balance adjusted]".
                const displayDescription = feeDisplayDescription(fee.description, feeItems.length > 0);
                const admissionSummary = admissionFeeByStudent.get(fee.student_id);
                const admissionBalance = admissionSummary
                  ? Math.max(admissionSummary.billed - admissionSummary.paid, 0)
                  : 0;
                const admissionStatus = !admissionSummary
                  ? null
                  : admissionBalance <= 0.01
                    ? 'paid'
                    : admissionSummary.paid > 0
                      ? 'partial'
                      : 'pending';
                const unitDetails = feeItems.length > 0 ? (
                  <div className="mt-2 space-y-1">
                    {feeItems.map((item: any) => (
                      <div key={item.id} className="text-xs text-slate-500 flex items-center gap-2">
                        <span className="font-medium">{item.course?.code || 'Unknown'}</span>
                        <span>—</span>
                        <span>{item.course?.name || 'Unknown'}</span>
                        <span className="text-slate-400">({formatCurrency(item.amount)})</span>
                      </div>
                    ))}
                  </div>
                ) : null;
                
                return (
                  <tr key={fee.id} className="align-top hover:bg-slate-50">
                    <td className="px-2 py-2 text-slate-600">{startIndex + index + 1}</td>
                    <td className="whitespace-nowrap px-2 py-2 font-medium">
                      {(fee.student as Student)?.first_name} {(fee.student as Student)?.last_name}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 font-mono text-[11px] text-slate-600">
                      {(fee.student as Student)?.admission_number || '—'}
                    </td>
                    <td className="px-2 py-2 text-slate-600">
                      {((fee.student as any)?.intakes) && Array.isArray(((fee.student as any).intakes)) && ((fee.student as any).intakes).length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {((fee.student as any).intakes).map((intake: any) => (
                            <Badge key={intake.id} status="pending" variant="outline" className="whitespace-nowrap px-1.5 text-xs">
                              {intake.name}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-slate-600">
                      {isAdmissionFeeInvoice(fee) || !admissionSummary || !admissionStatus ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div className="space-y-1">
                          <div className="font-medium text-slate-900">
                            {formatCurrency(admissionSummary.paid)}
                            {admissionBalance > 0.01 && (
                              <span className="font-normal text-slate-500">
                                {' '}
                                / {formatCurrency(admissionSummary.billed)}
                              </span>
                            )}
                          </div>
                          <Badge status={admissionStatus} className="whitespace-nowrap">
                            {admissionStatus}
                          </Badge>
                          {admissionSummary.receiptFee && (
                            <Link
                              href={`/dashboard/fees/fee-receipt/${admissionSummary.receiptFee.id}`}
                              target="_blank"
                              className="block text-[11px] font-medium text-blue-700 hover:underline"
                            >
                              Receipt
                            </Link>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="max-w-[220px] break-words px-2 py-2 text-slate-600">
                      <span
                        className={cn(
                          'mb-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                          isAdmissionFeeInvoice(fee)
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-blue-50 text-blue-700'
                        )}
                      >
                        {isAdmissionFeeInvoice(fee) ? 'Admission fee' : 'Tuition'}
                      </span>
                      {displayDescription ? <p>{displayDescription}</p> : null}
                      <p className="mt-1 text-[11px] text-slate-500">{formatDate(fee.created_at)}</p>
                      {fee.discount_amount > 0 && (
                        <p className="mt-1 text-[11px] font-medium text-emerald-700">
                          Discount: {formatCurrency(fee.discount_amount)}
                          {fee.discount_percentage && ` (${fee.discount_percentage}%)`}
                        </p>
                      )}
                      {pendingAmount > 0 && (
                        <p className="mt-1 text-[11px] font-medium text-amber-700">
                          {formatCurrency(pendingAmount)} awaiting approval
                        </p>
                      )}
                      {unitDetails}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-slate-600">
                      {fee.discount_amount > 0 ? (
                        <div>
                          <span className="line-through text-slate-400">{formatCurrency(getOriginalFeeAmount(fee))}</span>
                          <span className="ml-1 font-medium text-slate-900">{formatCurrency(fee.amount)}</span>
                        </div>
                      ) : (
                        formatCurrency(fee.amount)
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 font-medium text-emerald-700">
                      {formatCurrency(fee.amount_paid)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 font-semibold text-blue-700">
                      {balance > 0 ? formatCurrency(balance) : '—'}
                    </td>
                    <td className="px-2 py-2">
                      <Badge status={displayStatus} className="whitespace-nowrap">
                        {displayStatus}
                      </Badge>
                    </td>
                    <td className="px-2 py-2 text-slate-600">
                      {submissions.length === 0 ? (
                        fee.reference_number ? (
                          <span className="whitespace-nowrap">
                            {fee.payment_method} · {fee.reference_number}
                          </span>
                        ) : (
                          '—'
                        )
                      ) : (
                        <div className="space-y-2">
                          {pendingSubmissions.map(({ submission: s }) => (
                            <div
                              key={s.id}
                              className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs"
                            >
                              <div className="font-medium text-amber-900">
                                {formatCurrency(s.amount)} · {s.payment_method} · {s.reference_number}
                              </div>
                              <span className="text-amber-700">{formatDate(s.created_at)}</span>
                            </div>
                          ))}
                          {submissions
                            .filter((s) => s.status !== 'pending')
                            .map((s) => (
                              <div key={s.id} className="text-xs text-slate-500">
                                <span className="font-medium text-slate-700">
                                  {formatCurrency(s.amount)}
                                </span>
                                {' · '}
                                {s.payment_method} · {s.reference_number}
                                <span className="block text-slate-400">
                                  {s.status === 'approved' ? 'Approved' : s.status} ·{' '}
                                  {formatDate(s.created_at)}
                                </span>
                                <Link
                                  href={`/dashboard/fees/receipt/${s.id}`}
                                  target="_blank"
                                  className="mt-1 inline-block text-blue-700 hover:underline"
                                >
                                  View receipt
                                </Link>
                              </div>
                            ))}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      {pendingSubmissions.length > 0 ? (
                        <div className="space-y-1">
                          {pendingSubmissions.map(({ submission: s }) => (
                            <div key={s.id} className="flex flex-wrap gap-1">
                              <Button
                                size="sm"
                                className="gap-1 px-2 bg-emerald-600 hover:bg-emerald-700"
                                disabled={approvingId === s.id}
                                onClick={() => handleApprove(s.id)}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {approvingId === s.id ? 'Approving...' : 'Approve'}
                              </Button>
                              <Link href={`/dashboard/fees/receipt/${s.id}`} target="_blank">
                                <Button size="sm" variant="secondary" className="px-2">
                                  Receipt
                                </Button>
                              </Link>
                            </div>
                          ))}
                        </div>
                      ) : fee.status !== 'paid' ? (
                        <div className="flex flex-wrap gap-1">
                          <Button
                            size="sm"
                            className="gap-1 px-2 bg-blue-600 hover:bg-blue-700"
                            onClick={() => setMarkAsPaidFee(fee)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Mark as Paid
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            className="gap-1 px-2"
                            onClick={() => setDiscountFee(fee)}
                          >
                            <Percent className="h-3.5 w-3.5" />
                            Discount
                          </Button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          <Link href={`/dashboard/fees/fee-receipt/${fee.id}`} target="_blank">
                            <Button size="sm" variant="secondary" className="px-2">
                              View Receipt
                            </Button>
                          </Link>
                          <Link href={`/dashboard/fees/fee-receipt/${fee.id}`} target="_blank">
                            <Button size="sm" variant="ghost" className="px-2">
                              Download PDF
                            </Button>
                          </Link>
                          {!isAdmissionFeeInvoice(fee) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="gap-1 px-2"
                              onClick={() => setDiscountFee(fee)}
                            >
                              <Percent className="h-3.5 w-3.5" />
                              Discount
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </DataTable>
        {sortedFees.length > 0 && (
          <div className="mt-4 flex flex-col gap-3 text-[13px] text-slate-600 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-2">
              <span>Rows per page</span>
              <select
                value={String(perPage)}
                onChange={(event) => {
                  setPerPage(event.target.value === 'all' ? 'all' : Number(event.target.value));
                  setPage(1);
                }}
                className="h-8 rounded-md border border-slate-300 bg-white px-2 text-[13px] text-slate-700 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-100"
                aria-label="Rows per page"
              >
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="all">All</option>
              </select>
            </label>
            <span>
              Showing {startIndex + 1}–{endIndex} of {sortedFees.length}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPage(currentPage - 1)}
                disabled={currentPage === 1}
              >
                Previous
              </Button>
              <span className="px-1">
                Page {currentPage} of {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPage(currentPage + 1)}
                disabled={currentPage === totalPages}
              >
                Next
              </Button>
            </div>
          </div>
        )}
        </>
      )}

      {showForm && (
        <FeeFormModal students={students} terms={terms} onClose={() => setShowForm(false)} />
      )}
      
      {markAsPaidFee && (
        <MarkAsPaidModal fee={markAsPaidFee} onClose={() => setMarkAsPaidFee(null)} />
      )}
      
      {discountFee && (
        <FeeDiscountModal
          fee={discountFee}
          student={discountFee.student as Student}
          onClose={() => setDiscountFee(null)}
          onSuccess={() => router.refresh()}
        />
      )}
      
      {showRejectModal && (
        <RejectModal
          isOpen={showRejectModal}
          onClose={() => setShowRejectModal(false)}
          onConfirm={handleRejectConfirm}
          loading={!!rejectingId}
          rejectionReason={rejectionReason}
          onReasonChange={setRejectionReason}
        />
      )}
    </div>
  );
}
