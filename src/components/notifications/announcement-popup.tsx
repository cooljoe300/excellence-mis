'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Megaphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  getUnreadAnnouncementsForCurrentUser,
  markAnnouncementsRead,
  type Announcement,
} from '@/app/actions/announcements';
import { Button } from '@/components/ui/button';

const typeConfig = {
  info: { icon: Info, color: 'text-blue-600', bgColor: 'bg-blue-50', borderColor: 'border-blue-200' },
  success: { icon: CheckCircle2, color: 'text-emerald-600', bgColor: 'bg-emerald-50', borderColor: 'border-emerald-200' },
  warning: { icon: AlertTriangle, color: 'text-amber-600', bgColor: 'bg-amber-50', borderColor: 'border-amber-200' },
  error: { icon: AlertCircle, color: 'text-red-600', bgColor: 'bg-red-50', borderColor: 'border-red-200' },
  system: { icon: Megaphone, color: 'text-slate-600', bgColor: 'bg-slate-50', borderColor: 'border-slate-200' },
};

export function AnnouncementPopup() {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    getUnreadAnnouncementsForCurrentUser()
      .then((items) => {
        if (cancelled) return;
        setAnnouncements(items);
        setOpen(items.length > 0);
      })
      .catch((error) => {
        console.error('Failed to load announcements:', error);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const dismiss = useCallback(() => {
    const ids = announcements.map((announcement) => announcement.id);
    setOpen(false);
    setAnnouncements([]);

    if (ids.length > 0) {
      markAnnouncementsRead(ids).catch((error) => {
        console.error('Failed to mark announcements as read:', error);
      });
    }
  }, [announcements]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };

    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [open, dismiss]);

  if (loading || !open) return null;

  return (
    <div className="no-print fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
        onClick={dismiss}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="announcement-popup-title"
        className="relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl animate-slide-up sm:max-w-lg sm:rounded-2xl"
      >
        <div className="relative shrink-0 bg-gradient-to-br from-primary to-blue-900 px-5 py-5 text-white sm:px-6">
          <button
            type="button"
            onClick={dismiss}
            className="absolute right-3 top-3 rounded-lg p-1.5 text-white/70 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close announcements"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15">
              <Megaphone className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 id="announcement-popup-title" className="text-lg font-semibold">
                News &amp; Announcements
              </h2>
              <p className="text-sm text-white/75">
                {announcements.length === 1
                  ? 'You have 1 new update'
                  : `You have ${announcements.length} new updates`}
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {announcements.map((announcement) => {
            const config = typeConfig[announcement.type] || typeConfig.info;
            const Icon = config.icon;

            return (
              <div
                key={announcement.id}
                className={`rounded-xl border ${config.borderColor} ${config.bgColor} p-4`}
              >
                {announcement.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={announcement.image_url}
                    alt={announcement.title}
                    className="mb-3 max-h-72 w-full rounded-lg border border-black/5 bg-white object-contain"
                  />
                )}
                <div className="flex items-start gap-3">
                  <div className={`rounded-lg bg-white p-2 ${config.color} shrink-0`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{announcement.title}</h3>
                      {announcement.type === 'success' && (
                        <Sparkles className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      )}
                    </div>
                    <p className="mt-1 whitespace-pre-line text-sm text-slate-600">
                      {announcement.message}
                    </p>
                    <p className="mt-2 text-xs text-slate-400">
                      {new Date(announcement.publish_at).toLocaleDateString(undefined, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="shrink-0 border-t border-slate-200 px-4 py-3 sm:px-6">
          <Button type="button" onClick={dismiss} className="w-full sm:w-auto">
            Got it
          </Button>
        </div>
      </div>
    </div>
  );
}
