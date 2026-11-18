import Link from 'next/link';
import { Mail, MapPin, Phone, Globe } from 'lucide-react';
import { Logo } from '@/components/ui/logo';
import {
  SCHOOL_CITY,
  SCHOOL_COUNTRY,
  SCHOOL_EMAIL,
  SCHOOL_NAME,
  SCHOOL_PHONE,
  SCHOOL_WEBSITE,
} from '@/components/documents/document-letterhead';

export function SiteFooter() {
  return (
    <footer className="mt-20 bg-primary text-slate-300">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-4 lg:col-span-2">
          <Logo size="md" href="/" className="rounded-lg bg-white px-3 py-2" />
          <p className="max-w-md text-sm leading-relaxed text-slate-300">
            A premier online college offering flexible, career-focused programmes that help working
            professionals learn, lead and excel — wherever they are.
          </p>
          <p className="text-xs uppercase tracking-[0.2em] text-accent">Learn • Lead • Excel</p>
        </div>

        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-white">Admissions</h2>
          <ul className="mt-4 space-y-3 text-sm">
            <li><Link href="/programmes" className="hover:text-white">Browse programmes</Link></li>
            <li><Link href="/apply" className="hover:text-white">Apply online</Link></li>
            <li><Link href="/track" className="hover:text-white">Track an application</Link></li>
            <li><Link href="/#fees" className="hover:text-white">Fees &amp; payment</Link></li>
            <li><Link href="/#faqs" className="hover:text-white">Frequently asked questions</Link></li>
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-white">Contact</h2>
          <ul className="mt-4 space-y-3 text-sm">
            <li className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              {SCHOOL_CITY}, {SCHOOL_COUNTRY}
            </li>
            <li className="flex items-start gap-2">
              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <a href={`tel:${SCHOOL_PHONE.replace(/\s/g, '')}`} className="hover:text-white">
                {SCHOOL_PHONE}
              </a>
            </li>
            <li className="flex items-start gap-2">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <a href={`mailto:${SCHOOL_EMAIL}`} className="break-all hover:text-white">
                {SCHOOL_EMAIL}
              </a>
            </li>
            <li className="flex items-start gap-2">
              <Globe className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              {SCHOOL_WEBSITE}
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-5 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {new Date().getFullYear()} {SCHOOL_NAME}. All rights reserved.</p>
          <div className="flex gap-4">
            <Link href="/login" className="hover:text-white">Student / Staff login</Link>
            <Link href="/track" className="hover:text-white">Application status</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
