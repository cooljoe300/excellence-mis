import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { ProgrammeBrowser } from '@/components/admissions/programme-browser';
import { getPublicProgrammes } from '@/lib/admissions';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Programmes | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
};

export default async function ProgrammesPage() {
  const programs = await getPublicProgrammes();

  return (
    <>
      <section className="bg-primary py-14 text-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Admissions</p>
          <h1 className="mt-3 text-3xl font-bold sm:text-4xl">Our programmes</h1>
          <p className="mt-3 max-w-2xl text-slate-200">
            Choose a programme and apply online in minutes. First-time applicants pay a one-time
            KSh 500 admission fee and receive their admission letter once payment is confirmed; retake
            applicants pay no admission fee. All programmes are delivered fully online.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <ProgrammeBrowser programs={programs} />

        <div className="mt-12 flex flex-col items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Not sure which programme fits?</h2>
            <p className="mt-1 text-sm text-slate-600">
              Talk to our admissions team and we will help you choose.
            </p>
          </div>
          <div className="flex gap-3">
            <Link
              href="/#faqs"
              className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Read FAQs
            </Link>
            <Link
              href="/apply"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              Apply Now
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
