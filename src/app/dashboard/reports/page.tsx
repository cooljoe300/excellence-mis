import { getReportsBundle, type ReportsBundle } from '@/app/actions/reports';
import { AcademicReportsDashboard } from '@/components/reports/academic-reports-dashboard';
import { AdministrativeReportsDashboard } from '@/components/reports/administrative-reports-dashboard';
import { AdmissionReportsDashboard } from '@/components/reports/admission-reports-dashboard';
import { CategoryOverview } from '@/components/reports/category-overview';
import { FinanceReportsDashboard } from '@/components/reports/finance-reports-dashboard';
import { ReportsClient } from '@/components/reports/reports-client';
import { ReportsRefreshButton } from '@/components/reports/reports-refresh-button';
import { ReportsWorkspace } from '@/components/reports/reports-workspace';
import { StudentReportsDashboard } from '@/components/reports/student-reports-dashboard';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import {
  buildReportsCatalog,
  categoryKeyForReport,
  categoryKeyFromName,
  type ReportCategoryKey,
} from '@/lib/reports/catalog';

export const dynamic = 'force-dynamic';

function ReportsError() {
  return (
    <div>
      <PageHeader
        title="Reports & Analytics"
        description="Generate, view, filter and export VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED reports."
      />
      <Alert variant="error">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p>Unable to load reports right now. Please try again.</p>
          <ReportsRefreshButton />
        </div>
      </Alert>
    </div>
  );
}

function CategoryDashboard({
  data,
  category,
}: {
  data: ReportsBundle;
  category: string;
}) {
  switch (category) {
    case 'student-reports':
      return <StudentReportsDashboard data={data} />;
    case 'admission-reports':
      return <AdmissionReportsDashboard data={data} />;
    case 'academic-reports':
      return <AcademicReportsDashboard data={data} />;
    case 'finance-reports':
      return <FinanceReportsDashboard data={data} />;
    case 'administrative-reports':
      return <AdministrativeReportsDashboard data={data} />;
    default:
      return <CategoryOverview data={data} />;
  }
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const report = typeof params.report === 'string' ? params.report : undefined;
  const category = typeof params.category === 'string' ? params.category : undefined;

  let data: ReportsBundle | null = null;
  try {
    data = await getReportsBundle();
  } catch {
    data = null;
  }

  if (!data) {
    return <ReportsError />;
  }

  const catalog = buildReportsCatalog(data);
  const activeCategoryKey: ReportCategoryKey | null =
    categoryKeyFromName(category) ?? categoryKeyForReport(report);

  // A specific report was requested: show the filterable, printable report view.
  if (report) {
    const reportView = (
      <ReportsClient key={report} data={data} initialReport={report} initialCategory={category} />
    );

    return (
      <div>
        <div className="no-print">
          <PageHeader
            title="Reports & Analytics"
            description="Generate, view, filter and export VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED reports."
          />
        </div>
        {activeCategoryKey ? (
          <ReportsWorkspace
            category={catalog[activeCategoryKey]}
            activeReport={report}
          >
            {reportView}
          </ReportsWorkspace>
        ) : (
          reportView
        )}
      </div>
    );
  }

  // A category was requested: show its dashboard, otherwise the category overview.
  const dashboard = <CategoryDashboard data={data} category={category ?? ''} />;

  if (!activeCategoryKey) {
    return <div>{dashboard}</div>;
  }

  return (
    <div>
      <ReportsWorkspace category={catalog[activeCategoryKey]}>{dashboard}</ReportsWorkspace>
    </div>
  );
}
