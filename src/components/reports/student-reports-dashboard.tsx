'use client';

import { useRouter } from 'next/navigation';
import {
  Users,
  UserCheck,
  UserX,
  GraduationCap,
  Briefcase,
  Calendar,
  Phone,
  Mail,
} from 'lucide-react';
import type { ReportsBundle } from '@/app/actions/reports';
import { buildReportsCatalog } from '@/lib/reports/catalog';
import {
  AvailableReportsGrid,
  ReportCategoryHeader,
  ReportDistributionCard,
  ReportKpiGrid,
  REPORT_BAR_COLORS,
} from '@/components/reports/report-blocks';

interface StudentReportsDashboardProps {
  data: ReportsBundle;
}

export function StudentReportsDashboard({ data }: StudentReportsDashboardProps) {
  const router = useRouter();

  const catalog = buildReportsCatalog(data)['student-reports'];
  const totalStudents = data.stats.totalStudents || data.students.length;
  const activeStudents = data.byStatus.active ?? 0;
  const inactiveStudents = data.byStatus.inactive ?? 0;
  const graduatedStudents = data.byStatus.graduated ?? 0;

  const countWithout = (predicate: (student: ReportsBundle['students'][number]) => boolean) =>
    data.students.filter(predicate).length;

  const studentsWithoutPrograms = countWithout((student) => !student.program_id);
  const studentsWithoutIntake = countWithout((student) => !student.intake_id);
  const studentsWithoutPhone = countWithout((student) => !student.phone);
  const studentsWithoutEmail = countWithout((student) => !student.email);
  const studentsWithPhone = totalStudents - studentsWithoutPhone;

  const studentsByIntake = data.students.reduce<Record<string, number>>((acc, student) => {
    const name = student.intake?.name ?? 'Unassigned';
    acc[name] = (acc[name] ?? 0) + 1;
    return acc;
  }, {});

  function openReport(reportKey: string) {
    router.push(`/dashboard/reports?category=student-reports&report=${reportKey}`);
  }

  return (
    <div className="space-y-6">
      <ReportCategoryHeader title={catalog.title} description={catalog.description} />

      <ReportKpiGrid
        items={[
          { title: 'All Students', value: totalStudents, icon: Users },
          {
            title: 'Active Students',
            value: activeStudents,
            icon: UserCheck,
            valueClassName: 'text-emerald-600',
          },
          {
            title: 'Inactive Students',
            value: inactiveStudents,
            icon: UserX,
            valueClassName: 'text-amber-600',
          },
          { title: 'Graduated', value: graduatedStudents, icon: GraduationCap },
        ]}
      />

      <ReportKpiGrid
        items={[
          {
            title: 'Without Programme',
            value: studentsWithoutPrograms,
            icon: Briefcase,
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
            subtitle: `${studentsWithPhone} with phone`,
            valueClassName: 'text-red-600',
          },
          {
            title: 'Without Email',
            value: studentsWithoutEmail,
            icon: Mail,
            subtitle: `${totalStudents - studentsWithoutEmail} with email`,
            valueClassName: 'text-red-600',
          },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportDistributionCard
          title="Students by Programme"
          description="Distribution of students across programmes"
          total={totalStudents}
          barClassName={REPORT_BAR_COLORS.blue}
          entries={Object.entries(data.byProgram).map(([label, value]) => ({ label, value }))}
        />
        <ReportDistributionCard
          title="Students by Intake"
          description="Distribution of students across intakes"
          total={totalStudents}
          barClassName={REPORT_BAR_COLORS.green}
          entries={Object.entries(studentsByIntake).map(([label, value]) => ({ label, value }))}
        />
      </div>

      <AvailableReportsGrid reports={catalog.reports} accent="blue" onOpen={openReport} />
    </div>
  );
}
