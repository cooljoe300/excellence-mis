/** Normalise a Kenyan phone number (or already international number) for wa.me links. */
export function normalizeWhatsAppPhone(phone: string | null | undefined): string {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) {
    digits = `254${digits.slice(1)}`;
  } else if (digits.startsWith('2540')) {
    digits = `254${digits.slice(4)}`;
  } else if (digits.length === 9) {
    digits = `254${digits}`;
  }

  return digits;
}

export function buildWhatsAppChatUrl(
  phone: string | null | undefined,
  message?: string | null
): string | null {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return null;

  const text = (message ?? '').trim();
  return `https://wa.me/${normalized}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function whatsAppGreeting(name: string | null | undefined): string {
  const firstName = (name ?? '').trim().split(/\s+/)[0] ?? '';
  return firstName ? `Hello ${firstName},` : '';
}
