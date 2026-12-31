import { randomUUID } from 'node:crypto';
import {
  ADMISSION_RESULT_SLIP_MAX_BYTES,
  ADMISSION_RESULT_SLIP_TYPES,
} from '@/lib/admissions-constants';

const ALLOWED_TYPES = new Set<string>(ADMISSION_RESULT_SLIP_TYPES);

export interface ResultSlipFileLike {
  name?: string;
  type?: string;
  size?: number;
  arrayBuffer?: () => Promise<ArrayBuffer>;
}

/** Basic validation shared by the wizard and the server action. */
export function validateRetakeResultSlip(file: ResultSlipFileLike | null | undefined): string | null {
  if (!file || typeof file.arrayBuffer !== 'function') {
    return 'Upload your result slip to continue with a retake application.';
  }
  if (!ALLOWED_TYPES.has(file.type ?? '')) {
    return 'Result slip must be a JPG, PNG, WebP image or a PDF file.';
  }
  if (typeof file.size !== 'number' || file.size <= 0) {
    return 'The selected result slip file is empty.';
  }
  if (file.size > ADMISSION_RESULT_SLIP_MAX_BYTES) {
    return 'Result slip must be 4 MB or smaller.';
  }
  return null;
}

function matchesSignature(type: string, bytes: Uint8Array): boolean {
  if (type === 'application/pdf') {
    return (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  }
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

/**
 * Checks the file header so a renamed HTML/script file cannot masquerade as an
 * image or PDF, then returns the bytes for upload.
 */
export async function readValidatedResultSlip(
  file: ResultSlipFileLike
): Promise<{ bytes: Uint8Array; type: string; size: number; name: string } | { error: string }> {
  const validationError = validateRetakeResultSlip(file);
  if (validationError) return { error: validationError };

  const type = file.type as string;
  const buffer = await file.arrayBuffer!();
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength <= 0) return { error: 'The selected result slip file is empty.' };
  if (bytes.byteLength > ADMISSION_RESULT_SLIP_MAX_BYTES) {
    return { error: 'Result slip must be 4 MB or smaller.' };
  }
  if (!matchesSignature(type, bytes)) {
    return {
      error:
        'The uploaded file does not look like a valid JPG, PNG, WebP image or PDF. Please upload your actual result slip.',
    };
  }

  const safeName = (file.name ?? 'result-slip')
    .replace(/[\\/]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 180) || 'result-slip';

  return { bytes, type, size: bytes.byteLength, name: safeName };
}

export function buildRetakeResultSlipPath(type: string) {
  const ext =
    type === 'image/png'
      ? 'png'
      : type === 'image/webp'
        ? 'webp'
        : type === 'application/pdf'
          ? 'pdf'
          : 'jpg';
  return `retake-result-slips/${new Date().getUTCFullYear()}/${randomUUID()}.${ext}`;
}
