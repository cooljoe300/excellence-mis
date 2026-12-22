import type { UserRole } from '@/lib/types';

// Supabase v2 User type
export interface SupabaseUser {
  id: string;
  email?: string;
  user_metadata: Record<string, unknown>;
  aud: string;
  created_at: string;
  updated_at?: string;
}

export function getRoleFromMetadata(metadata: Record<string, unknown> | undefined): UserRole | null {
  const metaRole = metadata?.role;
  if (metaRole === 'superadmin' || metaRole === 'admin' || metaRole === 'staff' || metaRole === 'teacher' || metaRole === 'student') {
    return metaRole;
  }
  return null;
}

export function getRoleFromUser(user: SupabaseUser): UserRole | null {
  return getRoleFromMetadata(user.user_metadata);
}

export async function getCurrentUserRole(): Promise<UserRole | null> {
  const { createClient } = await import('@/lib/supabase/server');
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return null;

  // Authorization must use the database profile role. user_metadata is
  // editable by the signed-in user through Supabase Auth and must never grant
  // staff/admin privileges.
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (error || !profile) return null;

  const role = profile.role;
  if (role === 'superadmin' || role === 'admin' || role === 'staff' || role === 'teacher' || role === 'student' || role === 'inactive') {
    return role;
  }
  
  // Return null if role cannot be determined - do NOT default to staff
  // This prevents unauthorized access when role is missing
  return null;
}

export function isSelfRegisteredStudent(student: { registration_source: string | null }) {
  return student.registration_source === 'self_registered';
}

export function getRegistrationSourceLabel(source: string | null): string {
  if (source === 'self_registered') return 'Self Registered';
  if (source === 'staff_registered') return 'Registered by Staff';
  return 'Unknown';
}
