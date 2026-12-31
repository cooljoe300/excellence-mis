'use server';

import { createClient } from '@/lib/supabase/server';
import { splitFeeInvoices, summarizeFeeTotals } from '@/lib/fee-money';
import type { DashboardStats } from '@/lib/types';

export interface AdminDashboardStats {
  totalUsers: number;
  admins: number;
  staff: number;
  teachers: number;
  students: number;
}

export interface EnhancedDashboardStats extends DashboardStats {
  newAdmissionsThisMonth: number;
  studentsByProgram: { programName: string; count: number }[];
  studentsByStatus: { status: string; count: number }[];
  totalExpectedFees: number;
  feesCollected: number;
  tuitionExpectedFees: number;
  tuitionCollected: number;
  admissionFeesExpected: number;
  admissionFeesCollected: number;
  outstandingFees: number;
  creditBalance: number;
  studentsWithOutstanding: number;
  studentsWithCredits: number;
}

/**
 * Registered students only — applicants with no unit-fee payment recorded yet
 * are not in the register. Falls back if migration 064 has not been applied so the
 * dashboard keeps rendering.
 */
async function countRegisteredStudents(
  supabase: Awaited<ReturnType<typeof createClient>>,
  activeOnly = false
) {
  const run = (excludeProvisional: boolean) => {
    let query = supabase.from('students').select('id', { count: 'exact', head: true });
    if (activeOnly) query = query.eq('status', 'active');
    if (excludeProvisional) query = query.eq('provisional', false);
    return query;
  };

  const filtered = await run(true);
  if (!filtered.error) return filtered.count ?? 0;
  if (filtered.error.message.includes('provisional')) {
    const fallback = await run(false);
    return fallback.count ?? 0;
  }
  return 0;
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const supabase = await createClient();

  const [
    totalStudents,
    activeStudents,
    programsRes,
    coursesRes,
    enrollmentsRes,
    feesRes,
  ] = await Promise.all([
    countRegisteredStudents(supabase),
    countRegisteredStudents(supabase, true),
    supabase.from('programs').select('id', { count: 'exact', head: true }).eq('is_active', true),
    supabase.from('courses').select('id', { count: 'exact', head: true }).eq('is_active', true),
    supabase.from('enrollments').select('id', { count: 'exact', head: true }).eq('status', 'active'),
    supabase.from('fee_payments').select('amount, amount_paid, status, description'),
  ]);

  // `fee_payments.amount` already reflects discounts and item changes. Keep
  // admission/application fees separate from tuition revenue and invoice counts.
  const fees = (feesRes.data ?? []) as Array<{
    amount: number;
    amount_paid: number;
    status: string;
    description?: string | null;
  }>;
  const { tuitionFees, admissionFees } = splitFeeInvoices(fees);

  const pendingFees = tuitionFees.filter(
    (f) => f.status === 'pending' || f.status === 'partial'
  ).length;
  const overdueFees = tuitionFees.filter((f) => f.status === 'overdue').length;
  const tuitionRevenue = tuitionFees.reduce((sum, f) => sum + Number(f.amount_paid ?? 0), 0);
  const admissionFeesCollected = admissionFees.reduce(
    (sum, f) => sum + Number(f.amount_paid ?? 0),
    0
  );
  const totalRevenue = tuitionRevenue + admissionFeesCollected;

  return {
    totalStudents,
    activeStudents,
    totalPrograms: programsRes.count ?? 0,
    totalCourses: coursesRes.count ?? 0,
    activeEnrollments: enrollmentsRes.count ?? 0,
    pendingFees,
    overdueFees,
    totalRevenue,
    tuitionRevenue,
    admissionFeesCollected,
  };
}

export async function getEnhancedDashboardStats(): Promise<EnhancedDashboardStats> {
  const supabase = await createClient();
  const now = new Date();
  const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    baseStats,
    newAdmissionsRes,
    programDistributionRes,
    statusDistributionRes,
    feesWithStudentsRes,
  ] = await Promise.all([
    getDashboardStats(),
    supabase
      .from('students')
      .select('id, provisional')
      .gte('enrollment_date', firstDayOfMonth.toISOString()),
    supabase
      .from('students')
      .select('program:programs(name), provisional')
      .not('program_id', 'is', null),
    supabase
      .from('students')
      .select('status, provisional'),
    supabase
      .from('fee_payments')
      .select('amount, amount_paid, status, student_id, description')
  ]);

  // Process program distribution
  const programMap = new Map<string, number>();
  programDistributionRes.data?.forEach((student) => {
    if ((student as { provisional?: boolean }).provisional) return;
    const programName = student.program && typeof student.program === 'object' && 'name' in student.program 
      ? (student.program as { name: string }).name 
      : 'Unassigned';
    programMap.set(programName, (programMap.get(programName) || 0) + 1);
  });

  const studentsByProgram = Array.from(programMap.entries())
    .map(([programName, count]) => ({ programName, count }))
    .sort((a, b) => b.count - a.count);

  // Process status distribution
  const statusMap = new Map<string, number>();
  statusDistributionRes.data?.forEach((student) => {
    if ((student as { provisional?: boolean }).provisional) return;
    statusMap.set(student.status, (statusMap.get(student.status) || 0) + 1);
  });

  const studentsByStatus = Array.from(statusMap.entries())
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => b.count - a.count);

  // Process financial data from the authoritative invoice amounts. Admission
  // fees are tracked separately from tuition balances.
  const fees = (feesWithStudentsRes.data ?? []) as Array<{
    amount: number;
    amount_paid: number;
    status: string;
    student_id: string;
    description?: string | null;
  }>;
  const { tuitionFees, admissionFees } = splitFeeInvoices(fees);

  const tuitionTotals = summarizeFeeTotals(tuitionFees);
  const admissionTotals = summarizeFeeTotals(admissionFees);

  return {
    ...baseStats,
    newAdmissionsThisMonth:
      (newAdmissionsRes.data ?? []).filter(
        (student) => !(student as { provisional?: boolean }).provisional
      ).length,
    studentsByProgram,
    studentsByStatus,
    totalExpectedFees: tuitionTotals.billed + admissionTotals.billed,
    feesCollected: tuitionTotals.paid + admissionTotals.paid,
    tuitionExpectedFees: tuitionTotals.billed,
    tuitionCollected: tuitionTotals.paid,
    admissionFeesExpected: admissionTotals.billed,
    admissionFeesCollected: admissionTotals.paid,
    outstandingFees: tuitionTotals.outstanding,
    creditBalance: tuitionTotals.credit,
    studentsWithOutstanding: tuitionTotals.studentsWithBalance,
    studentsWithCredits: tuitionTotals.creditStudents,
  };
}

export async function getRecentStudents(limit = 5) {
  const supabase = await createClient();
  const { data } = await supabase
    .from('students')
    .select('*, program:programs(name)')
    .order('created_at', { ascending: false })
    .limit(limit * 2);
  return (data ?? [])
    .filter((student) => !(student as { provisional?: boolean }).provisional)
    .slice(0, limit);
}

export async function getProfile() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await (supabase.auth as any).getUser();
  if (!user) return null;

  const { data } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();
  return data;
}

export async function getAdminDashboardStats(): Promise<AdminDashboardStats> {
  const supabase = await createClient();

  const [{ count: totalUsers }, { count: admins }, { count: staff }, { count: teachers }, { count: students }] =
    await Promise.all([
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin'),
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'staff'),
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'teacher'),
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'student'),
    ]);

  return {
    totalUsers: totalUsers ?? 0,
    admins: admins ?? 0,
    staff: staff ?? 0,
    teachers: teachers ?? 0,
    students: students ?? 0,
  };
}
