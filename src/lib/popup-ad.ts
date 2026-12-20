export const POPUP_AD_KEYS = {
  enabled: 'popup_ad_enabled',
  imageUrl: 'popup_ad_image_url',
  linkUrl: 'popup_ad_link_url',
  altText: 'popup_ad_alt_text',
} as const;

export const POPUP_AD_BUCKET = 'site-assets';
export const POPUP_AD_MAX_BYTES = 6 * 1024 * 1024;
export const POPUP_AD_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const DEFAULT_POPUP_AD_IMAGE = '/ads/january-2027-intake.webp';
export const DEFAULT_POPUP_AD_LINK = '/apply';
export const DEFAULT_POPUP_AD_ALT = 'January 2027 Intake Now Open — apply today';

export interface PopupAdSettings {
  enabled: boolean;
  imageUrl: string;
  linkUrl: string;
  altText: string;
  /** True when no custom settings row exists and defaults are being used. */
  isDefault: boolean;
  updatedAt: string | null;
}

export const DEFAULT_POPUP_AD: PopupAdSettings = {
  enabled: true,
  imageUrl: DEFAULT_POPUP_AD_IMAGE,
  linkUrl: DEFAULT_POPUP_AD_LINK,
  altText: DEFAULT_POPUP_AD_ALT,
  isDefault: true,
  updatedAt: null,
};

export function normalizePopupAdImageUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  if (/^https?:\/\//i.test(value)) return value;
  return null;
}

export function normalizePopupAdLinkUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^(mailto:|tel:)/i.test(value)) return value;
  return null;
}

export function isExternalPopupAdLink(url: string): boolean {
  return /^(https?:\/\/|mailto:|tel:)/i.test(url.trim());
}
