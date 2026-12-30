import { TrackForm } from '@/components/admissions/track-form';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Track my application | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
};

export default async function TrackPage({
  searchParams,
}: {
  searchParams: Promise<{ application?: string }>;
}) {
  const { application } = await searchParams;

  return (
    <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:py-16">
      <div className="grid gap-10 lg:grid-cols-2 lg:items-start">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-hover">
            Application status
          </p>
          <h1 className="mt-2 text-3xl font-bold text-slate-900">Track my application</h1>
          <p className="mt-3 text-slate-600">
            Enter your application number and the email or phone number you used to apply. For your
            security we verify both before showing your status.
          </p>

          <ul className="mt-8 space-y-4 text-sm text-slate-600">
            <li className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="font-semibold text-slate-900">Check your admission status</p>
              <p className="mt-1">
                See your application progress, admission number and student account setup link.
              </p>
            </li>
            <li className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="font-semibold text-slate-900">View your admission decision</p>
              <p className="mt-1">
                Once admitted, your official admission number and letter appear on your status page.
              </p>
            </li>
            <li className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="font-semibold text-slate-900">Download your admission letter</p>
              <p className="mt-1">
                Print or save the letter as a PDF, and keep it for your records.
              </p>
            </li>
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h2 className="text-lg font-semibold text-slate-900">Verify and continue</h2>
          <p className="mt-1 text-sm text-slate-600">
            Your application details are never shown without verification.
          </p>
          <div className="mt-6">
            <TrackForm initialApplicationNumber={application} />
          </div>
        </div>
      </div>
    </section>
  );
}
