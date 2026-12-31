import { MessageCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { buildWhatsAppChatUrl, whatsAppGreeting } from '@/lib/whatsapp-chat';

export function WhatsAppChatButton({
  phone,
  name,
  message,
  variant = 'button',
  showLabel = true,
  className,
}: {
  phone: string | null | undefined;
  name?: string | null;
  message?: string | null;
  variant?: 'button' | 'icon';
  showLabel?: boolean;
  className?: string;
}) {
  const href = buildWhatsAppChatUrl(phone, message ?? whatsAppGreeting(name));
  if (!href) return null;

  const displayName = (name ?? '').trim() || 'this contact';
  const label = `Chat with ${displayName} on WhatsApp`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={label}
      aria-label={label}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 font-semibold transition-colors',
        variant === 'button'
          ? 'rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-700 hover:bg-emerald-100'
          : 'h-8 w-8 rounded-lg text-slate-500 hover:bg-emerald-50 hover:text-emerald-600',
        className
      )}
    >
      <MessageCircle className={variant === 'button' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      {showLabel && variant === 'button' ? 'WhatsApp' : null}
    </a>
  );
}
