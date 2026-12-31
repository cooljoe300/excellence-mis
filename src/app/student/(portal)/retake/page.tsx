import { redirect } from 'next/navigation';
import { getMyRetakeData } from '@/app/actions/student-retake';
import { StudentRetakeUnits } from '@/components/students/student-retake-units';
import { PageHeader } from '@/components/ui/page-header';

export default async function StudentRetakePage() {
  const data = await getMyRetakeData();

  if (data.needsRegistration) {
    redirect('/student/register');
  }

  return (
    <div>
      <PageHeader
        title="Retake Units"
        description="Register retake units you previously failed or did not sit for, or add another retake unit to your current registration"
      />
      {data.error && (
        <div className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {data.error}
        </div>
      )}
      <StudentRetakeUnits
        eligibleUnits={data.eligibleUnits}
        currentRetakes={data.currentRetakes}
        feePerUnit={data.feePerUnit}
        termName={data.termName}
        termMissing={!data.termId}
      />
    </div>
  );
}
