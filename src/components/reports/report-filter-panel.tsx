'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Select from '@/components/ui/select';
import { DEFAULT_REPORT_FILTERS, isAdmissionReportKey, type ReportFilters, type ReportKey } from '@/lib/reports/build-report-table';
import type { ReportsBundle } from '@/app/actions/reports';
import {
  ADMISSION_PAYMENT_LABELS,
  ADMISSION_PAYMENT_STATUSES,
  ADMISSION_STATUSES,
  ADMISSION_STATUS_LABELS,
} from '@/lib/admissions-constants';
import { ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';

const STUDENT_STATUS = ['active', 'inactive', 'graduated', 'suspended', 'withdrawn'];
const PAYMENT_STATUS = ['pending', 'paid', 'partial', 'overdue', 'waived'];
const ENROLLMENT_STATUS = ['pending', 'active', 'completed', 'dropped'];
const ATTENDANCE_STATUS = ['present', 'absent', 'late', 'excused'];

export function ReportFilterPanel({
  data,
  reportKey,
  draft,
  onDraftChange,
  onApply,
  onClear,
}: {
  data: ReportsBundle;
  reportKey: ReportKey;
  draft: ReportFilters;
  onDraftChange: (filters: ReportFilters) => void;
  onApply: () => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(true);

  const isAdmission = isAdmissionReportKey(reportKey);
  const isStudent = !isAdmission && (reportKey.includes('student') || ['active-students', 'inactive-students', 'new-admissions', 'graduated-students', 'withdrawn-students'].includes(reportKey));
  const isFinance = !isAdmission && (reportKey.includes('fee') || reportKey.includes('paid') || reportKey.includes('balances') || reportKey.includes('payment'));
  const isEnrollment = reportKey.includes('enrollment') || reportKey === 'student-academic-records' || reportKey === 'unit-enrollments';
  const isAttendance = reportKey === 'attendance';
  const showDates = isAdmission || isFinance || isAttendance || isStudent || isEnrollment;
  const showProgram = reportKey !== 'executive-summary';
  const showIntake = isAdmission || isStudent || isFinance || isEnrollment || isAttendance;
  const showGender = isAdmission || isStudent;
  const showPayment = isAdmission || isFinance;
  const showStatus = isAdmission || (reportKey !== 'executive-summary' && reportKey !== 'programs' && reportKey !== 'courses' && !isFinance);

  const statusOptions = useMemo(() => {
    if (isAdmission) {
      return [
        { value: '', label: 'All application statuses' },
        ...ADMISSION_STATUSES.map((value) => ({ value, label: ADMISSION_STATUS_LABELS[value] })),
      ];
    }
    const values = isFinance
      ? PAYMENT_STATUS
      : isEnrollment
        ? ENROLLMENT_STATUS
        : isAttendance
          ? ATTENDANCE_STATUS
          : STUDENT_STATUS;
    return [{ value: '', label: 'All statuses' }, ...values.map((value) => ({ value, label: value }))];
  }, [isAdmission, isAttendance, isEnrollment, isFinance]);

  const paymentOptions = isAdmission
    ? [
        { value: '', label: 'All admission payment statuses' },
        ...ADMISSION_PAYMENT_STATUSES.map((value) => ({ value, label: ADMISSION_PAYMENT_LABELS[value] })),
      ]
    : [
        { value: '', label: 'All payment statuses' },
        ...PAYMENT_STATUS.map((value) => ({ value, label: value })),
      ];

  function update<K extends keyof ReportFilters>(key: K, value: ReportFilters[K]) {
    onDraftChange({ ...draft, [key]: value });
  }

  return (
    <section className="no-print rounded-xl border border-slate-200 bg-white">
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-3 text-left md:hidden"
        onClick={() => setOpen((current) => !current)}
      >
        <span className="text-sm font-semibold text-slate-900">Filters</span>
        <ChevronDown className={`h-4 w-4 text-slate-500 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      <div className={`${open ? 'block' : 'hidden'} space-y-4 p-4 md:block`}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {showProgram && (
            <Select
              label="Programme"
              value={draft.programId}
              onChange={(value) => update('programId', value)}
              options={[
                { value: '', label: 'All programmes' },
                ...data.programs.map((program) => ({ value: program.id, label: program.name })),
              ]}
            />
          )}
          {showIntake && (
            <Select
              label="Intake"
              value={draft.intakeId}
              onChange={(value) => update('intakeId', value)}
              options={[
                { value: '', label: 'All intakes' },
                ...data.intakes.map((intake) => ({ value: intake.id, label: intake.name })),
              ]}
            />
          )}
          {showStatus && (
            <Select
              label={isAdmission ? 'Application Status' : 'Student / Record Status'}
              value={draft.status}
              onChange={(value) => update('status', value)}
              options={statusOptions}
            />
          )}
          {showGender && (
            <Select
              label="Gender"
              value={draft.gender}
              onChange={(value) => update('gender', value)}
              options={[
                { value: '', label: 'All' },
                { value: 'male', label: 'Male' },
                { value: 'female', label: 'Female' },
                { value: 'other', label: 'Other' },
              ]}
            />
          )}
          {showPayment && (
            <Select
              label={isAdmission ? 'Admission Payment Status' : 'Payment Status'}
              value={draft.paymentStatus}
              onChange={(value) => update('paymentStatus', value)}
              options={paymentOptions}
            />
          )}
          <Input
            label={isAdmission ? 'Applicant Name' : 'Student Name'}
            value={draft.studentName}
            onChange={(event) => update('studentName', event.target.value)}
            placeholder="First or last name"
          />
          <Input
            label={isAdmission ? 'Application / Admission No.' : 'Admission Number'}
            value={draft.admissionNumber}
            onChange={(event) => update('admissionNumber', event.target.value)}
            placeholder={isAdmission ? 'Application or admission no.' : 'Admission no.'}
          />
          {showDates && (
            <>
              <Input label="Date From" type="date" value={draft.dateFrom} onChange={(event) => update('dateFrom', event.target.value)} />
              <Input label="Date To" type="date" value={draft.dateTo} onChange={(event) => update('dateTo', event.target.value)} />
            </>
          )}
          <Input
            label="Search"
            value={draft.search}
            onChange={(event) => update('search', event.target.value)}
            placeholder={isAdmission ? 'Name, application no., email, receipt...' : 'Name, admission no., email...'}
            className="sm:col-span-2"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onApply}>
            Apply Filters
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              onDraftChange(DEFAULT_REPORT_FILTERS);
              onClear();
            }}
          >
            Clear Filters
          </Button>
        </div>
      </div>
    </section>
  );
}
