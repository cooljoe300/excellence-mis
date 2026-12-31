import Link from 'next/link';
import { Logo } from '@/components/ui/logo';

export const metadata = {
  title: 'Student registration closed',
};

export default function StudentSignupPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6 sm:p-8">
      <div className="w-full max-w-md rounded-2xl border border-border bg-white p-6 sm:p-8 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo size="lg" href={null} priority className="mb-4" />
          <h1 className="text-2xl font-bold text-slate-900">Student registration is closed</h1>
          <p className="mt-2 text-sm text-muted">
            New student accounts are no longer created here. Applicants who have been admitted receive
            their portal account through their admission application link.
          </p>
        </div>

        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-900">
          Already have a portal account? Sign in below. New student?{' '}
          <Link href="/apply" className="font-semibold text-primary hover:underline">
            Apply online
          </Link>{' '}
          to become admitted and receive your portal account.
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Link
            href="/apply"
            className="flex w-full items-center justify-center rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-white transition hover:bg-primary/90"
          >
            Apply online
          </Link>
          <Link
            href="/login"
            className="flex w-full items-center justify-center rounded-lg border border-border px-4 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
          >
            Go to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
