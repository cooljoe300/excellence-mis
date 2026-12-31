'use client';

import type { ReportsBundle } from '@/app/actions/reports';
import { formatCurrency } from '@/lib/utils';
import { invoicePaid, splitFeeInvoices, summarizeFeeTotals } from '@/lib/fee-money';
import { buildReportsCatalog } from '@/lib/reports/catalog';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  FileText,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type { ReportKpi } from './report-blocks';
import {
  REPORT_BAR_COLORS,
  ReportCategoryHeader,
  ReportKpiGrid,
  ReportDistributionCard,
} from './report-blocks';

interface FinanceReportsDashboardProps {
  data: ReportsBundle;
}

export function FinanceReportsDashboard({ data }: FinanceReportsDashboardProps) {
  const catalog = buildReportsCatalog(data)['finance-reports'];
  const { tuitionFees, admissionFees } = splitFeeInvoices(data.fees);
  const totals = summarizeFeeTotals(tuitionFees);
  const admissionTotals = summarizeFeeTotals(admissionFees);
  const totalCollected = totals.paid + admissionTotals.paid;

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

  const moneyKpis: ReportKpi[] = [
    {
      title: 'Tuition Fees Expected',
      value: formatCurrency(totals.billed),
      icon: FileText,
      valueClassName: 'text-slate-900',
    },
    {
      title: 'Tuition Collected',
      value: formatCurrency(totals.paid),
      icon: TrendingUp,
      valueClassName: 'text-emerald-600',
    },
    {
      title: 'Admission Fees Collected',
      value: formatCurrency(admissionTotals.paid),
      icon: DollarSign,
      subtitle: `${admissionTotals.invoiceCount} paid separately`,
      valueClassName: 'text-emerald-700',
    },
    {
      title: 'Total Received',
      value: formatCurrency(totalCollected),
      icon: CreditCard,
      subtitle: 'Tuition + admission fees',
      valueClassName: 'text-emerald-600',
    },
    {
      title: 'Outstanding Balance',
      value: formatCurrency(totals.outstanding),
      icon: DollarSign,
      subtitle: 'Tuition only',
      valueClassName: 'text-red-600',
    },
    {
      title: 'Credit Balance',
      value: formatCurrency(totals.credit),
      icon: Wallet,
      subtitle: `${totals.invoiceCount} tuition invoices`,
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
      <ReportCategoryHeader title={catalog.title} description={catalog.description} />

      <ReportKpiGrid items={moneyKpis} />
      <ReportKpiGrid items={studentKpis} />

      <ReportDistributionCard
        title="Payment Method Distribution"
        description="Collection breakdown by payment method"
        entries={methodEntries}
        total={totalCollected}
        barClassName={REPORT_BAR_COLORS.purple}
        emptyMessage="No payments have been recorded against a payment method yet."
      />
    </div>
  );
}
