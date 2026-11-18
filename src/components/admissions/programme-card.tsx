import Link from 'next/link';
import { ArrowRight, Clock, GraduationCap } from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import type { Program } from '@/lib/types';

export function ProgrammeCard({ program }: { program: Program }) {
  const studyModes =
    program.study_modes && program.study_modes.length > 0
      ? program.study_modes.join(' · ')
      : 'Online';

  return (
    <article className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/5 text-primary">
          <GraduationCap className="h-5 w-5" />
        </div>
        {program.program_type && (
          <span className="rounded-full bg-accent-light px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-accent-hover">
            {program.program_type}
          </span>
        )}
      </div>

      <h3 className="mt-5 text-lg font-bold leading-snug text-slate-900">{program.name}</h3>
      <p className="mt-1 text-xs font-mono uppercase tracking-wide text-slate-400">
        {program.code}
      </p>

      <p className="mt-3 line-clamp-3 flex-1 text-sm leading-relaxed text-slate-600">
        {program.description || 'A flexible online programme designed for working professionals.'}
      </p>

      <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-sm">
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Duration</dt>
          <dd className="mt-1 flex items-center gap-1.5 font-medium text-slate-800">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            {program.duration_months} months
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Tuition</dt>
          <dd className="mt-1 font-semibold text-slate-900">
            {formatCurrency(program.tuition_fee)}
          </dd>
        </div>
      </dl>

      <p className="mt-3 text-xs text-slate-500">Mode: {studyModes}</p>

      <Link
        href={`/apply?programme=${program.id}`}
        className="mt-5 inline-flex items-center justify-between rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
      >
        Apply for this programme
        <ArrowRight className="h-4 w-4" />
      </Link>
    </article>
  );
}
