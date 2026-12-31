'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient, findAuthUserByEmail } from '@/lib/supabase/admin';
import { normalizeEmail } from '@/lib/email';
import { findProfileByEmail } from '@/lib/student-email';
import type { UserRole } from '@/lib/types';
import { logAudit } from '@/lib/audit-logger';

const VALID_ROLES: UserRole[] = ['superadmin', 'admin', 'staff', 'teacher', 'student'];

interface RoleChangeLog {
  userId: string;
  previousRole: string;
  newRole: string;
  changedBy: string;
  reason?: string;
}

async function logRoleChange(data: RoleChangeLog) {
  // Use the centralized audit logger
  await logAudit({
    action: 'change_role',
    module: 'users',
    entityType: 'user',
    entityId: data.userId,
    details: `Role changed from ${data.previousRole} to ${data.newRole}${data.reason ? ': ' + data.reason : ''}`,
    previousValue: { role: data.previousRole },
    newValue: { role: data.newRole },
  });
}

function isValidRole(value: string): value is UserRole {
  return VALID_ROLES.includes(value as UserRole);
}

async function assertCanManageTarget(
  adminClient: ReturnType<typeof createAdminClient>,
  callerRole: string,
  targetUserId: string
): Promise<{ error: string | null; targetRole: string | null }> {
  const { data: targetProfile, error } = await adminClient
    .from('profiles')
    .select('role')
    .eq('id', targetUserId)
    .maybeSingle();

  if (error) return { error: error.message, targetRole: null };
  if (!targetProfile) return { error: 'User not found.', targetRole: null };

  const targetRole = String(targetProfile.role);
  if (targetRole === 'superadmin' && callerRole !== 'superadmin') {
    return { error: 'Only superadmins can manage a superadmin account.', targetRole };
  }
  return { error: null, targetRole };
}

export interface ManagedUserRow {
  id: string;
  full_name: string | null;
  email: string | null;
  role: UserRole;
  can_teach: boolean | null;
  created_at: string;
}

async function requireSuperadmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return { error: 'You must be signed in.', userId: null as string | null, role: null as string | null };

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (error) return { error: error.message, userId: user.id, role: null as string | null };
  if (profile?.role !== 'superadmin') {
    return { error: 'Only superadmins can perform this action.', userId: user.id, role: (profile?.role as string | null) ?? null };
  }
  return { error: null, userId: user.id, role: 'superadmin' as string | null };
}

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return { error: 'You must be signed in.', userId: null as string | null, role: null as string | null };

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (error) return { error: error.message, userId: user.id, role: null as string | null };
  if (profile?.role !== 'superadmin' && profile?.role !== 'admin') {
    return { error: 'Only admins can manage user roles.', userId: user.id, role: null as string | null };
  }
  return { error: null, userId: user.id, role: profile.role as string };
}

export async function getManagedUsers() {
  const gate = await requireAdmin();
  if (gate.error) throw new Error(gate.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, email, role, can_teach, created_at')
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);

  const rows = (data ?? []).filter((row) => isValidRole(String(row.role))).map((row) => ({
    id: row.id as string,
    full_name: row.full_name as string | null,
    email: row.email as string | null,
    role: row.role as UserRole,
    can_teach: row.can_teach as boolean | null,
    created_at: row.created_at as string,
  }));

  // Filter out profiles that have linked student records
  const profilesWithStudents = await supabase
    .from('students')
    .select('profile_id')
    .not('profile_id', 'is', null);

  const studentProfileIds = new Set(
    (profilesWithStudents.data ?? []).map((s) => s.profile_id)
  );

  const filteredRows = rows.filter((row) => !studentProfileIds.has(row.id));

  return filteredRows as ManagedUserRow[];
}

export async function createUser(formData: {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  temporaryPassword: string;
  role: string;
}) {
  const gate = await requireAdmin();
  if (gate.error) return { error: gate.error };

  const { firstName, lastName, email, phone, temporaryPassword, role } = formData;

  // Validate role
  if (!isValidRole(role)) return { error: 'Invalid role selected.' };

  // Only superadmin can assign superadmin role
  if (role === 'superadmin') {
    const superadminGate = await requireSuperadmin();
    if (superadminGate.error) return { error: 'Only superadmins can assign the superadmin role.' };
  }

  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return { error: 'Enter a valid email address.' };

  const admin = createAdminClient();

  // Check if email already exists in auth.users (paginated across all users)
  const { user: existingAuthUser } = await findAuthUserByEmail(admin, normalizedEmail);
  if (existingAuthUser) {
    return { error: 'A user with this email already exists in the authentication system. Please edit the existing user instead.' };
  }

  // Check if email already exists in profiles (case-insensitive)
  const { profile: existingProfile, error: profileLookupError } = await findProfileByEmail(admin,
    normalizedEmail);
  if (profileLookupError) {
    return { error: `Could not check existing users: ${profileLookupError}` };
  }

  if (existingProfile) {
    return { error: 'A user with this email already exists. Please edit the existing user instead.' };
  }

  // Create auth user
  const { data: authData, error: authError } = await ((admin as any).auth.admin).createUser({
    email: normalizedEmail,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: {
      full_name: `${firstName} ${lastName}`.trim(),
      role,
    },
  });

  if (authError) {
    console.error('Auth user creation error:', authError);
    return { error: authError.message };
  }
  
  if (!authData.user) {
    console.error('Auth user creation failed: no user returned');
    return { error: 'Failed to create user account.' };
  }

  console.log('Auth user created with ID:', authData.user.id);

  // The auth trigger creates a basic profile from user_metadata, and staff have
  // no privileges to promote roles from a session client. Upsert with the
  // server client so the intended role is written reliably.
  const { error: profileError } = await admin
    .from('profiles')
    .upsert(
      {
        id: authData.user.id,
        email: normalizedEmail,
        full_name: `${firstName} ${lastName}`.trim(),
        role,
        phone: phone || null,
        must_change_password: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );

  if (profileError) {
    console.error('Profile operation error:', profileError);
    // Rollback auth user creation if profile operation fails
    await ((admin as any).auth.admin).deleteUser(authData.user.id);
    return { error: `Failed to create profile: ${profileError.message}` };
  }

  revalidatePath('/dashboard/users');
  revalidatePath('/dashboard');

  return { 
    success: true, 
    userId: authData.user.id,
    email: normalizedEmail,
    fullName: `${firstName} ${lastName}`.trim(),
    role,
  };
}

export async function updateUserRole(userId: string, role: string, reason?: string) {
  const gate = await requireAdmin();
  if (gate.error) return { error: gate.error };
  if (!userId) return { error: 'User id is required.' };
  if (!isValidRole(role)) return { error: 'Invalid role selected.' };

  // Only superadmin can assign superadmin role
  if (role === 'superadmin') {
    const superadminGate = await requireSuperadmin();
    if (superadminGate.error) return { error: 'Only superadmins can assign the superadmin role.' };
  }

  const adminClient = createAdminClient();
  const targetCheck = await assertCanManageTarget(adminClient, gate.role ?? '', userId);
  if (targetCheck.error) return { error: targetCheck.error };
  const currentRole = targetCheck.targetRole ?? '';

  if (gate.userId === userId && role !== currentRole) {
    return { error: 'You cannot change your own role while signed in.' };
  }
  if (currentRole === role) {
    return { success: true };
  }

  const userRes = await ((adminClient as any).auth.admin).getUserById(userId);
  if (userRes.error || !userRes.data.user) {
    return { error: userRes.error?.message ?? 'User account not found in auth.' };
  }

  // Prevent removing the last administrator/superadmin
  if (
    (currentRole === 'admin' || currentRole === 'superadmin') &&
    role !== 'admin' &&
    role !== 'superadmin'
  ) {
    const { count, error: countError } = await adminClient
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .in('role', ['admin', 'superadmin']);

    if (countError) return { error: countError.message };
    if ((count ?? 0) <= 1) {
      return { error: 'Cannot remove the last administrator. At least one admin must remain.' };
    }
  }

  if (currentRole === 'superadmin' && role !== 'superadmin') {
    const { count, error: countError } = await adminClient
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'superadmin');

    if (countError) return { error: countError.message };
    if ((count ?? 0) <= 1) {
      return { error: 'Cannot remove the last superadmin. At least one superadmin must remain.' };
    }
  }

  const { error: profileError } = await adminClient
    .from('profiles')
    .update({ role })
    .eq('id', userId);
  if (profileError) return { error: profileError.message };

  const currentMeta = (userRes.data.user.user_metadata ?? {}) as Record<string, unknown>;
  const metadataResult = await ((adminClient as any).auth.admin).updateUserById(userId, {
    user_metadata: {
      ...currentMeta,
      role,
    },
  });
  if (metadataResult.error) {
    // Roll back profile role so metadata and profile stay in sync.
    await adminClient.from('profiles').update({ role: currentRole }).eq('id', userId);
    return { error: metadataResult.error.message };
  }

  // Log the role change
  try {
    if (gate.userId) {
      await logRoleChange({
        userId,
        previousRole: currentRole,
        newRole: role,
        changedBy: gate.userId,
        reason,
      });
    }
  } catch (logError) {
    // Log error but don't fail the role change
    console.error('Failed to log role change:', logError);
  }

  revalidatePath('/dashboard/users');
  revalidatePath('/dashboard/settings');
  revalidatePath('/dashboard');

  return { success: true };
}

export async function resetUserPassword(userId: string, temporaryPassword: string) {
  const gate = await requireAdmin();
  if (gate.error) return { error: gate.error };
  if (!userId) return { error: 'User id is required.' };
  if (!temporaryPassword || temporaryPassword.length < 6) {
    return { error: 'Password must be at least 6 characters.' };
  }

  const adminClient = createAdminClient();
  const targetCheck = await assertCanManageTarget(adminClient, gate.role ?? '', userId);
  if (targetCheck.error) return { error: targetCheck.error };

  // Update auth user password
  const { error: authError } = await ((adminClient as any).auth.admin).updateUserById(userId, {
    password: temporaryPassword,
  });

  if (authError) return { error: authError.message };

  // Set must_change_password to true
  const { error: profileError } = await adminClient
    .from('profiles')
    .update({ must_change_password: true, updated_at: new Date().toISOString() })
    .eq('id', userId);

  if (profileError) return { error: profileError.message };

  revalidatePath('/dashboard/users');

  return { success: true };
}

export async function forcePasswordChange(userId: string) {
  const gate = await requireAdmin();
  if (gate.error) return { error: gate.error };
  if (!userId) return { error: 'User id is required.' };

  const adminClient = createAdminClient();
  const targetCheck = await assertCanManageTarget(adminClient, gate.role ?? '', userId);
  if (targetCheck.error) return { error: targetCheck.error };

  // Set must_change_password to true
  const { error: profileError } = await adminClient
    .from('profiles')
    .update({ must_change_password: true, updated_at: new Date().toISOString() })
    .eq('id', userId);

  if (profileError) return { error: profileError.message };

  revalidatePath('/dashboard/users');

  return { success: true };
}

export async function deleteUser(userId: string) {
  const gate = await requireAdmin();
  if (gate.error) return { error: gate.error };
  if (!userId) return { error: 'User id is required.' };

  // Prevent deleting own account
  if (gate.userId === userId) {
    return { error: 'You cannot delete your own account while logged in.' };
  }

  const adminClient = createAdminClient();
  const targetCheck = await assertCanManageTarget(adminClient, gate.role ?? '', userId);
  if (targetCheck.error) return { error: targetCheck.error };

  // Get user info
  const { data: user, error: userError } = await adminClient
    .from('profiles')
    .select('role, full_name')
    .eq('id', userId)
    .single();

  if (userError || !user) {
    return { error: 'User not found.' };
  }

  // Prevent deleting the last admin/superadmin
  if (user.role === 'admin' || user.role === 'superadmin') {
    const { count: adminCount, error: adminCountError } = await adminClient
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .in('role', ['admin', 'superadmin']);

    if (adminCountError) return { error: adminCountError.message };
    if ((adminCount ?? 0) <= 1) {
      return { error: 'The last administrator account cannot be deleted.' };
    }
  }

  if (user.role === 'superadmin') {
    const { count: superCount, error: superCountError } = await adminClient
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'superadmin');

    if (superCountError) return { error: superCountError.message };
    if ((superCount ?? 0) <= 1) {
      return { error: 'The last Super Admin account cannot be deleted.' };
    }
  }

  // Check for associated records
  const checks = await Promise.all([
    adminClient.from('students').select('id').eq('profile_id', userId).limit(1),
    adminClient.from('profiles').select('id').eq('id', userId).limit(1),
  ]);

  const hasStudentRecords = checks[0].data && checks[0].data.length > 0;

  if (hasStudentRecords) {
    // Use soft delete instead - mark as inactive
    const { error: updateError } = await adminClient
      .from('profiles')
      .update({ 
        role: 'inactive',
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);

    if (updateError) return { error: updateError.message };

    // Also update auth user metadata and disable the account
    const authUserResult = await ((adminClient as any).auth.admin).getUserById(userId);
    if (authUserResult.data?.user) {
      const currentMeta = (authUserResult.data.user.user_metadata ?? {}) as Record<string, unknown>;
      await ((adminClient as any).auth.admin).updateUserById(userId, {
        user_metadata: {
          ...currentMeta,
          role: 'inactive',
        },
        // Block sign-in for the disabled account (10 years).
        ban_duration: '87600h',
      });
    }

    revalidatePath('/dashboard/users');
    revalidatePath('/dashboard');
    return { success: true, softDeleted: true };
  }

  // Hard delete if no associated records
  const { error: deleteError } = await adminClient
    .from('profiles')
    .delete()
    .eq('id', userId);

  if (deleteError) return { error: deleteError.message };

  // Delete auth user
  const { error: authDeleteError } = await ((adminClient as any).auth.admin).deleteUser(userId);
  if (authDeleteError) {
    console.error('Failed to delete auth user:', authDeleteError);
    // Continue anyway - profile is deleted
  }

  revalidatePath('/dashboard/users');
  revalidatePath('/dashboard');

  return { success: true };
}

