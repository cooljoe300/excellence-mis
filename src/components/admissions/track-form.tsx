'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Loader2, Search } from 'lucide-react';
import { trackAdmission } from '@/app/actions/admissions';

export function TrackForm({ initialApplicationNumber }: { initialApplicationNumber?: string }) {
  const router = useRouter();
  const [applicationNumber, setApplicationNumber] = useState(initialApplicationNumber ?? '');
  const [contact, setContact] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const result = await trackAdmission(applicationNumber, contact);
      if ('error' in result && result.error) {
        setError(result.error);
      } else if ('token' in result && result.token) {
        router.push(
          `/apply/${encodeURIComponent(result.applicationNumber)}?t=${encodeURIComponent(result.token)}`
        );
      } else {
        setError('We could not find your application. Check the details and try again.');
      }
    } catch {
      setError('We could not check your application. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="application-number" className="block text-sm font-medium text-slate-700">
          Application number
        </label>
        <input
          id="application-number"
          value={applicationNumber}
          onChange={(event) => setApplicationNumber(event.target.value.toUpperCase())}
          placeholder="e.g. EOC26-AB3K9Z"
          className="w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm uppercase focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          required
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="application-contact" className="block text-sm font-medium text-slate-700">
          Email or phone used to apply
        </label>
        <input
          id="application-contact"
          value={contact}
          onChange={(event) => setContact(event.target.value)}
          placeholder="you@example.com or 0712 345 678"
          className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          required
        />
      </div>

      <button
        type="submit"
        disabled={loading}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Checking…
          </>
        ) : (
          <>
            <Search className="h-4 w-4" />
            Check my application
          </>
        )}
      </button>

      <p className="text-center text-xs text-slate-500">
        Don&apos;t have an application yet?{' '}
        <Link href="/apply" className="font-semibold text-primary hover:underline">
          Apply online
        </Link>
        .
      </p>
    </form>
  );
}
