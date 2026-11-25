'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';

export type AnnouncementType = 'info' | 'success' | 'warning' | 'error' | 'system';
export type AnnouncementAudience = 'students' | 'staff' | 'everyone';

export interface Announcement {
  id: string;
  title: string;
  message: string;
  type: AnnouncementType;
  target_roles: string[];
  active: boolean;
  publish_at: string;
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
}

const STAFF_ROLES = ['superadmin', 'admin', 'staff', 'teacher'];
const MANAGER_ROLES = ['superadmin', 'admin', 'staff'];
const ALL_ROLES = ['student', 'teacher', 'staff', 'admin', 'superadmin'];

const AUDIENCE_ROLES: Record<AnnouncementAudience, string[]> = {
  students: ['student'],
  staff: ['teacher', 'staff', 'admin', 'superadmin'],
  everyone: ALL_ROLES,
};

async function getCurrentUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

async function getCurrentRole(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
) {
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle();
  return (profile?.role as string | undefined) ?? 'student';
}

/** Published announcements this user has not dismissed yet, newest first. */
export async function getUnreadAnnouncementsForCurrentUser(
  limit = 5
): Promise<Announcement[]> {
  const { supabase, user } = await getCurrentUser();
  if (!user) return [];

  const role = await getCurrentRole(supabase, user.id);
  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from('announcements')
    .select('*')
    .eq('active', true)
    .lte('publish_at', now)
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .contains('target_roles', [role])
    .order('publish_at', { ascending: false })
    .limit(limit);

  if (error) {
    console.error('Error fetching announcements:', error);
    return [];
  }

  const announcements = (data as Announcement[]) || [];
  if (announcements.length === 0) return [];

  const ids = announcements.map((announcement) => announcement.id);
  const { data: reads } = await supabase
    .from('announcement_reads')
    .select('announcement_id')
    .eq('user_id', user.id)
    .in('announcement_id', ids);

  const readIds = new Set((reads || []).map((row) => row.announcement_id));
  return announcements.filter((announcement) => !readIds.has(announcement.id));
}

export async function markAnnouncementsRead(announcementIds: string[]) {
  if (announcementIds.length === 0) return { success: true };

  const { supabase, user } = await getCurrentUser();
  if (!user) return { success: false, error: 'User not authenticated' };

  const rows = announcementIds.map((announcementId) => ({
    announcement_id: announcementId,
    user_id: user.id,
  }));

  const { error } = await supabase
    .from('announcement_reads')
    .upsert(rows, { onConflict: 'announcement_id,user_id', ignoreDuplicates: true });

  if (error) {
    console.error('Error marking announcements as read:', error);
    return { success: false, error: 'Failed to mark announcements as read' };
  }

  return { success: true };
}

export async function getAnnouncements(): Promise<Announcement[]> {
  const { supabase, user } = await getCurrentUser();
  if (!user) return [];

  const role = await getCurrentRole(supabase, user.id);
  if (!STAFF_ROLES.includes(role)) return [];

  const { data, error } = await supabase
    .from('announcements')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching announcements:', error);
    return [];
  }

  return (data as Announcement[]) || [];
}

export interface CreateAnnouncementInput {
  title: string;
  message: string;
  type: AnnouncementType;
  audience: AnnouncementAudience;
  expiresAt?: string | null;
}

export async function createAnnouncement(input: CreateAnnouncementInput) {
  const { supabase, user } = await getCurrentUser();
  if (!user) return { success: false, error: 'User not authenticated' };

  const role = await getCurrentRole(supabase, user.id);
  if (!MANAGER_ROLES.includes(role)) {
    return { success: false, error: 'You do not have permission to publish announcements' };
  }

  const title = input.title?.trim() ?? '';
  const message = input.message?.trim() ?? '';
  if (!title) return { success: false, error: 'Enter a title.' };
  if (title.length > 120) return { success: false, error: 'Keep the title under 120 characters.' };
  if (!message) return { success: false, error: 'Enter a message.' };
  if (message.length > 2000) {
    return { success: false, error: 'Keep the message under 2000 characters.' };
  }

  const types: AnnouncementType[] = ['info', 'success', 'warning', 'error', 'system'];
  const type = types.includes(input.type) ? input.type : 'info';
  const targetRoles = AUDIENCE_ROLES[input.audience] ?? AUDIENCE_ROLES.students;

  let expiresAt: string | null = null;
  if (input.expiresAt) {
    const parsed = new Date(`${input.expiresAt}T23:59:59`);
    if (Number.isNaN(parsed.getTime())) {
      return { success: false, error: 'Enter a valid expiry date.' };
    }
    expiresAt = parsed.toISOString();
  }

  const { error } = await supabase.from('announcements').insert({
    title,
    message,
    type,
    target_roles: targetRoles,
    expires_at: expiresAt,
    created_by: user.id,
  });

  if (error) {
    console.error('Error creating announcement:', error);
    return { success: false, error: error.message };
  }

  revalidatePath('/dashboard/announcements');
  return { success: true };
}

export async function setAnnouncementActive(announcementId: string, active: boolean) {
  const { supabase, user } = await getCurrentUser();
  if (!user) return { success: false, error: 'User not authenticated' };

  const role = await getCurrentRole(supabase, user.id);
  if (!MANAGER_ROLES.includes(role)) {
    return { success: false, error: 'You do not have permission to update announcements' };
  }

  const { error } = await supabase
    .from('announcements')
    .update({ active })
    .eq('id', announcementId);

  if (error) {
    console.error('Error updating announcement:', error);
    return { success: false, error: error.message };
  }

  revalidatePath('/dashboard/announcements');
  return { success: true };
}

export async function deleteAnnouncement(announcementId: string) {
  const { supabase, user } = await getCurrentUser();
  if (!user) return { success: false, error: 'User not authenticated' };

  const role = await getCurrentRole(supabase, user.id);
  if (!MANAGER_ROLES.includes(role)) {
    return { success: false, error: 'You do not have permission to delete announcements' };
  }

  const { error } = await supabase.from('announcements').delete().eq('id', announcementId);

  if (error) {
    console.error('Error deleting announcement:', error);
    return { success: false, error: error.message };
  }

  revalidatePath('/dashboard/announcements');
  return { success: true };
}
