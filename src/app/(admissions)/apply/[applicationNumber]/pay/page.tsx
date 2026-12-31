import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PaymentPanel } from '@/components/admissions/payment-panel';
import { InvalidLink } from '@/components/admissions/invalid-link';
import {
  ADMISSION_FEE,
  getApplicationByNumber,
  verifyApplicationToken,
} from '@/lib/admissions';
import { getAdmissionPaymentAvailability } from '@/app/actions/admissions';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Pay admission fee | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
  robots: { index: false, follow: false },
};

export default async function AdmissionPayPage({
  params,
  searchParams,
}: {
  params: Promise<{ applicationNumber: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { applicationNumber } = await params;
  const { t } = await searchParams;

  const applicationId = verifyApplicationToken(t);
  const application = await getApplicationByNumber(decodeURIComponent(applicationNumber));

  if (!applicationId || !application || application.id !== applicationId) {
    return <InvalidLink />;
  }

  const token = t as string;
  const statusHref = `/apply/${encodeURIComponent(application.application_number)}?t=${encodeURIComponent(token)}`;
  const isRetake = application.applicant_type === 'retake';
  const admissionFee = Number(application.admission_fee ?? ADMISSION_FEE);

  // Retakes never pay an admission fee, and legacy free applications have no
  // payment step. Applications already paid move straight to the status page.
  if (
    isRetake ||
    admissionFee <= 0 ||
    application.payment_status === 'paid' ||
    application.status === 'admitted'
  ) {
    redirect(statusHref);
  }

  const availability = await getAdmissionPaymentAvailability();
  const applicantName = [application.first_name, application.last_name]
    .filter(Boolean)
    .join(' ');

  return (
    <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
      <Link
        href={statusHref}
        className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to application status
      </Link>

      <div className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-hover">
          Step 2 of 2
        </p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">Complete your application</h1>
        <p className="mt-2 max-w-2xl text-slate-600">
          Pay the {`KSh ${admissionFee.toLocaleString('en-KE')}`} admission/application fee to
          confirm your place and receive your admission letter.
        </p>
      </div>

      <PaymentPanel
        applicationNumber={application.application_number}
        applicantName={applicantName}
        programmeName={application.program?.name ?? 'Selected programme'}
        fee={admissionFee}
        phone={application.phone}
        token={token}
        availability={availability}
      />
    </section>
  );
}
