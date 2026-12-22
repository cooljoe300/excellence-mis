import { createAdminClient } from '@/lib/supabase/admin';

interface AuthUserLike {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
}

export function hasVerifiedEmail(user: AuthUserLike): boolean {
  return Boolean(user.email && (user.email_confirmed_at || user.confirmed_at));
}

// Admin-registered students can exist before their profile is linked. RLS only
// lets a student read rows where profile_id = auth.uid(), so the email fallback
// has to run with the server client. Only a verified auth email may claim an
// unlinked student record.
export async function findAndLinkStudentByVerifiedEmail<T = Record<string, any>>(
  user: AuthUserLike,
  select: string
): Promise<{ data: T | null; error: string | null }> {
  if (!hasVerifiedEmail(user)) return { data: null, error: null };

  const admin = createAdminClient();
  const { data: student, error } = await admin
    .from('students')
    .select(select)
    .eq('email', user.email as string)
    .maybeSingle();

  if (error) return { data: null, error: error.message };
  if (!student) return { data: null, error: null };

  const row = student as Record<string, any>;
  if (row.profile_id && row.profile_id !== user.id) {
    // The record belongs to another account. Never expose or re-link it.
    return { data: null, error: null };
  }

  if (!row.profile_id) {
    const { error: linkError } = await admin
      .from('students')
      .update({ profile_id: user.id })
      .eq('id', row.id)
      .is('profile_id', null);

    if (linkError) return { data: null, error: linkError.message };
    row.profile_id = user.id;
  }

  return { data: row as T, error: null };
}
