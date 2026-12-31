import { notFound } from 'next/navigation';
import { getStudent } from '@/app/actions/students';
import { getEnrollmentsForStudent } from '@/app/actions/enrollments';
import { getSelectedUnitsForStudent } from '@/lib/admissions';
import { AdmissionLetter } from '@/components/students/admission-letter';

export default async function AdmissionLetterPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let student;
  try {
    student = await getStudent(id);
  } catch {
    notFound();
  }

  const [enrollments, admission] = await Promise.all([
    getEnrollmentsForStudent(id),
    getSelectedUnitsForStudent(id),
  ]);

  return (
    <AdmissionLetter
      student={student}
      enrollments={enrollments}
      units={admission.units}
      admissionFee={admission.admissionFee}
      isRetake={admission.isRetake}
      retakeFeePerUnit={admission.retakeFeePerUnit}
    />
  );
}
