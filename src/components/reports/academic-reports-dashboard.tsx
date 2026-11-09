'use client';

import { useRouter } from 'next/navigation';
import {
  ClipboardList,
  BookOpen,
  Briefcase,
  Users,
  CalendarCheck,
  GraduationCap,
} from 'lucide-react';
import type { ReportsBundle } from '@/app/actions/reports';
import {
  AvailableReportsGrid,
  ReportCategoryHeader,
  ReportDistributionCard,
  ReportKpiGrid,
  REPORT_BAR_COLORS,
} from '@/components/reports/report-blocks';

interface AcademicReportsDashboardProps {
  data: ReportsBundle;
}

export function AcademicReportsDashboard({ data }: AcademicReportsDashboardProps) {
  const router = useRouter();

  const totalEnrollments = data.enrollments.length;
  const activeEnrollments = data.enrollments.filter((enrollment) => enrollment.status === 'active').length;
  const totalPrograms = data.programs.length;
  const totalCourses = data.courses.length;
  const totalAttendance = data.attendance.length;
  const studentsWithEnrollments = new Set(data.enrollments.map((enrollment) => enrollment.student_id)).size;

  const enrollmentsByProgram = data.enrollments.reduce<Record<string, number>>((acc, enrollment) => {
    const name = enrollment.student?.program?.name ?? 'Unassigned';
    acc[name] = (acc[name] ?? 0) + 1;
    return acc;
  }, {});

  const academicReports = [
    {
      key: 'enrollments',
      title: 'Enrollments',
      description: 'Student unit enrollments with contact details',
      count: totalEnrollments,
      icon: ClipboardList,
    },
    {
      key: 'program-enrollment',
      title: 'Programme Enrollment',
      description: 'Active and total students by programme',
      count: totalPrograms,
      icon: Briefcase,
    },
    {
      key: 'unit-enrollments',
      title: 'Unit / Subject Enrollment',
      description: 'Every unit enrollment with student contacts',
      count: totalEnrollments,
      icon: BookOpen,
    },
    {
      key: 'student-academic-records',
      title: 'Student Academic Records',
      description: 'Enrollment and grade records with student contacts',
      count: totalEnrollments,
      icon: GraduationCap,
    },
    {
      key: 'attendance',
      title: 'Attendance',
      description: 'Attendance register with student phone and email',
      count: totalAttendance,
      icon: CalendarCheck,
    },
  ];

  function openReport(reportKey: string) {
    router.push(`/dashboard/reports?category=academic-reports&report=${reportKey}`);
  }

  return (
    <div className="space-y-6">
      <ReportCategoryHeader
        title="Academic Reports"
        description="Enrollments, programme enrollment, unit enrollment, academic records and attendance."
      />

      <ReportKpiGrid
        items={[
          { title: 'Total Enrollments', value: totalEnrollments, icon: ClipboardList },
          {
            title: 'Active Enrollments',
            value: activeEnrollments,
            icon: Users,
            valueClassName: 'text-emerald-600',
          },
          { title: 'Programmes', value: totalPrograms, icon: Briefcase },
          { title: 'Units / Courses', value: totalCourses, icon: BookOpen },
        ]}
      />

      <ReportKpiGrid
        className="lg:grid-cols-2"
        items={[
          { title: 'Students With Enrollments', value: studentsWithEnrollments, icon: Users },
          { title: 'Attendance Records', value: totalAttendance, icon: CalendarCheck },
        ]}
      />

      <ReportDistributionCard
        title="Enrollments by Programme"
        description="Distribution of enrollments across programmes"
        total={totalEnrollments}
        barClassName={REPORT_BAR_COLORS.green}
        entries={Object.entries(enrollmentsByProgram).map(([label, value]) => ({ label, value }))}
      />

      <AvailableReportsGrid reports={academicReports} accent="green" onOpen={openReport} />
    </div>
  );
}
