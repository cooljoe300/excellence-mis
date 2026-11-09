'use client';

import type { ReportsBundle } from '@/app/actions/reports';
import { formatCurrency } from '@/lib/utils';
import { invoicePaid, summarizeFeeTotals, summarizeFeesByStudent } from '@/lib/fee-money';
import {
  Banknote,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  FileText,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { AvailableReport, ReportKpi } from './report-blocks';
import {
  AvailableReportsGrid,
  REPORT_BAR_COLORS,
  ReportCategoryHeader,
  ReportKpiGrid,
  ReportDistributionCard,
} from './report-blocks';

interface FinanceReportsDashboardProps {
  data: ReportsBundle;
}

export function FinanceReportsDashboard({ data }: FinanceReportsDashboardProps) {
  const router = useRouter();

  const totals = summarizeFeeTotals(data.fees);
  const summaries = summarizeFeesByStudent(data.fees);

  // Collections by payment method, per invoice (not per student).
  const collectionsByMethod = data.fees.reduce(
    (acc, fee) => {
      const paid = invoicePaid(fee);
      if (!fee.payment_method || paid <= 0) return acc;
      acc[fee.payment_method] = (acc[fee.payment_method] || 0) + paid;
      return acc;
    },
    {} as Record<string, number>
  );

  const financeReports: AvailableReport[] = [
    {
      key: 'fee-summary',
      title: 'Fee Payments',
      description: 'Billed, collected, outstanding and credit totals',
      count: totals.invoiceCount,
      icon: CreditCard,
    },
    {
      key: 'fee-ledger',
      title: 'Payment History',
      description: 'Every invoice with student contact details',
      count: summaries.length,
      icon: FileText,
    },
    {
      key: 'outstanding-fees',
      title: 'Outstanding Fees',
      description: 'Students whose combined invoices still have a balance',
      count: totals.studentsWithBalance,
      icon: DollarSign,
    },
    {
      key: 'fully-paid-students',
      title: 'Fully Paid Students',
      description: 'Students whose combined invoices are fully settled',
      count: totals.settledStudents,
      icon: Wallet,
    },
    {
      key: 'students-with-balances',
      title: 'Students with Balances',
      description: 'Students whose combined invoices still have a balance',
      count: totals.studentsWithBalance,
      icon: DollarSign,
    },
    {
      key: 'zero-payment-students',
      title: 'Zero Payment',
      description: 'Students with billed invoices and no payment recorded',
      count: totals.unpaidStudents,
      icon: CreditCard,
    },
    {
      key: 'partially-paid-students',
      title: 'Partially Paid',
      description: 'Students who have paid part of their balance',
      count: totals.partialStudents,
      icon: Clock,
    },
    {
      key: 'collection-by-date',
      title: 'Collection by Date',
      description: 'Money received grouped by payment date',
      count: totals.invoiceCount,
      icon: Calendar,
    },
    {
      key: 'collection-by-program',
      title: 'Collection by Programme',
      description: 'Fee collection performance by programme',
      count: totals.invoiceCount,
      icon: Briefcase,
    },
    {
      key: 'collection-by-method',
      title: 'Collection by Method',
      description: 'Fee collection grouped by payment method',
      count: Object.keys(collectionsByMethod).length,
      icon: Banknote,
    },
  ];

  const moneyKpis: ReportKpi[] = [
    {
      title: 'Total Fees Expected',
      value: formatCurrency(totals.billed),
      icon: FileText,
      valueClassName: 'text-slate-900',
    },
    {
      title: 'Total Received',
      value: formatCurrency(totals.paid),
      icon: TrendingUp,
      valueClassName: 'text-emerald-600',
    },
    {
      title: 'Outstanding Balance',
      value: formatCurrency(totals.outstanding),
      icon: DollarSign,
      valueClassName: 'text-red-600',
    },
    {
      title: 'Credit Balance',
      value: formatCurrency(totals.credit),
      icon: Wallet,
      subtitle: `${totals.invoiceCount} invoices`,
      valueClassName: 'text-blue-600',
    },
  ];

  const studentKpis: ReportKpi[] = [
    {
      title: 'Fully Paid Students',
      value: totals.settledStudents,
      icon: CheckCircle2,
      valueClassName: 'text-emerald-600',
    },
    {
      title: 'Students With Balances',
      value: totals.studentsWithBalance,
      icon: Users,
      valueClassName: 'text-orange-600',
    },
    {
      title: 'Zero Payment',
      value: totals.unpaidStudents,
      icon: CreditCard,
      valueClassName: 'text-red-600',
    },
    {
      title: 'Partially Paid',
      value: totals.partialStudents,
      icon: Clock,
      valueClassName: 'text-amber-600',
    },
  ];

  const methodEntries = Object.entries(collectionsByMethod).map(([method, amount]) => ({
    label: method,
    value: amount,
    display: formatCurrency(amount),
  }));

  return (
    <div className="space-y-6">
      <ReportCategoryHeader
        title="Finance Reports"
        description="Fee payments, payment history, outstanding fees, collections and payment analysis."
      />

      <ReportKpiGrid items={moneyKpis} />
      <ReportKpiGrid items={studentKpis} />

      <ReportDistributionCard
        title="Payment Method Distribution"
        description="Collection breakdown by payment method"
        entries={methodEntries}
        total={totals.paid}
        barClassName={REPORT_BAR_COLORS.purple}
        emptyMessage="No payments have been recorded against a payment method yet."
      />

      <AvailableReportsGrid reports={financeReports} accent="purple" onOpen={(reportKey) => router.push(`/dashboard/reports?category=finance-reports&report=${reportKey}`)} />
    </div>
  );
}
