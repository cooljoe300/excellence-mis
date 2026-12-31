'use server';

import { randomUUID } from 'node:crypto';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';
import {
  ANNOUNCEMENT_IMAGE_BUCKET,
  readValidatedAnnouncementImage,
} from '@/lib/announcement-image';

export type AnnouncementType = 'info' | 'success' | 'warning' | 'error' | 'system';
export type AnnouncementAudience = 'students' | 'staff' | 'everyone';

export interface Announcement {
  id: string;
  title: string;
  message: string;
  image_url?: string | null;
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
  imageUrl?: string | null;
  type: AnnouncementType;
  audience: AnnouncementAudience;
  expiresAt?: string | null;
}

function normalizeAnnouncementImageUrl(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  if (/^https?:\/\//i.test(value)) return value;
  return null;
}

function announcementImageError(error: { message?: string } | null): string | null {
  const message = error?.message ?? '';
  if (message.includes('image_url') || message.toLowerCase().includes('column')) {
    return 'Announcement image uploads are not set up yet. Run migration 088_announcement_images.sql in Supabase.';
  }
  return null;
}

export async function uploadAnnouncementImage(
  formData: FormData
): Promise<{ success: true; url: string } | { error: string }> {
  const { supabase, user } = await getCurrentUser();
  if (!user) return { error: 'User not authenticated' };

  const role = await getCurrentRole(supabase, user.id);
  if (!MANAGER_ROLES.includes(role)) {
    return { error: 'You do not have permission to upload announcement images' };
  }

  const file = formData.get('file');
  if (!file || typeof file === 'string') {
    return { error: 'Choose an image file to upload.' };
  }

  const validated = await readValidatedAnnouncementImage(file as File);
  if ('error' in validated) return { error: validated.error };

  const path = `announcements/announcement-${Date.now()}-${randomUUID().slice(0, 8)}.${validated.ext}`;

  try {
    const admin = createAdminClient();
    const { error: uploadError } = await admin.storage
      .from(ANNOUNCEMENT_IMAGE_BUCKET)
      .upload(path, validated.bytes, { contentType: validated.type, upsert: false });

    if (uploadError) {
      if (uploadError.message.toLowerCase().includes('bucket')) {
        return {
          error:
            'Announcement image uploads are not set up yet. Run migration 088_announcement_images.sql in Supabase.',
        };
      }
      return { error: uploadError.message };
    }

    const { data } = admin.storage.from(ANNOUNCEMENT_IMAGE_BUCKET).getPublicUrl(path);
    return { success: true, url: data.publicUrl };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Could not upload the announcement image.',
    };
  }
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

  const imageUrl = normalizeAnnouncementImageUrl(input.imageUrl);
  if (input.imageUrl?.trim() && !imageUrl) {
    return { success: false, error: 'Announcement image URL is invalid.' };
  }

  const { error } = await supabase.from('announcements').insert({
    title,
    message,
    image_url: imageUrl,
    type,
    target_roles: targetRoles,
    expires_at: expiresAt,
    created_by: user.id,
  });

  if (error) {
    console.error('Error creating announcement:', error);
    return { success: false, error: announcementImageError(error) ?? error.message };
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

  const { data: existing } = await supabase
    .from('announcements')
    .select('image_url')
    .eq('id', announcementId)
    .maybeSingle();

  const { error } = await supabase.from('announcements').delete().eq('id', announcementId);

  if (error) {
    console.error('Error deleting announcement:', error);
    return { success: false, error: error.message };
  }

  // Best-effort cleanup of an uploaded announcement image.
  const imageUrl = (existing as { image_url?: string | null } | null)?.image_url ?? null;
  const marker = `/storage/v1/object/public/${ANNOUNCEMENT_IMAGE_BUCKET}/`;
  const markerIndex = imageUrl?.indexOf(marker) ?? -1;
  if (imageUrl && markerIndex >= 0) {
    const path = decodeURIComponent(imageUrl.slice(markerIndex + marker.length));
    if (path.startsWith('announcements/')) {
      try {
        const admin = createAdminClient();
        await admin.storage.from(ANNOUNCEMENT_IMAGE_BUCKET).remove([path]);
      } catch {
        // Ignore cleanup failures; the announcement itself was deleted.
      }
    }
  }

  revalidatePath('/dashboard/announcements');
  return { success: true };
}
