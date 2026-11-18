'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Menu, X, ArrowRight } from 'lucide-react';
import { Logo } from '@/components/ui/logo';
import type { UserRole } from '@/lib/types';
import { cn } from '@/lib/utils';

const links = [
  { href: '/programmes', label: 'Programmes' },
  { href: '/#how-it-works', label: 'How to Apply' },
  { href: '/#fees', label: 'Fees' },
  { href: '/track', label: 'Track Application' },
  { href: '/#faqs', label: 'FAQs' },
];

export function SiteHeader({ signedInRole }: { signedInRole?: UserRole | null }) {
  const [open, setOpen] = useState(false);

  const portalHref = signedInRole === 'student' ? '/student' : '/dashboard';

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo size="sm" href="/" priority className="max-w-[220px] sm:max-w-none" />

        <nav className="hidden items-center gap-6 lg:flex" aria-label="Main navigation">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm font-medium text-slate-600 transition-colors hover:text-primary"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-3 lg:flex">
          {signedInRole ? (
            <Link
              href={portalHref}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-slate-50"
            >
              My Portal
            </Link>
          ) : (
            <Link
              href="/login"
              className="text-sm font-medium text-slate-600 transition-colors hover:text-primary"
            >
              Staff / Student Login
            </Link>
          )}
          <Link
            href="/apply"
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2.5 text-sm font-bold text-primary shadow-sm transition-colors hover:bg-accent-hover"
          >
            Apply Now
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      <div
        className={cn(
          'border-t border-slate-200 bg-white px-4 pb-4 pt-2 lg:hidden',
          open ? 'block' : 'hidden'
        )}
      >
        <nav className="flex flex-col" aria-label="Mobile navigation">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className="rounded-lg px-3 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {link.label}
            </Link>
          ))}
          {signedInRole ? (
            <Link
              href={portalHref}
              onClick={() => setOpen(false)}
              className="rounded-lg px-3 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              My Portal
            </Link>
          ) : (
            <Link
              href="/login"
              onClick={() => setOpen(false)}
              className="rounded-lg px-3 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Staff / Student Login
            </Link>
          )}
          <Link
            href="/apply"
            onClick={() => setOpen(false)}
            className="mt-2 inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-3 text-sm font-bold text-primary"
          >
            Apply Now
            <ArrowRight className="h-4 w-4" />
          </Link>
        </nav>
      </div>
    </header>
  );
}
