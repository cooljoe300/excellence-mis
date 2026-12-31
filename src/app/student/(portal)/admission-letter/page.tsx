import { redirect } from 'next/navigation';
import { getMyStudentRecord } from '@/app/actions/student-self';
import { getEnrollmentsForStudent } from '@/app/actions/enrollments';
import { getSelectedUnitsForStudent } from '@/lib/admissions';
import { AdmissionLetter } from '@/components/students/admission-letter';

export default async function StudentAdmissionLetterPage() {
  const student = await getMyStudentRecord();

  if (!student) {
    redirect('/student/register');
  }

  const [enrollments, admission] = await Promise.all([
    getEnrollmentsForStudent(student.id),
    getSelectedUnitsForStudent(student.id),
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
