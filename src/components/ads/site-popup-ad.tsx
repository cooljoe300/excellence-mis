'use client';

import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { isExternalPopupAdLink, type PopupAdSettings } from '@/lib/popup-ad';

const SEEN_PREFIX = 'eoc_popup_ad_seen_v1:';

export function SitePopupAd({ ad }: { ad: PopupAdSettings }) {
  const [open, setOpen] = useState(false);
  const imageUrl = ad.imageUrl.trim();
  const shouldDisplay = ad.enabled && Boolean(imageUrl);

  useEffect(() => {
    if (!shouldDisplay) return;

    const storageKey = `${SEEN_PREFIX}${imageUrl}`;
    try {
      if (window.sessionStorage.getItem(storageKey)) return;
      window.sessionStorage.setItem(storageKey, '1');
    } catch {
      // Storage can be unavailable in private mode; still show the popup.
    }

    const timer = window.setTimeout(() => setOpen(true), 650);
    return () => window.clearTimeout(timer);
  }, [shouldDisplay, imageUrl]);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, close]);

  if (!open || !shouldDisplay) return null;

  const link = ad.linkUrl.trim();
  const external = link ? isExternalPopupAdLink(link) : false;
  const alt = ad.altText.trim() || 'Admissions announcement';

  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={imageUrl}
      alt={alt}
      className="block h-auto w-full select-none"
      draggable={false}
    />
  );

  return (
    <div className="no-print fixed inset-0 z-[80] flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="absolute inset-0 animate-fade-in bg-slate-900/65 backdrop-blur-sm"
        onClick={close}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={alt}
        className="relative max-h-[92vh] w-full max-w-[560px] animate-slide-up overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
      >
        <button
          type="button"
          onClick={close}
          className="absolute right-2.5 top-2.5 z-10 rounded-full bg-slate-900/75 p-2 text-white shadow-lg transition-colors hover:bg-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          aria-label="Close popup ad"
        >
          <X className="h-5 w-5" />
        </button>

        {link ? (
          <a
            href={link}
            target={external ? '_blank' : undefined}
            rel={external ? 'noopener noreferrer' : undefined}
            onClick={close}
            className="block cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label={alt}
          >
            {image}
          </a>
        ) : (
          image
        )}
      </div>
    </div>
  );
}
