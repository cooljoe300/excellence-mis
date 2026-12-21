import Link from 'next/link';
import { ArrowLeft, ArrowRight, FileText, type LucideIcon } from 'lucide-react';
import { StatCard } from '@/components/dashboard/stat-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ReportAccent } from '@/lib/reports/catalog';
import { cn } from '@/lib/utils';

export type { ReportAccent };

const TILE_ACCENTS: Record<ReportAccent, string> = {
  blue: 'bg-blue-50 text-blue-600',
  green: 'bg-emerald-50 text-emerald-600',
  purple: 'bg-purple-50 text-purple-600',
  orange: 'bg-orange-50 text-orange-600',
  teal: 'bg-teal-50 text-teal-600',
};

export const REPORT_BAR_COLORS: Record<ReportAccent, string> = {
  blue: 'bg-blue-600',
  green: 'bg-emerald-600',
  purple: 'bg-purple-600',
  orange: 'bg-orange-500',
  teal: 'bg-teal-600',
};

export function ReportCategoryHeader({
  title,
  description,
  backHref = '/dashboard/reports',
  actions,
}: {
  title: string;
  description: string;
  backHref?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        {backHref && (
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All report categories
          </Link>
        )}
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        <p className="max-w-3xl text-slate-600">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export interface ReportKpi {
  title: string;
  value: string | number;
  icon: LucideIcon;
  subtitle?: string;
  valueClassName?: string;
}

export function ReportKpiGrid({
  items,
  className,
}: {
  items: ReportKpi[];
  className?: string;
}) {
  return (
    <div className={cn('grid gap-4 sm:grid-cols-2 lg:grid-cols-4', className)}>
      {items.map((item) => (
        <StatCard
          key={item.title}
          title={item.title}
          value={item.value}
          icon={item.icon}
          subtitle={item.subtitle}
          valueClassName={item.valueClassName}
        />
      ))}
    </div>
  );
}

export interface DistributionEntry {
  label: string;
  value: number;
  display?: string;
}

export function ReportDistributionCard({
  title,
  description,
  entries,
  total,
  barClassName = 'bg-primary',
  emptyMessage = 'No data available.',
  className,
}: {
  title: string;
  description?: string;
  entries: DistributionEntry[];
  total?: number;
  barClassName?: string;
  emptyMessage?: string;
  className?: string;
}) {
  const sorted = [...entries].sort((a, b) => b.value - a.value);
  const denominator =
    total && total > 0 ? total : sorted.reduce((sum, entry) => sum + entry.value, 0);

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {sorted.length === 0 ? (
          <p className="text-sm text-slate-500">{emptyMessage}</p>
        ) : (
          <div className="space-y-3">
            {sorted.map((entry, index) => {
              const percent = denominator > 0 ? (entry.value / denominator) * 100 : 0;
              return (
                <div key={`${entry.label}-${index}`} className="flex items-center justify-between gap-4">
                  <span className="min-w-0 truncate text-sm text-slate-700" title={entry.label}>
                    {entry.label}
                  </span>
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="hidden h-2 w-40 overflow-hidden rounded-full bg-slate-100 sm:block lg:w-56">
                      <div
                        className={cn('h-full rounded-full', barClassName)}
                        style={{ width: `${Math.min(100, percent)}%` }}
                      />
                    </div>
                    <span className="w-20 text-right text-sm font-medium tabular-nums text-slate-900">
                      {entry.display ?? entry.value}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export interface AvailableReport {
  key: string;
  title: string;
  description: string;
  count: number;
  icon: LucideIcon;
}

export function AvailableReportsGrid({
  reports,
  accent = 'blue',
  onOpen,
}: {
  reports: AvailableReport[];
  accent?: ReportAccent;
  onOpen: (reportKey: string) => void;
}) {
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Available reports</h2>
          <p className="text-sm text-slate-500">Open a report to filter, print or export it.</p>
        </div>
        <span className="text-xs font-medium uppercase tracking-wide text-slate-400">
          {reports.length} reports
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {reports.map((report) => {
          const Icon = report.icon;
          return (
            <Card key={report.key} className="flex flex-col transition-shadow hover:shadow-md">
              <CardContent className="flex h-full flex-col">
                <div className="flex items-start justify-between gap-3">
                  <span className={cn('rounded-lg p-2', TILE_ACCENTS[accent])}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    {report.count}
                  </span>
                </div>
                <h3 className="mt-3 text-base font-semibold text-slate-900">{report.title}</h3>
                <p className="mb-4 mt-1 flex-1 text-sm text-slate-600">{report.description}</p>
                <Button type="button" size="sm" className="w-full" onClick={() => onOpen(report.key)}>
                  <FileText className="mr-2 h-4 w-4" />
                  View report
                  <ArrowRight className="ml-auto h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}

export function reportCategoryHref(category: string) {
  return `/dashboard/reports?category=${category.toLowerCase().replace(/\s+/g, '-')}`;
}
