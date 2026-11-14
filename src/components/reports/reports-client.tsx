'use client';

import type { ReportsBundle } from '@/app/actions/reports';
import { PrintDocumentButton } from '@/components/documents/print-document-button';
import { ReportFilterPanel } from '@/components/reports/report-filter-panel';
import { ReportPrintDocument } from '@/components/reports/report-print-document';
import { ReportResultsTable } from '@/components/reports/report-results-table';
import { StudentReportQuickView } from '@/components/reports/student-report-quick-view';
import { StatCard } from '@/components/dashboard/stat-card';
import { Button } from '@/components/ui/button';
import {
  DEFAULT_REPORT_FILTERS,
  REPORT_OPTIONS,
  buildReportTable,
  type ReportFilters,
  type ReportKey,
} from '@/lib/reports/build-report-table';
import { downloadCsv, reportFilename } from '@/lib/reports/csv';
import { ArrowLeft, Download, FileText, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

function exportTableCsv(key: ReportKey, table: ReturnType<typeof buildReportTable>) {
  downloadCsv(reportFilename(key), [
    [`VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED — ${table.title}`],
    ['Generated', new Date().toISOString()],
    ...(table.appliedFilters?.length ? [['Filters', table.appliedFilters.join('; ')]] : []),
    [],
    ['S/N', ...table.headers],
    ...table.rows.map((row, index) => [String(index + 1), ...row]),
  ]);
}

function categorySlug(category: string) {
  return category.toLowerCase().replace(/\s+/g, '-');
}

export function ReportsClient({
  data,
  initialReport,
  initialCategory,
}: {
  data: ReportsBundle;
  initialReport?: string;
  initialCategory?: string;
}) {
  const router = useRouter();
  const requestedReport = REPORT_OPTIONS.find((option) => option.key === initialReport)?.key;
  const reportKey: ReportKey = requestedReport ?? 'student-register';
  const [draftFilters, setDraftFilters] = useState<ReportFilters>(DEFAULT_REPORT_FILTERS);
  const [filters, setFilters] = useState<ReportFilters>(DEFAULT_REPORT_FILTERS);
  const [viewingId, setViewingId] = useState<string | null>(null);

  const table = useMemo(() => buildReportTable(reportKey, data, filters), [reportKey, data, filters]);
  const viewingStudent = data.students.find((student) => student.id === viewingId) ?? null;

  // Get category for the current report
  const currentReport = REPORT_OPTIONS.find((option) => option.key === reportKey);
  const currentCategory = currentReport?.category;

  useEffect(() => {
    document.body.classList.add('print-reports');
    if (table.landscape) document.body.classList.add('print-reports-landscape');
    else document.body.classList.remove('print-reports-landscape');
    return () => {
      document.body.classList.remove('print-reports', 'print-reports-landscape');
    };
  }, [table.landscape]);

  function goBackToCategory() {
    if (initialCategory) {
      router.push(`/dashboard/reports?category=${initialCategory}`);
    } else if (currentCategory) {
      router.push(`/dashboard/reports?category=${categorySlug(currentCategory)}`);
    } else {
      router.push('/dashboard/reports');
    }
  }

  function applyFilters() {
    setFilters(draftFilters);
  }

  function clearFilters() {
    setDraftFilters(DEFAULT_REPORT_FILTERS);
    setFilters(DEFAULT_REPORT_FILTERS);
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          {initialCategory && (
            <Button type="button" variant="ghost" onClick={goBackToCategory}>
              <ArrowLeft className="h-4 w-4" />
              Back to {currentCategory || 'Reports'}
            </Button>
          )}
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{table.title}</h2>
            <p className="text-sm text-slate-500">{table.summary}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => exportTableCsv(reportKey, table)}>
            <Download className="h-4 w-4" />
            Export
          </Button>
          <PrintDocumentButton label="Print" documentTitle={table.title} />
          <Button type="button" variant="secondary" onClick={() => router.refresh()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      <div id="report-results" className="space-y-4">
        <ReportFilterPanel
          data={data}
          reportKey={reportKey}
          draft={draftFilters}
          onDraftChange={setDraftFilters}
          onApply={applyFilters}
          onClear={clearFilters}
        />

        {table.stats && table.stats.length > 0 && (
          <div className="no-print grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {table.stats.map((stat) => (
              <StatCard key={stat.label} title={stat.label} value={stat.value} icon={FileText} />
            ))}
          </div>
        )}

        <div className="no-print">
          <ReportResultsTable
            key={`${reportKey}-${table.rows.length}-${table.summary}`}
            table={table}
            onViewStudent={setViewingId}
            onClearFilters={clearFilters}
          />
        </div>

        <div className="report-print-container">
          <ReportPrintDocument table={table} />
        </div>
      </div>

      <StudentReportQuickView student={viewingStudent} onClose={() => setViewingId(null)} />
    </div>
  );
}
