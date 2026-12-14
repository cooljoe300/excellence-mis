import { redirect } from 'next/navigation';
import { Banknote, CheckCircle2, Clock, FileText } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { AdminAdmissionsTable } from '@/components/admissions/admin-admissions-table';
import { PendingPaymentsQueue } from '@/components/admissions/pending-payments-queue';
import { WaitingStudents } from '@/components/admissions/waiting-students';
import {
  getAdmissionApplications,
  getPendingAdmissionPayments,
  getWaitingAdmissionStudents,
} from '@/app/actions/admissions';
import { getCurrentUserRole } from '@/lib/auth';
import { ADMISSION_FEE } from '@/lib/admissions';
import { isCoopPaymentsConfigured } from '@/lib/coop-payments';
import { formatCurrency } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function AdmissionsAdminPage() {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin' && role !== 'staff') {
    redirect('/dashboard');
  }

  const [{ applications, error }, pendingPayments, waiting] = await Promise.all([
    getAdmissionApplications(),
    getPendingAdmissionPayments(),
    getWaitingAdmissionStudents(),
  ]);

  const total = applications.length;
  const awaitingPayment = applications.filter((application) =>
    ['submitted', 'payment_pending'].includes(application.status)
  ).length;
  const admitted = applications.filter((application) => application.status === 'admitted').length;
  const collected = applications.filter((application) => application.payment_status === 'paid').length;

  const stats = [
    {
      label: 'Total applications',
      value: total,
      icon: FileText,
      accent: 'bg-primary/5 text-primary',
    },
    {
      label: 'Awaiting payment',
      value: awaitingPayment,
      icon: Clock,
      accent: 'bg-amber-50 text-amber-700',
    },
    {
      label: 'Admitted',
      value: admitted,
      icon: CheckCircle2,
      accent: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Fees collected',
      value: formatCurrency(collected * ADMISSION_FEE),
      icon: Banknote,
      accent: 'bg-accent-light text-accent-hover',
    },
  ];

  return (
    <div>
      <PageHeader
        title="Admissions"
        description={`Online applications from the public admissions website. Submitted M-Pesa transaction codes are matched automatically against fetched Co-op Bank transactions — each application carries a ${formatCurrency(ADMISSION_FEE)} admission fee that must be verified before admission.`}
      />

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      {pendingPayments.error ? (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load the payment approval queue: {pendingPayments.error}
        </div>
      ) : (
        <PendingPaymentsQueue
          payments={pendingPayments.payments}
          coopConfigured={isCoopPaymentsConfigured()}
        />
      )}

      {waiting.error ? (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load admitted applicants waiting for fees: {waiting.error}
        </div>
      ) : waiting.students.length > 0 ? (
        <WaitingStudents students={waiting.students} />
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${stat.accent}`}>
              <stat.icon className="h-5 w-5" />
            </div>
            <p className="mt-4 text-2xl font-bold text-slate-900">{stat.value}</p>
            <p className="mt-1 text-sm text-slate-500">{stat.label}</p>
          </div>
        ))}
      </div>

      {applications.length === 0 && !error ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <h2 className="text-lg font-semibold text-slate-900">No applications yet</h2>
          <p className="mt-2 text-sm text-slate-600">
            Applications submitted from the public website will appear here.
          </p>
        </div>
      ) : (
        <AdminAdmissionsTable applications={applications} />
      )}
    </div>
  );
}
