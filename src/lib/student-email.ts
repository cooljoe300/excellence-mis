import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeEmail } from '@/lib/email';

type AdminClient = ReturnType<typeof createAdminClient>;

export interface StudentEmailRow {
  id: string;
  email: string | null;
  profile_id: string | null;
  admission_number: string | null;
  student_number: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
}

export interface ProfileEmailRow {
  id: string;
  email: string | null;
  role: string | null;
}

const STUDENT_EMAIL_COLUMNS =
  'id, email, profile_id, admission_number, student_number, first_name, last_name, phone';

/**
 * Finds every student record whose email matches the supplied address,
 * ignoring case and surrounding whitespace. We compare in JS as well because
 * SQL ILIKE treats `_` and `%` as wildcards and older rows may not be
 * normalised yet.
 */
export async function findStudentsByEmail(
  admin: AdminClient,
  email: string | null | undefined
): Promise<{ students: StudentEmailRow[]; error: string | null }> {
  const normalized = normalizeEmail(email);
  if (!normalized) return { students: [], error: null };

  const { data, error } = await admin
    .from('students')
    .select(STUDENT_EMAIL_COLUMNS)
    .ilike('email', normalized);
  if (error) return { students: [], error: error.message };

  const students = ((data ?? []) as StudentEmailRow[]).filter(
    (row) => normalizeEmail(row.email) === normalized
  );
  return { students, error: null };
}

export async function findStudentByEmail(
  admin: AdminClient,
  email: string | null | undefined
): Promise<{ student: StudentEmailRow | null; error: string | null }> {
  const { students, error } = await findStudentsByEmail(admin, email);
  return { student: students[0] ?? null, error };
}

export async function findProfileByEmail(
  admin: AdminClient,
  email: string | null | undefined
): Promise<{ profile: ProfileEmailRow | null; error: string | null }> {
  const normalized = normalizeEmail(email);
  if (!normalized) return { profile: null, error: null };

  const { data, error } = await admin
    .from('profiles')
    .select('id, email, role')
    .ilike('email', normalized);
  if (error) return { profile: null, error: error.message };

  const profile = ((data ?? []) as ProfileEmailRow[]).find(
    (row) => normalizeEmail(row.email) === normalized
  );
  return { profile: profile ?? null, error: null };
}
