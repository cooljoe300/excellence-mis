import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeEmail } from '@/lib/email';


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
  const normalizedEmail = normalizeEmail(user.email);
  if (!normalizedEmail) return { data: null, error: null };

  const { data: matches, error } = await admin
    .from('students')
    .select(select)
    .ilike('email', normalizedEmail);

  if (error) return { data: null, error: error.message };
  const student =
    ((matches ?? []) as Record<string, any>[]).find(
      (row) => normalizeEmail(row.email) === normalizedEmail
    ) ?? null;
  if (!student) return { data: null, error: null };

  const row = student as Record<string, any>;
  if (row.profile_id && row.profile_id !== user.id) {
    // The record belongs to another account. Never expose or re-link it.
    return { data: null, error: null };
  }

  if (!row.profile_id) {
    // Never attach a second student record to a login account that is already
    // linked to a different student.
    const { data: otherLinkedStudent, error: otherLinkError } = await admin
      .from('students')
      .select('id')
      .eq('profile_id', user.id)
      .neq('id', row.id)
      .limit(1)
      .maybeSingle();
    if (otherLinkError) return { data: null, error: otherLinkError.message };
    if (otherLinkedStudent) return { data: null, error: null };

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
