export const ANNOUNCEMENT_IMAGE_BUCKET = 'site-assets';
export const ANNOUNCEMENT_IMAGE_MAX_BYTES = 6 * 1024 * 1024;
export const ANNOUNCEMENT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface AnnouncementImageFileLike {
  name?: string;
  type?: string;
  size?: number;
  arrayBuffer?: () => Promise<ArrayBuffer>;
}

export function validateAnnouncementImage(
  file: AnnouncementImageFileLike | null | undefined
): string | null {
  if (!file || typeof file.arrayBuffer !== 'function') {
    return 'Choose an image file to upload.';
  }
  if (!(ANNOUNCEMENT_IMAGE_TYPES as readonly string[]).includes(file.type ?? '')) {
    return 'Announcement image must be JPG, PNG, or WebP.';
  }
  if (typeof file.size !== 'number' || file.size <= 0) {
    return 'The selected image is empty.';
  }
  if (file.size > ANNOUNCEMENT_IMAGE_MAX_BYTES) {
    return 'Announcement image must be 6 MB or smaller.';
  }
  return null;
}

function matchesImageSignature(type: string, bytes: Uint8Array): boolean {
  if (type === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (type === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (type === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

/** Validates metadata and file bytes before uploading an announcement image. */
export async function readValidatedAnnouncementImage(
  file: AnnouncementImageFileLike
): Promise<{ bytes: Uint8Array; type: string; ext: string; size: number } | { error: string }> {
  const validationError = validateAnnouncementImage(file);
  if (validationError) return { error: validationError };

  const type = file.type as string;
  const bytes = new Uint8Array(await file.arrayBuffer!());
  if (bytes.byteLength <= 0) return { error: 'The selected image is empty.' };
  if (bytes.byteLength > ANNOUNCEMENT_IMAGE_MAX_BYTES) {
    return { error: 'Announcement image must be 6 MB or smaller.' };
  }
  if (!matchesImageSignature(type, bytes)) {
    return {
      error:
        'The uploaded file does not look like a valid JPG, PNG, or WebP image. Please choose an actual image.',
    };
  }

  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  return { bytes, type, ext, size: bytes.byteLength };
}
