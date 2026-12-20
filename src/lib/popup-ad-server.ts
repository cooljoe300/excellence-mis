import { createAdminClient } from '@/lib/supabase/admin';
import {
  DEFAULT_POPUP_AD,
  POPUP_AD_KEYS,
  isExternalPopupAdLink,
  normalizePopupAdImageUrl,
  normalizePopupAdLinkUrl,
  type PopupAdSettings,
} from '@/lib/popup-ad';

export { isExternalPopupAdLink };

export async function loadPopupAdSettings(): Promise<PopupAdSettings> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('system_settings')
      .select('key, value, updated_at')
      .in('key', Object.values(POPUP_AD_KEYS));

    if (error || !data || data.length === 0) {
      return DEFAULT_POPUP_AD;
    }

    const byKey = new Map<string, { value: string; updated_at: string | null }>();
    for (const row of data as Array<{ key: string; value: string | null; updated_at: string | null }>) {
      byKey.set(row.key, { value: row.value ?? '', updated_at: row.updated_at ?? null });
    }

    const enabledRaw = byKey.get(POPUP_AD_KEYS.enabled)?.value;
    const imageRaw = byKey.get(POPUP_AD_KEYS.imageUrl)?.value;
    const linkRaw = byKey.get(POPUP_AD_KEYS.linkUrl)?.value;
    const altRaw = byKey.get(POPUP_AD_KEYS.altText)?.value;

    const imageUrl =
      imageRaw === undefined
        ? DEFAULT_POPUP_AD.imageUrl
        : (normalizePopupAdImageUrl(imageRaw) ?? DEFAULT_POPUP_AD.imageUrl);
    const linkUrl =
      linkRaw === undefined
        ? DEFAULT_POPUP_AD.linkUrl
        : (normalizePopupAdLinkUrl(linkRaw) ?? DEFAULT_POPUP_AD.linkUrl);

    const timestamps = Array.from(byKey.values())
      .map((entry) => entry.updated_at)
      .filter((value): value is string => Boolean(value))
      .sort();

    return {
      enabled: enabledRaw === undefined ? DEFAULT_POPUP_AD.enabled : enabledRaw === 'true',
      imageUrl,
      linkUrl,
      altText:
        altRaw === undefined
          ? DEFAULT_POPUP_AD.altText
          : altRaw.trim() || DEFAULT_POPUP_AD.altText,
      isDefault: false,
      updatedAt: timestamps.length > 0 ? timestamps[timestamps.length - 1] : null,
    };
  } catch (error) {
    console.error('[popup-ad] Could not load popup ad settings:', error);
    return DEFAULT_POPUP_AD;
  }
}
