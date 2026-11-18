'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { ProgrammeCard } from '@/components/admissions/programme-card';
import type { Program } from '@/lib/types';
import { cn } from '@/lib/utils';

export function ProgrammeBrowser({ programs }: { programs: Program[] }) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');

  const types = useMemo(() => {
    const set = new Set<string>();
    programs.forEach((program) => {
      if (program.program_type) set.add(program.program_type);
    });
    return Array.from(set).sort();
  }, [programs]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return programs.filter((program) => {
      const matchesType = type === 'all' || program.program_type === type;
      const matchesQuery =
        !term ||
        program.name.toLowerCase().includes(term) ||
        program.code.toLowerCase().includes(term) ||
        (program.description ?? '').toLowerCase().includes(term);
      return matchesType && matchesQuery;
    });
  }, [programs, query, type]);

  return (
    <div>
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search programmes or codes"
            className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            aria-label="Search programmes"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setType('all')}
            className={cn(
              'rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
              type === 'all'
                ? 'bg-primary text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            )}
          >
            All
          </button>
          {types.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setType(option)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                type === option
                  ? 'bg-primary text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              )}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      {filtered.length > 0 ? (
        <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((program) => (
            <ProgrammeCard key={program.id} program={program} />
          ))}
        </div>
      ) : (
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center text-sm text-slate-600">
          No programmes match your search. Try a different term or contact the admissions office.
        </div>
      )}
    </div>
  );
}
