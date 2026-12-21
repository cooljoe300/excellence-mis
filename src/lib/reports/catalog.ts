import type { ReportsBundle } from '@/app/actions/reports';
import { invoicePaid, summarizeFeeTotals, summarizeFeesByStudent } from '@/lib/fee-money';
import { REPORT_OPTIONS, type ReportKey } from '@/lib/reports/build-report-table';
import {
  admissionIsAdmitted,
  admissionIsPaid,
  admissionIsPendingPayment,
  admissionIsRejected,
} from '@/lib/reports/admission-helpers';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  BarChart3,
  BookOpen,
  Briefcase,
  Calendar,
  CalendarCheck,
  ClipboardList,
  Clock,
  CreditCard,
  DollarSign,
  FileText,
  GraduationCap,
  Mail,
  Phone,
  TrendingUp,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export type ReportAccent = 'blue' | 'green' | 'purple' | 'orange' | 'teal';

export type ReportCategoryKey =
  | 'student-reports'
  | 'admission-reports'
  | 'academic-reports'
  | 'finance-reports'
  | 'administrative-reports';

export interface ReportCatalogItem {
  key: ReportKey;
  title: string;
  description: string;
  count: number;
  icon: LucideIcon;
}

export interface ReportCategoryCatalog {
  key: ReportCategoryKey;
  title: string;
  description: string;
  accent: ReportAccent;
  icon: LucideIcon;
  reports: ReportCatalogItem[];
}

const CATEGORY_BY_NAME: Record<string, ReportCategoryKey> = {
  'Student Reports': 'student-reports',
  'Admission Reports': 'admission-reports',
  'Academic Reports': 'academic-reports',
  'Finance Reports': 'finance-reports',
  'Administrative Reports': 'administrative-reports',
};

export const REPORT_CATEGORY_KEYS: ReportCategoryKey[] = [
  'student-reports',
  'admission-reports',
  'academic-reports',
  'finance-reports',
  'administrative-reports',
];

export function categoryKeyFromName(name?: string | null): ReportCategoryKey | null {
  if (!name) return null;
  if (name in CATEGORY_BY_NAME) return CATEGORY_BY_NAME[name];
  if ((REPORT_CATEGORY_KEYS as string[]).includes(name)) return name as ReportCategoryKey;
  return null;
}

export function categoryKeyForReport(key?: string | null): ReportCategoryKey | null {
  if (!key) return null;
  const option = REPORT_OPTIONS.find((entry) => entry.key === key);
  return categoryKeyFromName(option?.category);
}

export function buildReportsCatalog(
  data: ReportsBundle
): Record<ReportCategoryKey, ReportCategoryCatalog> {
  const totalStudents = data.stats.totalStudents || data.students.length;
  const studentsWithPhone = data.students.filter((student) => student.phone).length;
  const incompleteProfiles = data.students.filter(
    (student) => !student.program_id || !student.intake_id || !student.phone || !student.email
  ).length;

  const feeTotals = summarizeFeeTotals(data.fees);
  const feeSummaries = summarizeFeesByStudent(data.fees);
  const paymentMethods = new Set(
    data.fees
      .filter((fee) => fee.payment_method && invoicePaid(fee) > 0)
      .map((fee) => fee.payment_method as string)
  );
  const intakeCount = new Set(
    data.students.map((student) => student.intake?.name).filter(Boolean)
  ).size;

  const admissionApplications = data.admissionApplications ?? [];
  const admissionCount = admissionApplications.length;
  const admissionPaidCount = admissionApplications.filter(admissionIsPaid).length;
  const admissionAdmittedCount = admissionApplications.filter(admissionIsAdmitted).length;
  const admissionPendingCount = admissionApplications.filter(admissionIsPendingPayment).length;
  const admissionRejectedCount = admissionApplications.filter(admissionIsRejected).length;
  const admissionProgramCount = new Set(
    admissionApplications.map((application) => application.program_id).filter(Boolean)
  ).size;
  const admissionIntakeCount = new Set(
    admissionApplications.map((application) => application.intake_id).filter(Boolean)
  ).size;

  return {
    'student-reports': {
      key: 'student-reports',
      title: 'Student Reports',
      description:
        'Student population, admissions, programme, intake, status and profile information.',
      accent: 'blue',
      icon: Users,
      reports: [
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
          count: data.byStatus.active ?? 0,
          icon: UserCheck,
        },
        {
          key: 'inactive-students',
          title: 'Inactive Students',
          description: 'Inactive student records with phone and email',
          count: data.byStatus.inactive ?? 0,
          icon: UserX,
        },
        {
          key: 'graduated-students',
          title: 'Graduated Students',
          description: 'Graduated students with contact details',
          count: data.byStatus.graduated ?? 0,
          icon: GraduationCap,
        },
        {
          key: 'withdrawn-students',
          title: 'Withdrawn Students',
          description: 'Withdrawn students with contact details',
          count: data.byStatus.withdrawn ?? 0,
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
          count: incompleteProfiles,
          icon: AlertCircle,
        },
      ],
    },
    'admission-reports': {
      key: 'admission-reports',
      title: 'Admission Reports',
      description:
        'Online applications, admission fee payments, admitted applicants and conversion by programme and intake.',
      accent: 'teal',
      icon: UserPlus,
      reports: [
        {
          key: 'admission-applications',
          title: 'All Applications',
          description: 'Complete list of online admission applications with contacts and status',
          count: admissionCount,
          icon: FileText,
        },
        {
          key: 'admission-pending-payments',
          title: 'Awaiting Payment',
          description: 'Applications whose admission fee has not yet been verified',
          count: admissionPendingCount,
          icon: Clock,
        },
        {
          key: 'admission-paid',
          title: 'Payment Verified',
          description: 'Applicants whose admission fee payment is verified',
          count: admissionPaidCount,
          icon: CreditCard,
        },
        {
          key: 'admission-admitted',
          title: 'Admitted Applicants',
          description: 'Applicants marked as admitted with admission numbers',
          count: admissionAdmittedCount,
          icon: UserCheck,
        },
        {
          key: 'admission-rejected',
          title: 'Rejected / Withdrawn',
          description: 'Applications marked not successful or withdrawn',
          count: admissionRejectedCount,
          icon: UserX,
        },
        {
          key: 'admission-by-program',
          title: 'Applications by Programme',
          description: 'Application, payment and admission conversion by programme',
          count: admissionProgramCount,
          icon: Briefcase,
        },
        {
          key: 'admission-by-intake',
          title: 'Applications by Intake',
          description: 'Application, payment and admission conversion by intake',
          count: admissionIntakeCount,
          icon: Calendar,
        },
        {
          key: 'admission-fee-payments',
          title: 'Admission Fee Payments',
          description: 'Admission fee amounts, payment status, receipts and dates',
          count: admissionCount,
          icon: Banknote,
        },
      ],
    },
    'academic-reports': {
      key: 'academic-reports',
      title: 'Academic Reports',
      description:
        'Enrollments, programme enrollment, unit enrollment, academic records and attendance.',
      accent: 'green',
      icon: BookOpen,
      reports: [
        {
          key: 'enrollments',
          title: 'Enrollments',
          description: 'Student unit enrollments with contact details',
          count: data.enrollments.length,
          icon: ClipboardList,
        },
        {
          key: 'program-enrollment-summary',
          title: 'Programme Enrollment',
          description: 'Active and total students by programme',
          count: data.programs.length,
          icon: Briefcase,
        },
        {
          key: 'unit-enrollments',
          title: 'Unit / Subject Enrollment',
          description: 'Every unit enrollment with student contacts',
          count: data.enrollments.length,
          icon: BookOpen,
        },
        {
          key: 'student-academic-records',
          title: 'Student Academic Records',
          description: 'Enrollment and grade records with student contacts',
          count: data.enrollments.length,
          icon: GraduationCap,
        },
        {
          key: 'attendance',
          title: 'Attendance',
          description: 'Attendance register with student phone and email',
          count: data.attendance.length,
          icon: CalendarCheck,
        },
      ],
    },
    'finance-reports': {
      key: 'finance-reports',
      title: 'Finance Reports',
      description:
        'Fee payments, payment history, outstanding fees, collections and payment analysis.',
      accent: 'purple',
      icon: Banknote,
      reports: [
        {
          key: 'fee-summary',
          title: 'Fee Payments',
          description: 'Billed, collected, outstanding and credit totals',
          count: feeTotals.invoiceCount,
          icon: CreditCard,
        },
        {
          key: 'fee-ledger',
          title: 'Payment History',
          description: 'Every invoice with student contact details',
          count: feeSummaries.length,
          icon: FileText,
        },
        {
          key: 'outstanding-fees',
          title: 'Outstanding Fees',
          description: 'Students whose combined invoices still have a balance',
          count: feeTotals.studentsWithBalance,
          icon: DollarSign,
        },
        {
          key: 'fully-paid-students',
          title: 'Fully Paid Students',
          description: 'Students whose combined invoices are fully settled',
          count: feeTotals.settledStudents,
          icon: Wallet,
        },
        {
          key: 'students-with-balances',
          title: 'Students with Balances',
          description: 'Students whose combined invoices still have a balance',
          count: feeTotals.studentsWithBalance,
          icon: DollarSign,
        },
        {
          key: 'zero-payment-students',
          title: 'Zero Payment',
          description: 'Students with billed invoices and no payment recorded',
          count: feeTotals.unpaidStudents,
          icon: CreditCard,
        },
        {
          key: 'partially-paid-students',
          title: 'Partially Paid',
          description: 'Students who have paid part of their balance',
          count: feeTotals.partialStudents,
          icon: Clock,
        },
        {
          key: 'fee-collection-by-date',
          title: 'Collection by Date',
          description: 'Money received grouped by payment date',
          count: feeTotals.invoiceCount,
          icon: Calendar,
        },
        {
          key: 'fee-collection-by-program',
          title: 'Collection by Programme',
          description: 'Fee collection performance by programme',
          count: feeTotals.invoiceCount,
          icon: Briefcase,
        },
        {
          key: 'fee-collection-by-method',
          title: 'Collection by Method',
          description: 'Fee collection grouped by payment method',
          count: paymentMethods.size,
          icon: Banknote,
        },
      ],
    },
    'administrative-reports': {
      key: 'administrative-reports',
      title: 'Administrative Reports',
      description:
        `Executive summary, student admission statistics, programme statistics and data quality reports.`,
      accent: 'orange',
      icon: ClipboardList,
      reports: [
        {
          key: 'executive-summary',
          title: 'Executive Summary',
          description: 'College-wide snapshot of students, programmes and finance',
          count: totalStudents,
          icon: BarChart3,
        },
        {
          key: 'admission-statistics',
          title: 'Admission Statistics',
          description: 'Admission counts by programme and status',
          count: totalStudents,
          icon: TrendingUp,
        },
        {
          key: 'intake-summary',
          title: 'Intake Statistics',
          description: 'Student counts by intake',
          count: intakeCount,
          icon: Calendar,
        },
        {
          key: 'programs',
          title: 'Programme Statistics',
          description: 'Programme register and tuition',
          count: data.programs.length,
          icon: Briefcase,
        },
        {
          key: 'courses',
          title: 'Unit Register',
          description: 'Units and fees by programme',
          count: data.courses.length,
          icon: BookOpen,
        },
        {
          key: 'graduated-students',
          title: 'Graduated Students',
          description: 'Graduated students with contact details',
          count: data.byStatus.graduated ?? 0,
          icon: GraduationCap,
        },
        {
          key: 'withdrawn-students',
          title: 'Withdrawn Students',
          description: 'Withdrawn students with contact details',
          count: data.byStatus.withdrawn ?? 0,
          icon: Users,
        },
        {
          key: 'data-quality-students-without-programs',
          title: 'Students Without Programmes',
          description: 'Data quality: missing programme assignment',
          count: data.students.filter((student) => !student.program_id).length,
          icon: AlertTriangle,
        },
        {
          key: 'data-quality-students-without-intake',
          title: 'Students Without Intake',
          description: 'Data quality: missing intake assignment',
          count: data.students.filter((student) => !student.intake_id).length,
          icon: AlertTriangle,
        },
        {
          key: 'data-quality-students-without-phone',
          title: 'Students Without Phone',
          description: 'Data quality: missing phone on student profile',
          count: data.students.filter((student) => !student.phone).length,
          icon: Phone,
        },
        {
          key: 'data-quality-students-without-email',
          title: 'Students Without Email',
          description: 'Data quality: missing email on student profile',
          count: data.students.filter((student) => !student.email).length,
          icon: Mail,
        },
      ],
    },
  };
}
