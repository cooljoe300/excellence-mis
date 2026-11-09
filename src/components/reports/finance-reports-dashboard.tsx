'use client';

import type { ReportsBundle } from '@/app/actions/reports';
import { formatCurrency } from '@/lib/utils';
import { invoicePaid, summarizeFeeTotals } from '@/lib/fee-money';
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
import { useRouter } from 'next/navigation';
import type { ReportKpi } from './report-blocks';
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

  const catalog = buildReportsCatalog(data)['finance-reports'];
  const totals = summarizeFeeTotals(data.fees);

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
      <ReportCategoryHeader title={catalog.title} description={catalog.description} />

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

      <AvailableReportsGrid reports={catalog.reports} accent="purple" onOpen={(reportKey) => router.push(`/dashboard/reports?category=finance-reports&report=${reportKey}`)} />
    </div>
  );
}
