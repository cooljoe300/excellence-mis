import type { ReportCategoryCatalog } from '@/lib/reports/catalog';
import { cn } from '@/lib/utils';
import { LayoutGrid } from 'lucide-react';
import Link from 'next/link';

function reportHref(category: string, reportKey?: string) {
  const base = `/dashboard/reports?category=${category}`;
  return reportKey ? `${base}&report=${reportKey}` : base;
}

export function ReportsWorkspace({
  category,
  activeReport,
  children,
}: {
  category: ReportCategoryCatalog;
  activeReport?: string;
  children: React.ReactNode;
}) {
  const overviewHref = reportHref(category.key);

  return (
    <div className="xl:flex xl:gap-6">
      <aside className="hidden xl:block xl:w-64 xl:shrink-0">
        <nav
          aria-label={`${category.title} reports`}
          className="sticky top-6 max-h-[calc(100vh_-_3rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-sm"
        >
          <div className="px-2 pb-2 pt-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Report category
            </p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">{category.title}</p>
          </div>

          <Link
            href={overviewHref}
            className={cn(
              'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
              !activeReport
                ? 'bg-primary text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            )}
          >
            <LayoutGrid className="h-4 w-4 shrink-0" />
            Overview
          </Link>

          <div className="my-2 border-t border-slate-100" />

          <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Reports
          </p>
          <ul className="space-y-0.5">
            {category.reports.map((report) => {
              const Icon = report.icon;
              const isActive = activeReport === report.key;
              return (
                <li key={report.key}>
                  <Link
                    href={reportHref(category.key, report.key)}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
                      isActive
                        ? 'bg-primary font-semibold text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    )}
                    title={report.description}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{report.title}</span>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums',
                        isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                      )}
                    >
                      {report.count}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>

      <div className="min-w-0 flex-1">
        <div className="mb-4 flex gap-2 overflow-x-auto pb-1 xl:hidden">
          <Link
            href={overviewHref}
            className={cn(
              'shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors',
              !activeReport
                ? 'bg-primary text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            )}
          >
            Overview
          </Link>
          {category.reports.map((report) => {
            const isActive = activeReport === report.key;
            return (
              <Link
                key={report.key}
                href={reportHref(category.key, report.key)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors',
                  isActive
                    ? 'bg-primary text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                )}
              >
                {report.title}
              </Link>
            );
          })}
        </div>

        {children}
      </div>
    </div>
  );
}
