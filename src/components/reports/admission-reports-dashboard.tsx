'use client';

import { useRouter } from 'next/navigation';
import {
  Banknote,
  Briefcase,
  CheckCircle2,
  Clock,
  FileText,
  TrendingUp,
  UserPlus,
  UserX,
} from 'lucide-react';
import type { ReportsBundle } from '@/app/actions/reports';
import {
  ADMISSION_PAYMENT_LABELS,
  ADMISSION_STATUS_LABELS,
  type AdmissionApplication,
} from '@/lib/admissions-constants';
import {
  admissionFeesCollected,
  admissionIsAdmitted,
  admissionIsPaid,
  admissionIsPendingPayment,
  admissionIsRejected,
} from '@/lib/reports/admission-helpers';
import { buildReportsCatalog } from '@/lib/reports/catalog';
import { formatCurrency } from '@/lib/utils';
import type { ReportKpi } from './report-blocks';
import {
  AvailableReportsGrid,
  REPORT_BAR_COLORS,
  ReportCategoryHeader,
  ReportDistributionCard,
  ReportKpiGrid,
} from './report-blocks';

interface AdmissionReportsDashboardProps {
  data: ReportsBundle;
}

export function AdmissionReportsDashboard({ data }: AdmissionReportsDashboardProps) {
  const router = useRouter();
  const catalog = buildReportsCatalog(data)['admission-reports'];
  const applications = data.admissionApplications ?? [];

  const total = applications.length;
  const paid = applications.filter(admissionIsPaid).length;
  const admitted = applications.filter(admissionIsAdmitted).length;
  const pending = applications.filter(admissionIsPendingPayment).length;
  const rejected = applications.filter(admissionIsRejected).length;
  const feesCollected = admissionFeesCollected(applications);
  const admissionRate = total > 0 ? `${((admitted / total) * 100).toFixed(1)}%` : '0%';

  const byStatus = applications.reduce<Record<string, number>>((acc, application) => {
    const label = ADMISSION_STATUS_LABELS[application.status] ?? application.status;
    acc[label] = (acc[label] ?? 0) + 1;
    return acc;
  }, {});

  const byPayment = applications.reduce<Record<string, number>>((acc, application) => {
    const label = ADMISSION_PAYMENT_LABELS[application.payment_status] ?? application.payment_status;
    acc[label] = (acc[label] ?? 0) + 1;
    return acc;
  }, {});

  const byProgram = applications.reduce<Record<string, number>>((acc, application) => {
    const label = application.program?.name ?? 'Unassigned';
    acc[label] = (acc[label] ?? 0) + 1;
    return acc;
  }, {});

  const byIntake = applications.reduce<Record<string, number>>((acc, application) => {
    const label = application.intake?.name ?? 'Unassigned';
    acc[label] = (acc[label] ?? 0) + 1;
    return acc;
  }, {});

  const programmeCount = new Set(
    applications.map((application: AdmissionApplication) => application.program_id).filter(Boolean)
  ).size;

  const overviewKpis: ReportKpi[] = [
    { title: 'Total Applications', value: total, icon: UserPlus },
    {
      title: 'Payment Verified',
      value: paid,
      icon: CheckCircle2,
      valueClassName: 'text-emerald-600',
    },
    {
      title: 'Admitted',
      value: admitted,
      icon: TrendingUp,
      valueClassName: 'text-blue-600',
    },
    {
      title: 'Awaiting Payment',
      value: pending,
      icon: Clock,
      valueClassName: 'text-amber-600',
    },
  ];

  const performanceKpis: ReportKpi[] = [
    {
      title: 'Admission Fees Collected',
      value: formatCurrency(feesCollected),
      icon: Banknote,
      valueClassName: 'text-teal-600',
    },
    {
      title: 'Admission Rate',
      value: admissionRate,
      icon: TrendingUp,
      subtitle: `${admitted} of ${total} applications`,
      valueClassName: 'text-emerald-600',
    },
    {
      title: 'Rejected / Withdrawn',
      value: rejected,
      icon: UserX,
      valueClassName: 'text-red-600',
    },
    {
      title: 'Programmes Applied',
      value: programmeCount,
      icon: Briefcase,
      subtitle: `${applications.length} applications`,
      valueClassName: 'text-slate-900',
    },
  ];

  function openReport(reportKey: string) {
    router.push(`/dashboard/reports?category=admission-reports&report=${reportKey}`);
  }

  return (
    <div className="space-y-6">
      <ReportCategoryHeader title={catalog.title} description={catalog.description} />

      <ReportKpiGrid items={overviewKpis} />
      <ReportKpiGrid items={performanceKpis} />

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportDistributionCard
          title="Applications by Status"
          description="Current status of all online applications"
          total={total}
          barClassName={REPORT_BAR_COLORS.teal}
          entries={Object.entries(byStatus).map(([label, value]) => ({ label, value }))}
          emptyMessage="No admission applications yet."
        />
        <ReportDistributionCard
          title="Admission Payment Status"
          description="Admission fee payment verification status"
          total={total}
          barClassName={REPORT_BAR_COLORS.green}
          entries={Object.entries(byPayment).map(([label, value]) => ({ label, value }))}
          emptyMessage="No admission payments yet."
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportDistributionCard
          title="Applications by Programme"
          description="Demand for each programme"
          total={total}
          barClassName={REPORT_BAR_COLORS.blue}
          entries={Object.entries(byProgram).map(([label, value]) => ({ label, value }))}
          emptyMessage="No programme applications yet."
        />
        <ReportDistributionCard
          title="Applications by Intake"
          description="Applications received for each intake"
          total={total}
          barClassName={REPORT_BAR_COLORS.purple}
          entries={Object.entries(byIntake).map(([label, value]) => ({ label, value }))}
          emptyMessage="No intake applications yet."
        />
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <p>
          Admission reports cover applications submitted through the public admissions website. Open
          any report to filter by programme, intake, status, payment, gender or date — then print or
          export it to CSV.
        </p>
      </div>

      <AvailableReportsGrid reports={catalog.reports} accent="teal" onOpen={openReport} />
    </div>
  );
}
