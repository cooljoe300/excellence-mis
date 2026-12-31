import { redirect } from 'next/navigation';
import { Banknote, CheckCircle2, Clock, FileText } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { AdminAdmissionsTable } from '@/components/admissions/admin-admissions-table';
import { PendingPaymentsQueue } from '@/components/admissions/pending-payments-queue';
import { StudentRetakeRequests } from '@/components/admissions/student-retake-requests';
import { WaitingStudents } from '@/components/admissions/waiting-students';
import {
  getAdmissionApplications,
  getPendingAdmissionPayments,
  getWaitingAdmissionStudents,
} from '@/app/actions/admissions';
import { ADMISSION_FEE } from '@/lib/admissions';
import { getStudentRetakeRequests } from '@/app/actions/student-retake-review';
import { getCurrentUserRole } from '@/lib/auth';
import { isCoopPaymentsConfigured } from '@/lib/coop-payments';

export const dynamic = 'force-dynamic';

export default async function AdmissionsAdminPage() {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin' && role !== 'staff') {
    redirect('/dashboard');
  }

  const [{ applications, error }, pendingPayments, waiting, retakeRequests] = await Promise.all([
    getAdmissionApplications(),
    getPendingAdmissionPayments(),
    getWaitingAdmissionStudents(),
    getStudentRetakeRequests(),
  ]);

  const total = applications.length;
  const processing = applications.filter((application) =>
    ['submitted', 'payment_pending'].includes(application.status)
  ).length;
  const admitted = applications.filter((application) => application.status === 'admitted').length;

  const stats = [
    {
      label: 'Active applications',
      value: total,
      icon: FileText,
      accent: 'bg-primary/5 text-primary',
    },
    {
      label: 'Processing',
      value: processing,
      icon: Clock,
      accent: 'bg-amber-50 text-amber-700',
    },
    {
      label: 'Admitted — waiting for fees',
      value: admitted,
      icon: CheckCircle2,
      accent: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Payment approvals pending',
      value: pendingPayments.payments.length,
      icon: Banknote,
      accent: 'bg-accent-light text-accent-hover',
    },
  ];

  return (
    <div>
      <PageHeader
        title="Admissions"
        description={`Applications still in the admissions pipeline — they are not in the Student List yet. Online applications come from the public admissions website. First-time applicants pay the one-time KSh ${ADMISSION_FEE.toLocaleString('en-KE')} admission fee and receive an admission letter; they remain here, marked “Admitted — waiting for fees”, until any payment is recorded toward their unit invoice. Once any amount is paid, they move into the Student List automatically and the remaining balance stays on their fee invoice. Retake applications pay no admission fee and wait in the retake review queue until staff verify the uploaded result slip and approve or decline them.`}
      />

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      <StudentRetakeRequests
        requests={retakeRequests.requests}
        error={retakeRequests.error}
      />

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
          <h2 className="text-lg font-semibold text-slate-900">No active applications</h2>
          <p className="mt-2 text-sm text-slate-600">
            Applications submitted from the public website appear here until the applicant is
            registered and moves to the Student List.
          </p>
        </div>
      ) : (
        <>
          <div className="mb-3">
            <h2 className="text-base font-semibold text-slate-900">Applications in admissions</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Applicants not yet in the Student List. Registered students are managed under
              Student List only.
            </p>
          </div>
          <AdminAdmissionsTable applications={applications} />
        </>
      )}
    </div>
  );
}
