'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUserRole } from '@/lib/auth';
import {
  POPUP_AD_ALLOWED_TYPES,
  POPUP_AD_BUCKET,
  POPUP_AD_KEYS,
  POPUP_AD_MAX_BYTES,
  normalizePopupAdImageUrl,
  normalizePopupAdLinkUrl,
} from '@/lib/popup-ad';
import { loadPopupAdSettings } from '@/lib/popup-ad-server';

async function requireAdmin() {
  const role = await getCurrentUserRole();
  if (role !== 'superadmin' && role !== 'admin') {
    return { error: 'Only administrators can manage the popup ad.' as const };
  }
  return {};
}

function revalidatePopupAd() {
  revalidatePath('/', 'layout');
  revalidatePath('/dashboard/settings');
}

export async function getPopupAdSettings() {
  return loadPopupAdSettings();
}

export async function savePopupAdSettings(input: {
  enabled: boolean;
  imageUrl: string;
  linkUrl: string;
  altText: string;
}): Promise<{ success: true } | { error: string }> {
  const guard = await requireAdmin();
  if (guard.error) return { error: guard.error };

  const imageUrl = normalizePopupAdImageUrl(input.imageUrl ?? '');
  if (imageUrl === null) {
    return { error: 'Image URL must start with / or http(s)://.' };
  }
  if (input.enabled && !imageUrl) {
    return { error: 'Add a popup image before enabling the popup ad.' };
  }

  const linkUrl = normalizePopupAdLinkUrl(input.linkUrl ?? '');
  if (linkUrl === null) {
    return { error: 'Link URL must be empty, start with /, or be http(s)://, mailto: or tel:.' };
  }

  const altText = (input.altText ?? '').trim().slice(0, 200);

  const rows = [
    { key: POPUP_AD_KEYS.enabled, value: input.enabled ? 'true' : 'false' },
    { key: POPUP_AD_KEYS.imageUrl, value: imageUrl },
    { key: POPUP_AD_KEYS.linkUrl, value: linkUrl },
    { key: POPUP_AD_KEYS.altText, value: altText },
  ];

  try {
    const admin = createAdminClient();
    const { error } = await admin.from('system_settings').upsert(rows, { onConflict: 'key' });
    if (error) return { error: error.message };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Could not save popup ad settings.',
    };
  }

  revalidatePopupAd();
  return { success: true };
}

export async function uploadPopupAdImage(
  formData: FormData
): Promise<{ success: true; url: string } | { error: string }> {
  const guard = await requireAdmin();
  if (guard.error) return { error: guard.error };

  const file = formData.get('file');
  if (!file || typeof file === 'string' || typeof (file as File).arrayBuffer !== 'function') {
    return { error: 'Choose an image file to upload.' };
  }

  const image = file as File;
  if (!(POPUP_AD_ALLOWED_TYPES as readonly string[]).includes(image.type)) {
    return { error: 'Popup image must be JPG, PNG, or WebP.' };
  }
  if (image.size <= 0) {
    return { error: 'The selected image is empty.' };
  }
  if (image.size > POPUP_AD_MAX_BYTES) {
    return { error: 'Popup image must be 6 MB or smaller.' };
  }

  const ext = image.type === 'image/png' ? 'png' : image.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `popup-ads/popup-ad-${Date.now()}.${ext}`;

  try {
    const admin = createAdminClient();
    const bytes = await image.arrayBuffer();
    const { error: uploadError } = await admin.storage
      .from(POPUP_AD_BUCKET)
      .upload(path, bytes, { contentType: image.type, upsert: false });

    if (uploadError) {
      if (uploadError.message.toLowerCase().includes('bucket')) {
        return {
          error:
            'Popup ad uploads are not set up yet. Run migration 075_popup_ad.sql in Supabase.',
        };
      }
      return { error: uploadError.message };
    }

    const { data } = admin.storage.from(POPUP_AD_BUCKET).getPublicUrl(path);
    return { success: true, url: data.publicUrl };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'Could not upload popup image.',
    };
  }
}
