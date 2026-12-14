import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  FileSearch,
  GraduationCap,
  Laptop,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import { ProgrammeCard } from '@/components/admissions/programme-card';
import { ADMISSION_FEE, ADMISSION_FEE_LABEL, getPublicIntakes, getPublicProgrammes } from '@/lib/admissions';
import { formatCurrency } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Admissions | VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED',
  description:
    'Apply online to VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED. Browse flexible online programmes, pay the KSh 500 admission fee by M-Pesa, and receive your admission letter automatically.',
};

const whyUs = [
  {
    icon: Laptop,
    title: '100% online learning',
    body: 'Study from anywhere in Kenya. Classes, notes, assessments and support are delivered through our student portal and LMS.',
  },
  {
    icon: Users,
    title: 'Built for working professionals',
    body: 'Flexible schedules, evening and weekend-friendly workloads, and practical assignments you can apply at work immediately.',
  },
  {
    icon: BadgeCheck,
    title: 'Recognised qualifications',
    body: 'Career-focused certificates and diplomas designed with industry input and delivered by experienced facilitators.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure M-Pesa payments',
    body: 'Pay your admission fee directly through M-Pesa. Every payment is verified on the server before your place is confirmed.',
  },
];

const steps = [
  {
    icon: FileSearch,
    title: 'Complete your application',
    body: 'Choose a programme and share your personal and academic details in our short online form.',
  },
  {
    icon: CreditCard,
    title: `Pay the ${formatCurrency(ADMISSION_FEE)} admission fee`,
    body: 'Pay securely by M-Pesa. The fee is clearly labelled and verified before admission is confirmed.',
  },
  {
    icon: GraduationCap,
    title: 'Receive your admission letter',
    body: 'Once payment is verified, we generate your admission letter with your official admission number.',
  },
];

const faqs = [
  {
    question: 'How do I apply for a programme?',
    answer:
      'Click “Apply Now”, choose your programme, complete the short online form, and pay the KSh 500 admission/application fee by M-Pesa. You can track your application at any time.',
  },
  {
    question: 'What is the KSh 500 fee for?',
    answer:
      'The KSh 500 is the non-refundable admission/application fee. It covers processing of your application and issuance of your admission letter. It is separate from tuition.',
  },
  {
    question: 'How long does the application take?',
    answer:
      'The form takes about five minutes. Payments are matched automatically from our bank feed and your admission letter is issued as soon as the payment is verified.',
  },
  {
    question: 'Can I pay tuition in instalments?',
    answer:
      'Yes. Tuition is paid per semester and partial payments are accepted. Speak to the finance office for a payment plan that fits your budget.',
  },
  {
    question: 'Is learning fully online?',
    answer:
      'Yes. All lessons, learning materials, assessments and academic communication happen through the student portal and LMS. You only need a smartphone or laptop and internet access.',
  },
  {
    question: 'How do I pay the application fee?',
    answer:
      'After applying, pay the admission fee via M-Pesa Paybill or bank transfer using the details shown, then submit the transaction code. Incoming payments are checked automatically and your admission letter is issued once the code matches.',
  },
  {
    question: 'How do I track my application?',
    answer:
      'Open “Track Application”, enter your application number and the email or phone number you used, and you will see your status, payment confirmation and admission letter.',
  },
];

export default async function AdmissionsHomePage() {
  const [programs, intakes] = await Promise.all([getPublicProgrammes(), getPublicIntakes()]);
  const featured = programs.slice(0, 3);
  const currentIntake = intakes[0];

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-primary text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(240,168,8,0.18),transparent_55%)]" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-accent">
              <Sparkles className="h-3.5 w-3.5" />
              {currentIntake ? `${currentIntake.name} intake open` : 'Admissions open'}
            </span>
            <h1 className="mt-6 text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              Start Your Journey Towards Professional Excellence
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-200">
              Earn a career-ready qualification online, on your schedule. Apply in minutes, pay a
              {` ${formatCurrency(ADMISSION_FEE)} `}
              admission fee by M-Pesa, and receive your admission letter automatically.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/apply"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-6 py-3.5 text-base font-bold text-primary shadow-lg transition-colors hover:bg-accent-hover"
              >
                Apply Now
                <ArrowRight className="h-5 w-5" />
              </Link>
              <Link
                href="/programmes"
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/30 px-6 py-3.5 text-base font-semibold text-white transition-colors hover:bg-white/10"
              >
                Explore Programmes
              </Link>
            </div>

            <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-white/15 pt-6 text-sm">
              <div>
                <dt className="text-slate-300">Application fee</dt>
                <dd className="mt-1 text-xl font-bold text-white">{formatCurrency(ADMISSION_FEE)}</dd>
              </div>
              <div>
                <dt className="text-slate-300">Study mode</dt>
                <dd className="mt-1 text-xl font-bold text-white">Online</dd>
              </div>
              <div>
                <dt className="text-slate-300">Letter issued</dt>
                <dd className="mt-1 text-xl font-bold text-white">Instantly</dd>
              </div>
            </dl>
          </div>

          <div className="relative">
            <div className="overflow-hidden rounded-2xl border border-white/10 shadow-2xl">
              <Image
                src="/admissions/hero.png"
                alt="Student learning online with a laptop"
                width={1536}
                height={1024}
                priority
                className="h-full w-full object-cover"
              />
            </div>
            <div className="absolute -bottom-5 left-4 hidden rounded-xl bg-white px-5 py-4 shadow-xl sm:block">
              <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Verified M-Pesa payments
              </p>
              <p className="mt-1 text-xs text-slate-500">No self-confirmation. No guesswork.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Trust strip */}
      <section className="border-b border-slate-200 bg-slate-50">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 text-sm sm:grid-cols-3 sm:px-6">
          <p className="flex items-center gap-2 text-slate-600">
            <BadgeCheck className="h-4 w-4 text-primary" />
            Flexible online study for working professionals
          </p>
          <p className="flex items-center gap-2 text-slate-600">
            <Wallet className="h-4 w-4 text-primary" />
            Transparent fees with instalment options
          </p>
          <p className="flex items-center gap-2 text-slate-600">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Secure application and payment process
          </p>
        </div>
      </section>

      {/* Featured programmes */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-hover">
              Programmes
            </p>
            <h2 className="mt-2 text-3xl font-bold text-slate-900">Choose your path</h2>
            <p className="mt-2 max-w-2xl text-slate-600">
              Career-focused programmes delivered fully online, with intakes throughout the year.
            </p>
          </div>
          <Link
            href="/programmes"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:text-primary-hover"
          >
            View all programmes
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {featured.length > 0 ? (
          <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {featured.map((program) => (
              <ProgrammeCard key={program.id} program={program} />
            ))}
          </div>
        ) : (
          <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-600">
            Programmes are being updated. Please contact the admissions office for the current list.
          </div>
        )}
      </section>

      {/* Why us */}
      <section className="bg-slate-50 py-16 lg:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-hover">
              Why study with us
            </p>
            <h2 className="mt-2 text-3xl font-bold text-slate-900">
              Education that fits around your life
            </h2>
          </div>
          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            {whyUs.map((item) => (
              <div key={item.title} className="rounded-2xl border border-slate-200 bg-white p-6">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/5 text-primary">
                  <item.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-lg font-semibold text-slate-900">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6 lg:py-20">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-hover">
            How to apply
          </p>
          <h2 className="mt-2 text-3xl font-bold text-slate-900">Three simple steps</h2>
          <p className="mt-3 text-slate-600">
            From application to admission letter in one sitting.
          </p>
        </div>

        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title} className="relative rounded-2xl border border-slate-200 bg-white p-6">
              <span className="absolute -top-3 left-6 rounded-full bg-primary px-3 py-1 text-xs font-bold text-white">
                Step {index + 1}
              </span>
              <div className="mt-2 flex h-11 w-11 items-center justify-center rounded-xl bg-accent-light text-accent-hover">
                <step.icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-lg font-semibold text-slate-900">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{step.body}</p>
            </li>
          ))}
        </ol>

        <div className="mt-10 text-center">
          <Link
            href="/apply"
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            Start my application
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* Fees */}
      <section id="fees" className="scroll-mt-20 bg-primary py-16 text-white lg:py-20">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Fees</p>
            <h2 className="mt-2 text-3xl font-bold">Clear, upfront fees</h2>
            <p className="mt-4 max-w-lg leading-relaxed text-slate-200">
              Pay a one-off {formatCurrency(ADMISSION_FEE)} admission/application fee when you apply.
              Tuition depends on your programme and can be paid per semester, with partial payments
              accepted.
            </p>
            <ul className="mt-6 space-y-3 text-sm text-slate-200">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                Admission/application fee: {formatCurrency(ADMISSION_FEE)} (non-refundable)
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                Tuition shown on each programme, paid per semester
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                Pay by M-Pesa Paybill or bank transfer — verified automatically
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-white/15 bg-white/5 p-8 backdrop-blur">
            <p className="text-sm font-medium text-slate-300">{ADMISSION_FEE_LABEL}</p>
            <p className="mt-2 text-5xl font-bold text-white">{formatCurrency(ADMISSION_FEE)}</p>
            <p className="mt-2 text-sm text-slate-300">One-time, per application</p>
            <div className="mt-6 space-y-3 border-t border-white/10 pt-6 text-sm text-slate-200">
              <p className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-accent" />
                M-Pesa Paybill or bank transfer
              </p>
              <p className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-accent" />
                Intakes throughout the year
              </p>
              <p className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-accent" />
                Learning materials included
              </p>
            </div>
            <Link
              href="/apply"
              className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-5 py-3 text-sm font-bold text-primary transition-colors hover:bg-accent-hover"
            >
              Apply and pay online
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* Track */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-slate-200 bg-slate-50 p-8 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Already applied?</h2>
            <p className="mt-2 max-w-xl text-slate-600">
              Track your application, confirm your payment and download your admission letter using
              your application number.
            </p>
          </div>
          <Link
            href="/track"
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            <Search className="h-4 w-4" />
            Track My Application
          </Link>
        </div>
      </section>

      {/* FAQs */}
      <section id="faqs" className="mx-auto max-w-4xl scroll-mt-20 px-4 pb-20 sm:px-6">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-hover">
            Support
          </p>
          <h2 className="mt-2 text-3xl font-bold text-slate-900">Frequently asked questions</h2>
        </div>
        <div className="mt-8 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {faqs.map((faq) => (
            <details key={faq.question} className="group px-6 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-left text-sm font-semibold text-slate-900">
                {faq.question}
                <span className="text-slate-400 transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{faq.answer}</p>
            </details>
          ))}
        </div>

        <div className="mt-10 rounded-2xl bg-primary p-8 text-center text-white">
          <h2 className="text-2xl font-bold">Ready to begin?</h2>
          <p className="mx-auto mt-2 max-w-xl text-slate-200">
            Applications take about five minutes. Your admission letter is issued automatically once
            your M-Pesa payment is verified.
          </p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="/apply"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-6 py-3 text-sm font-bold text-primary transition-colors hover:bg-accent-hover"
            >
              Apply Now
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/track"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/30 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
            >
              Track an application
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
