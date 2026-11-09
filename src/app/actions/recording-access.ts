'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { logAudit } from '@/lib/audit-logger';
import type { RecordingAccessOverride } from '@/lib/recording-access';

export interface StudentRecordingAccessInput {
  studentId: string;
  override: RecordingAccessOverride;
  /** null inherits the college-wide minimum. */
  minAmount: number | null;
}

const ALLOWED_ROLES = new Set(['superadmin', 'admin', 'staff', 'teacher']);

export async function setStudentRecordingAccess(input: StudentRecordingAccessInput) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: 'Unauthorized' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || !ALLOWED_ROLES.has(profile.role)) {
    return { error: 'Only college staff can change recording access.' };
  }

  if (!['inherit', 'allow', 'block'].includes(input.override)) {
    return { error: 'Invalid access setting.' };
  }

  if (
    input.minAmount !== null &&
    (!Number.isFinite(input.minAmount) || input.minAmount < 0)
  ) {
    return { error: 'Minimum amount must be zero or a positive number.' };
  }

  const minAmount =
    input.minAmount === null ? null : Math.round(input.minAmount * 100) / 100;

  const { data: student, error: studentError } = await supabase
    .from('students')
    .select('id, first_name, last_name')
    .eq('id', input.studentId)
    .maybeSingle();

  if (studentError || !student) {
    return { error: 'Student record not found.' };
  }

  if (input.override === 'inherit' && minAmount === null) {
    const { error } = await supabase
      .from('student_recording_access')
      .delete()
      .eq('student_id', input.studentId);

    if (error) return { error: error.message };
  } else {
    const { error } = await supabase.from('student_recording_access').upsert(
      {
        student_id: input.studentId,
        override: input.override,
        min_amount: minAmount,
        updated_by: user.id,
      },
      { onConflict: 'student_id' },
    );

    if (error) return { error: error.message };
  }

  await logAudit({
    action: 'update',
    module: 'lms',
    entityType: 'student_recording_access',
    entityId: input.studentId,
    entityName: `${student.first_name} ${student.last_name}`,
    details: `Recording access set to ${input.override}${
      minAmount === null ? ' (college default amount)' : ` with a KES ${minAmount.toLocaleString('en-KE')} minimum`
    }`,
    newValue: { override: input.override, min_amount: minAmount },
  });

  revalidatePath(`/dashboard/students/${input.studentId}/fees`);
  revalidatePath('/student/lms/my-learning');
  revalidatePath('/student/dashboard');

  return { success: true };
}
