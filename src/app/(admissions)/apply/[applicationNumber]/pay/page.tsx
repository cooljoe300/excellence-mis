import { redirect } from 'next/navigation';
import { InvalidLink } from '@/components/admissions/invalid-link';
import {
  ensureAdmissionFinalized,
  getApplicationByNumber,
  verifyApplicationToken,
} from '@/lib/admissions';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Application status | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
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
  let application = await getApplicationByNumber(decodeURIComponent(applicationNumber));

  if (!applicationId || !application || application.id !== applicationId) {
    return <InvalidLink />;
  }

  application = await ensureAdmissionFinalized(application);
  redirect(
    `/apply/${encodeURIComponent(application.application_number)}?t=${encodeURIComponent(t as string)}`
  );
}
