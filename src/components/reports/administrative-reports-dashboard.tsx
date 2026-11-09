'use client';

import type { ReportsBundle } from '@/app/actions/reports';
import { buildReportsCatalog } from '@/lib/reports/catalog';
import {
  AlertTriangle,
  BookOpen,
  Briefcase,
  Calendar,
  GraduationCap,
  Mail,
  Phone,
  Users,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ReportKpi } from './report-blocks';
import {
  AvailableReportsGrid,
  REPORT_BAR_COLORS,
  ReportCategoryHeader,
  ReportDistributionCard,
  ReportKpiGrid,
} from './report-blocks';

interface AdministrativeReportsDashboardProps {
  data: ReportsBundle;
}

export function AdministrativeReportsDashboard({ data }: AdministrativeReportsDashboardProps) {
  const router = useRouter();

  const catalog = buildReportsCatalog(data)['administrative-reports'];
  const totalStudents = data.stats.totalStudents || data.students.length;
  const totalPrograms = data.programs.length;
  const totalCourses = data.courses.length;
  const graduatedStudents = data.byStatus.graduated ?? 0;

  // Data quality metrics
  const studentsWithoutPrograms = data.students.filter((student) => !student.program_id).length;
  const studentsWithoutIntake = data.students.filter((student) => !student.intake_id).length;
  const studentsWithoutPhone = data.students.filter((student) => !student.phone).length;
  const studentsWithoutEmail = data.students.filter((student) => !student.email).length;

  const studentsByIntake = data.students.reduce<Record<string, number>>((acc, student) => {
    const name = student.intake?.name ?? 'Unassigned';
    acc[name] = (acc[name] ?? 0) + 1;
    return acc;
  }, {});

  const overviewKpis: ReportKpi[] = [
    { title: 'Total Students', value: totalStudents, icon: Users },
    { title: 'Programmes', value: totalPrograms, icon: Briefcase, valueClassName: 'text-blue-600' },
    { title: 'Units / Courses', value: totalCourses, icon: BookOpen, valueClassName: 'text-emerald-600' },
    { title: 'Graduated', value: graduatedStudents, icon: GraduationCap, valueClassName: 'text-purple-600' },
  ];

  const qualityKpis: ReportKpi[] = [
    {
      title: 'Without Programmes',
      value: studentsWithoutPrograms,
      icon: AlertTriangle,
      subtitle: `${totalStudents - studentsWithoutPrograms} assigned`,
      valueClassName: 'text-red-600',
    },
    {
      title: 'Without Intake',
      value: studentsWithoutIntake,
      icon: Calendar,
      subtitle: `${totalStudents - studentsWithoutIntake} assigned`,
      valueClassName: 'text-red-600',
    },
    {
      title: 'Without Phone',
      value: studentsWithoutPhone,
      icon: Phone,
      subtitle: `${totalStudents - studentsWithoutPhone} with phone`,
      valueClassName: 'text-red-600',
    },
    {
      title: 'Without Email',
      value: studentsWithoutEmail,
      icon: Mail,
      subtitle: `${totalStudents - studentsWithoutEmail} with email`,
      valueClassName: 'text-red-600',
    },
  ];

  return (
    <div className="space-y-6">
      <ReportCategoryHeader title={catalog.title} description={catalog.description} />

      <ReportKpiGrid items={overviewKpis} />
      <ReportKpiGrid items={qualityKpis} />

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportDistributionCard
          title="Programme Distribution"
          description="Student distribution across programmes"
          total={totalStudents}
          barClassName={REPORT_BAR_COLORS.blue}
          entries={Object.entries(data.byProgram).map(([label, value]) => ({ label, value }))}
        />
        <ReportDistributionCard
          title="Intake Distribution"
          description="Student distribution across intakes"
          total={totalStudents}
          barClassName={REPORT_BAR_COLORS.orange}
          entries={Object.entries(studentsByIntake).map(([label, value]) => ({ label, value }))}
        />
      </div>

      <ReportDistributionCard
        title="Student Status Distribution"
        description="Current status of all students"
        total={totalStudents}
        barClassName={REPORT_BAR_COLORS.purple}
        entries={Object.entries(data.byStatus).map(([label, value]) => ({ label, value }))}
        emptyMessage="No student records yet."
      />

      <AvailableReportsGrid
        reports={catalog.reports}
        accent="orange"
        onOpen={(reportKey) =>
          router.push(`/dashboard/reports?category=administrative-reports&report=${reportKey}`)
        }
      />
    </div>
  );
}
