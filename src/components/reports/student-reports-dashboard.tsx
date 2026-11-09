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
  AlertCircle,
} from 'lucide-react';
import type { ReportsBundle } from '@/app/actions/reports';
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

  const totalStudents = data.stats.totalStudents || data.students.length;
  const activeStudents = data.byStatus.active ?? 0;
  const inactiveStudents = data.byStatus.inactive ?? 0;
  const graduatedStudents = data.byStatus.graduated ?? 0;
  const withdrawnStudents = data.byStatus.withdrawn ?? 0;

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

  const studentReports = [
    {
      key: 'student-register',
      title: 'All Students',
      description: 'Complete list of all students currently recorded in the MIS',
      count: totalStudents,
      icon: Users,
    },
    {
      key: 'active-students',
      title: 'Active Students',
      description: 'Currently active students and their contact information',
      count: activeStudents,
      icon: UserCheck,
    },
    {
      key: 'inactive-students',
      title: 'Inactive Students',
      description: 'Inactive student records with phone and email',
      count: inactiveStudents,
      icon: UserX,
    },
    {
      key: 'graduated-students',
      title: 'Graduated Students',
      description: 'Graduated students with contact details',
      count: graduatedStudents,
      icon: GraduationCap,
    },
    {
      key: 'withdrawn-students',
      title: 'Withdrawn Students',
      description: 'Withdrawn students with contact details',
      count: withdrawnStudents,
      icon: UserX,
    },
    {
      key: 'students-by-program',
      title: 'Students by Programme',
      description: 'Student listing filtered by programme',
      count: totalStudents,
      icon: Briefcase,
    },
    {
      key: 'students-by-intake',
      title: 'Students by Intake',
      description: 'Student listing filtered by intake',
      count: totalStudents,
      icon: Calendar,
    },
    {
      key: 'students-by-status',
      title: 'Student Status',
      description: 'Students grouped by status with contacts',
      count: totalStudents,
      icon: Users,
    },
    {
      key: 'student-contact-list',
      title: 'Student Contact List',
      description: 'Phone and email directory from student profiles',
      count: studentsWithPhone,
      icon: Phone,
    },
    {
      key: 'incomplete-profiles',
      title: 'Incomplete Profiles',
      description: 'Students missing programme, intake, phone or email',
      count:
        studentsWithoutPrograms +
        studentsWithoutIntake +
        studentsWithoutPhone +
        studentsWithoutEmail,
      icon: AlertCircle,
    },
  ];

  function openReport(reportKey: string) {
    router.push(`/dashboard/reports?category=student-reports&report=${reportKey}`);
  }

  return (
    <div className="space-y-6">
      <ReportCategoryHeader
        title="Student Reports"
        description="Student population, admissions, programme, intake, status and profile information."
      />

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

      <AvailableReportsGrid reports={studentReports} accent="blue" onOpen={openReport} />
    </div>
  );
}
