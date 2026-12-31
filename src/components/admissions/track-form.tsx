'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Loader2, Search } from 'lucide-react';
import { trackAdmission } from '@/app/actions/admissions';

export function TrackForm({
  initialEmail,
  initialPhone,
}: {
  initialEmail?: string;
  initialPhone?: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail ?? '');
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const result = await trackAdmission(email, phone);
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
        <label htmlFor="track-email" className="block text-sm font-medium text-slate-700">
          Email address used to apply
        </label>
        <input
          id="track-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          required
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="track-phone" className="block text-sm font-medium text-slate-700">
          Phone number used to apply
        </label>
        <input
          id="track-phone"
          type="tel"
          autoComplete="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="0712 345 678"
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
