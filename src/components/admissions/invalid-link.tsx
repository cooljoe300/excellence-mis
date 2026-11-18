import Link from 'next/link';
import { AlertCircle } from 'lucide-react';

export function InvalidLink({
  title = 'This link is invalid or has expired',
  message = 'For your security, application links expire after 14 days. Verify your identity below to get a fresh link.',
}: {
  title?: string;
  message?: string;
}) {
  return (
    <section className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600">
        <AlertCircle className="h-7 w-7" />
      </div>
      <h1 className="mt-6 text-2xl font-bold text-slate-900">{title}</h1>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">{message}</p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <Link
          href="/track"
          className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover"
        >
          Track my application
        </Link>
        <Link
          href="/apply"
          className="rounded-lg border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Start a new application
        </Link>
      </div>
    </section>
  );
}
