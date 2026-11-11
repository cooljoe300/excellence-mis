'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader, DataTable, EmptyState } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import Select from '@/components/ui/select';
import { Modal } from '@/components/ui/modal';
import { Alert } from '@/components/ui/alert';
import { useToast } from '@/components/ui/toast';
import { createEnrollment } from '@/app/actions/enrollments';
import { DeregistrationRequestsPanel } from '@/components/enrollments/deregistration-requests-panel';
import type { AcademicTerm, Course, Enrollment, Student, StudentDeregistrationRequest } from '@/lib/types';
import { formatCurrency, formatDate, getAdmissionNumber } from '@/lib/utils';
import { ClipboardList, Search, Filter, RefreshCw, Download, Eye, User, FileText, CreditCard, MoreHorizontal, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';

type GroupedStudentEnrollment = {
  key: string;
  studentId: string;
  termId: string;
  student: Student;
  term: AcademicTerm;
  units: { enrollment: Enrollment; course: Course }[];
  totalFee: number;
  feesPaid: number;
  feesBalance: number;
  enrolledAt: string;
};

type SortKey =
  | 'admission'
  | 'student'
  | 'program'
  | 'feesPaid'
  | 'feesBalance'
  | 'term'
  | 'units'
  | 'status'
  | 'totalFee'
  | 'enrolled';

function getSortValue(group: GroupedStudentEnrollment, key: SortKey): string | number {
  switch (key) {
    case 'admission':
      return getAdmissionNumber(group.student) ?? '';
    case 'student':
      return `${group.student?.first_name ?? ''} ${group.student?.last_name ?? ''}`;
    case 'program':
      return (group.student?.program as { name: string } | null)?.name ?? 'Not Assigned';
    case 'feesPaid':
      return group.feesPaid;
    case 'feesBalance':
      return group.feesBalance;
    case 'term':
      return group.term?.name ?? '';
    case 'units':
      return group.units.length;
    case 'status':
      return group.units.map((u) => u.enrollment.status).join(', ');
    case 'totalFee':
      return group.totalFee;
    case 'enrolled':
      return group.enrolledAt;
  }
}

function groupEnrollmentsByStudent(enrollments: Enrollment[]): GroupedStudentEnrollment[] {
  const map = new Map<string, GroupedStudentEnrollment>();

  for (const enrollment of enrollments) {
    const student = enrollment.student as Student;
    const term = enrollment.term as AcademicTerm;
    const course = enrollment.course as Course;
    const key = `${enrollment.student_id}:${enrollment.term_id}`;

    if (!map.has(key)) {
      // Use totalFees, feesPaid, and feesBalance from the enriched enrollment data
      const totalFees = (enrollment as any).totalFees || 0;
      const feesPaid = (enrollment as any).feesPaid || 0;
      const feesBalance = (enrollment as any).feesBalance || 0;
      
      map.set(key, {
        key,
        studentId: enrollment.student_id,
        termId: enrollment.term_id,
        student,
        term,
        units: [],
        totalFee: totalFees,
        feesPaid,
        feesBalance,
        enrolledAt: enrollment.enrolled_at,
      });
    }

    const group = map.get(key)!;
    group.units.push({ enrollment, course });
    if (enrollment.enrolled_at > group.enrolledAt) {
      group.enrolledAt = enrollment.enrolled_at;
    }
  }

  return Array.from(map.values()).sort((a, b) => b.enrolledAt.localeCompare(a.enrolledAt));
}

function EnrollmentFormModal({
  students,
  courses,
  terms,
  onClose,
}: {
  students: Student[];
  courses: Course[];
  terms: AcademicTerm[];
  onClose: () => void;
}) {
  const router = useRouter();
  const { success } = useToast();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    const result = await createEnrollment(new FormData(e.currentTarget));
    if (result.error) {
      setError(result.error);
      setLoading(false);
      return;
    }
    success('Enrollment created successfully');
    router.refresh();
    onClose();
  }

  return (
    <Modal open onClose={onClose} title="New Enrollment" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
          <Select
            name="student_id"
            label="Student"
            options={[
              { value: '', label: 'Select student' },
              ...students.map((s) => ({
                value: s.id,
                label: `${getAdmissionNumber(s)} — ${s.first_name} ${s.last_name}`,
              })),
            ]}
            required
          />
          <Select
            name="course_id"
            label="Course / Unit"
            options={[
              { value: '', label: 'Select unit' },
              ...courses.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` })),
            ]}
            required
          />
          <Select
            name="term_id"
            label="Academic term"
            options={[
              { value: '', label: 'Select term' },
              ...terms.map((t) => ({ value: t.id, label: t.name })),
            ]}
            required
          />
          <Select
            name="status"
            label="Status"
            defaultValue="active"
            options={[
              { value: 'pending', label: 'Pending' },
              { value: 'active', label: 'Active' },
              { value: 'completed', label: 'Completed' },
              { value: 'dropped', label: 'Dropped' },
            ]}
          />
          {error && <Alert variant="error">{error}</Alert>}
          <div className="flex flex-col-reverse sm:flex-row gap-2 justify-end pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Saving...' : 'Enroll'}
            </Button>
          </div>
        </form>
    </Modal>
  );
}

export function EnrollmentsClient({
  enrollments,
  students,
  courses,
  terms,
  pendingDeregistrations = [],
  deregistrationCourseMap = {},
}: {
  enrollments: Enrollment[];
  students: Student[];
  courses: Course[];
  terms: AcademicTerm[];
  pendingDeregistrations?: StudentDeregistrationRequest[];
  deregistrationCourseMap?: Record<string, { code: string; name: string }>;
}) {
  const [showForm, setShowForm] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const grouped = useMemo(() => groupEnrollmentsByStudent(enrollments), [enrollments]);

  const filteredGroups = useMemo(() => {
    return grouped.filter((group) => {
      const matchesSearch = 
        searchQuery === '' ||
        group.student?.first_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        group.student?.last_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        getAdmissionNumber(group.student).toLowerCase().includes(searchQuery.toLowerCase());
      
      const matchesStatus = 
        statusFilter === 'all' ||
        group.units.some(u => u.enrollment.status === statusFilter);
      
      return matchesSearch && matchesStatus;
    });
  }, [grouped, searchQuery, statusFilter]);

  const sortedGroups = useMemo(() => {
    if (!sortKey) return filteredGroups;
    return [...filteredGroups].sort((a, b) => {
      const av = getSortValue(a, sortKey);
      const bv = getSortValue(b, sortKey);
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).trim().toLowerCase().localeCompare(String(bv).trim().toLowerCase());
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filteredGroups, sortKey, sortDir]);

  function SortableTh({ label, sortId }: { label: string; sortId: SortKey }) {
    const active = sortKey === sortId;
    return (
      <th className="px-3 py-2.5 text-left font-semibold text-slate-700">
        <button
          type="button"
          onClick={() => {
            if (active) {
              setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
            } else {
              setSortKey(sortId);
              setSortDir('asc');
            }
          }}
          className={`inline-flex items-center gap-1 ${active ? 'text-slate-900' : 'hover:text-slate-900'}`}
        >
          {label}
          {active ? (
            sortDir === 'asc' ? (
              <ArrowUp className="h-3 w-3" />
            ) : (
              <ArrowDown className="h-3 w-3" />
            )
          ) : (
            <ArrowUpDown className="h-3 w-3 opacity-40" />
          )}
        </button>
      </th>
    );
  }

  const activeCount = grouped.filter(g => g.units.some(u => u.enrollment.status === 'active')).length;
  const pendingCount = grouped.filter(g => g.units.some(u => u.enrollment.status === 'pending')).length;
  const completedCount = grouped.filter(g => g.units.every(u => u.enrollment.status === 'completed')).length;

  const totalFeesPaid = grouped.reduce((sum, g) => sum + g.feesPaid, 0);
  const totalFeesBalance = grouped.reduce((sum, g) => sum + g.feesBalance, 0);

  return (
    <div>
      <PageHeader
        title="Enrollments"
        description="One record per student showing all registered units"
        action={<Button onClick={() => setShowForm(true)}>+ New Enrollment</Button>}
      />

      <div className="mb-6">
        <DeregistrationRequestsPanel
          requests={pendingDeregistrations}
          courseMap={deregistrationCourseMap}
        />
      </div>

      {grouped.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No enrollments yet"
          description="Create your first enrollment to register a student in a course."
          action={<Button onClick={() => setShowForm(true)}>+ New Enrollment</Button>}
        />
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <p className="text-xs text-slate-500">Total Enrollments</p>
              <p className="text-lg font-semibold text-slate-900">{grouped.length}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <p className="text-xs text-slate-500">Active</p>
              <p className="text-lg font-semibold text-emerald-600">{activeCount}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <p className="text-xs text-slate-500">Pending</p>
              <p className="text-lg font-semibold text-amber-600">{pendingCount}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <p className="text-xs text-slate-500">Completed</p>
              <p className="text-lg font-semibold text-blue-600">{completedCount}</p>
            </div>
          </div>

          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
              <p className="text-xs text-emerald-700">Total Fees Paid</p>
              <p className="text-lg font-semibold text-emerald-900">{formatCurrency(totalFeesPaid)}</p>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-xs text-amber-700">Total Fees Outstanding</p>
              <p className="text-lg font-semibold text-amber-900">{formatCurrency(totalFeesBalance)}</p>
            </div>
          </div>

          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search by name or admission #..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
              <option value="completed">Completed</option>
              <option value="dropped">Dropped</option>
            </select>
            <Button variant="secondary" size="sm">
              <RefreshCw className="h-4 w-4 mr-2" />
              Refresh
            </Button>
          </div>

          <DataTable>
            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-semibold text-slate-700 w-12">S/N</th>
                    <SortableTh label="Admission #" sortId="admission" />
                    <SortableTh label="Student" sortId="student" />
                    <SortableTh label="Program" sortId="program" />
                    <SortableTh label="Fees Paid" sortId="feesPaid" />
                    <SortableTh label="Fees Balance" sortId="feesBalance" />
                    <SortableTh label="Term" sortId="term" />
                    <SortableTh label="Units" sortId="units" />
                    <SortableTh label="Status" sortId="status" />
                    <SortableTh label="Total Fee" sortId="totalFee" />
                    <SortableTh label="Enrolled" sortId="enrolled" />
                    <th className="px-3 py-2.5 text-right font-semibold text-slate-700">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedGroups.map((group, index) => (
                    <tr key={group.key} className={`hover:bg-slate-50 ${index % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}>
                      <td className="px-3 py-2.5 text-slate-600">{index + 1}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-600">
                        {getAdmissionNumber(group.student)}
                      </td>
                      <td className="px-3 py-2.5">
                        <Link
                          href={`/dashboard/students/${group.studentId}`}
                          className="font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                        >
                          {group.student?.first_name} {group.student?.last_name}
                        </Link>
                        <p className="text-[10px] text-slate-500 truncate max-w-[150px]">{group.student?.email}</p>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        {(group.student?.program as { name: string } | null)?.name ?? 'Not Assigned'}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-emerald-700">
                        {formatCurrency(group.feesPaid)}
                      </td>
                      <td className="px-3 py-2.5 font-semibold">
                        {group.totalFee === 0 ? (
                          <span className="text-slate-400">Fee Structure Not Set</span>
                        ) : (
                          <span className={group.feesBalance > 0 ? 'text-amber-700' : 'text-slate-900'}>
                            {formatCurrency(group.feesBalance)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{group.term?.name ?? '—'}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {group.units.slice(0, 2).map(({ enrollment, course }) => (
                            <span key={enrollment.id} className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium">
                              {course?.code}
                            </span>
                          ))}
                          {group.units.length > 2 && (
                            <span className="text-[10px] text-slate-500">+{group.units.length - 2}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {group.units.slice(0, 2).map(({ enrollment }) => (
                            <Badge key={enrollment.id} status={enrollment.status} className="text-[10px] px-1.5 py-0.5">
                              {enrollment.status}
                            </Badge>
                          ))}
                          {group.units.length > 2 && (
                            <span className="text-[10px] text-slate-500">+{group.units.length - 2}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        {formatCurrency(group.totalFee)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{formatDate(group.enrolledAt)}</td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Link href={`/dashboard/students/${group.studentId}`}>
                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" title="View Student">
                              <User className="h-3.5 w-3.5" />
                            </Button>
                          </Link>
                          <Link href={`/dashboard/students/${group.studentId}/enrollment`}>
                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" title="View Enrollment">
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                          </Link>
                          <Link href={`/dashboard/students/${group.studentId}/fees`}>
                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" title="Fee Statement">
                              <CreditCard className="h-3.5 w-3.5" />
                            </Button>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DataTable>
        </>
      )}

      {showForm && (
        <EnrollmentFormModal
          students={students}
          courses={courses}
          terms={terms}
          onClose={() => setShowForm(false)}
        />
      )}
    </div>
  );
}
