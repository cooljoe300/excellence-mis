'use client';

import type { ReportsBundle } from '@/app/actions/reports';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { buildReportsCatalog, type ReportCategoryKey } from '@/lib/reports/catalog';
import { cn } from '@/lib/utils';
import { ArrowRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ReportAccent } from './report-blocks';

const CATEGORY_STYLES: Record<ReportAccent, { border: string; icon: string; button: string }> = {
  blue: {
    border: 'border-blue-200 hover:border-blue-300',
    icon: 'bg-blue-50 text-blue-600',
    button: 'bg-blue-600 hover:bg-blue-700',
  },
  green: {
    border: 'border-emerald-200 hover:border-emerald-300',
    icon: 'bg-emerald-50 text-emerald-600',
    button: 'bg-emerald-600 hover:bg-emerald-700',
  },
  purple: {
    border: 'border-purple-200 hover:border-purple-300',
    icon: 'bg-purple-50 text-purple-600',
    button: 'bg-purple-600 hover:bg-purple-700',
  },
  orange: {
    border: 'border-orange-200 hover:border-orange-300',
    icon: 'bg-orange-50 text-orange-600',
    button: 'bg-orange-600 hover:bg-orange-700',
  },
  teal: {
    border: 'border-teal-200 hover:border-teal-300',
    icon: 'bg-teal-50 text-teal-600',
    button: 'bg-teal-600 hover:bg-teal-700',
  },
};

interface CategoryOverviewProps {
  data: ReportsBundle;
}

export function CategoryOverview({ data }: CategoryOverviewProps) {
  const router = useRouter();
  const catalog = buildReportsCatalog(data);

  const countByCategory: Record<ReportCategoryKey, { count: number; statLabel: string }> = {
    'student-reports': {
      count: data.stats.totalStudents || data.students.length,
      statLabel: 'Total Students',
    },
    'admission-reports': {
      count: data.admissionApplications.length,
      statLabel: 'Applications',
    },
    'academic-reports': { count: data.enrollments.length, statLabel: 'Total Enrollments' },
    'finance-reports': { count: data.fees.length, statLabel: 'Fee Records' },
    'administrative-reports': { count: data.programs.length, statLabel: 'Programmes' },
  };

  const categories = (Object.keys(catalog) as ReportCategoryKey[]).map((key) => ({
    ...catalog[key],
    ...countByCategory[key],
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Reports &amp; Analytics</h1>
        <p className="text-slate-600">Select a category to view detailed reports and analytics.</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {categories.map((category) => {
          const Icon = category.icon;
          const styles = CATEGORY_STYLES[category.accent];
          return (
            <Card
              key={category.key}
              className={cn('border-2 transition-shadow hover:shadow-lg', styles.border)}
            >
              <CardContent className="flex h-full flex-col p-6">
                <div className="flex items-start justify-between gap-4">
                  <span className={cn('rounded-xl p-3', styles.icon)}>
                    <Icon className="h-6 w-6" />
                  </span>
                  <div className="text-right">
                    <div className="text-3xl font-bold tabular-nums text-slate-900">{category.count}</div>
                    <div className="text-sm text-slate-600">{category.statLabel}</div>
                  </div>
                </div>
                <h2 className="mt-4 text-lg font-semibold text-slate-900">{category.title}</h2>
                <p className="mb-4 mt-1 flex-1 text-sm text-slate-600">{category.description}</p>
                <Button
                  type="button"
                  className={cn('w-full text-white', styles.button)}
                  onClick={() => router.push(`/dashboard/reports?category=${category.key}`)}
                >
                  Open reports
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
