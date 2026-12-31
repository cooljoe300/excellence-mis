'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { PageHeader, DataTable } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Modal } from '@/components/ui/modal';
import { getStudents, deleteStudentCompletely, deleteStudentsCompletely } from '@/app/actions/students';
import { generateStudentLoginDetails } from '@/app/actions/students';
import { getStudentLastSeen, getStudentPresence } from '@/app/actions/students';
import { setStudentRecordingAccess } from '@/app/actions/recording-access';
import { formatCurrency, formatDate, getAdmissionNumber } from '@/lib/utils';
import { StudentSearch } from '@/components/students/student-search';
import { WhatsAppChatButton } from '@/components/ui/whatsapp-chat-button';
import type { RecordingAccessOverride, RecordingAccessReason } from '@/lib/recording-access';
import {
  MessageCircle,
  KeyRound,
  Copy,
  CheckCircle2,
  Trash2,
  AlertTriangle,
  ShieldCheck,
  ShieldOff,
  Loader2,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from 'lucide-react';

function getRegistrationSourceLabel(source: string | null): string {
  if (source === 'self_registered') return 'Self Registered';
  if (source === 'staff_registered') return 'Registered by Staff';
  return 'Unknown';
}

type StudentRow = Awaited<ReturnType<typeof getStudents>>[number];
type StudentLoginDetails = {
  admissionNumber: string | null;
  email: string | null;
  temporaryPassword: string;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
};

type SortKey =
  | 'admission'
  | 'name'
  | 'email'
  | 'program'
  | 'intakes'
  | 'source'
  | 'lms'
  | 'status'
  | 'fees'
  | 'recordings'
  | 'lastSeen'
  | 'enrolled';

const ONLINE_WINDOW_MS = 3 * 60 * 1000;
const PRESENCE_REFRESH_MS = 60 * 1000;

export default function StudentsPage() {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [whatsappModalOpen, setWhatsappModalOpen] = useState(false);
  const [loginDetails, setLoginDetails] = useState<StudentLoginDetails | null>(null);
  const [copied, setCopied] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StudentRow | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [accessUpdating, setAccessUpdating] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [lastSeen, setLastSeen] = useState<{ available: boolean; entries: Record<string, string | null>; error?: string } | null>(null);
  const [presence, setPresence] = useState<{ available: boolean; entries: Record<string, string>; error?: string } | null>(null);
  const [presenceNow, setPresenceNow] = useState(0);
  const [neverOnly, setNeverOnly] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkConfirm, setBulkConfirm] = useState('');
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [perPage, setPerPage] = useState<number | 'all'>(10);
  const [page, setPage] = useState(1);
  const selectAllRef = useRef<HTMLInputElement>(null);

  function getLastSeenValue(student: StudentRow): string | null | undefined {
    if (!lastSeen?.available) return undefined;
    const byProfile = student.profile_id ? lastSeen.entries[student.profile_id] : undefined;
    if (byProfile !== undefined) return byProfile;
    const email = student.email?.toLowerCase();
    if (email && email in lastSeen.entries) return lastSeen.entries[email];
    return null;
  }

  function formatLastSeen(value: string): string {
    const time = new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `${formatDate(value)} · ${time}`;
  }

  function formatLastSeenTime(value: string): string {
    return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function getPresenceValue(student: StudentRow): string | undefined {
    if (!presence?.available) return undefined;
    if (student.profile_id) {
      const byProfile = presence.entries[student.profile_id];
      if (byProfile) return byProfile;
    }
    const email = student.email?.toLowerCase();
    return email ? presence.entries[email] : undefined;
  }

  function isOnline(student: StudentRow): boolean {
    const seen = getPresenceValue(student);
    if (!seen || !presenceNow) return false;
    return presenceNow - new Date(seen).getTime() <= ONLINE_WINDOW_MS;
  }

  function getSortValue(student: StudentRow, key: SortKey): string | number {
    switch (key) {
      case 'admission':
        return getAdmissionNumber(student) ?? '';
      case 'name':
        return `${student.first_name} ${student.last_name}`;
      case 'email':
        return student.email ?? '';
      case 'program':
        return student.program && typeof student.program === 'object' && 'name' in student.program
          ? (student.program as { name: string }).name
          : '';
      case 'intakes':
        return student.intakes && Array.isArray(student.intakes)
          ? student.intakes.map((i: { name: string }) => i.name).join(', ')
          : '';
      case 'source':
        return getRegistrationSourceLabel(student.registration_source);
      case 'lms':
        return student.lms_sync_status ?? '';
      case 'status':
        return student.status;
      case 'fees':
        return student.feeSummary.balance;
      case 'recordings':
        return student.recordingAccess?.override === 'block'
          ? 'Restricted'
          : student.recordingAccess?.allowed
            ? 'Allowed'
            : 'Fee lock';
      case 'lastSeen':
        return getLastSeenValue(student) ?? '';
      case 'enrolled':
        return student.enrollment_date ?? '';
    }
  }

  const neverSignedIn = students.filter((s) => getLastSeenValue(s) === null);
  const onlineStudents = presence?.available ? students.filter(isOnline) : [];
  const visibleStudents = (neverOnly ? neverSignedIn : students).filter(
    (student) => !onlineOnly || isOnline(student),
  );

  const sortedStudents = sortKey
    ? [...visibleStudents].sort((a, b) => {
        const av = getSortValue(a, sortKey);
        const bv = getSortValue(b, sortKey);
        const cmp =
          typeof av === 'number' && typeof bv === 'number'
            ? av - bv
            : String(av).trim().toLowerCase().localeCompare(String(bv).trim().toLowerCase());
        return sortDir === 'asc' ? cmp : -cmp;
      })
    : visibleStudents;

  const allVisibleSelected =
    sortedStudents.length > 0 && sortedStudents.every((student) => selectedIds.has(student.id));
  const someVisibleSelected = sortedStudents.some((student) => selectedIds.has(student.id));

  const effectivePageSize = perPage === 'all' ? Math.max(sortedStudents.length, 1) : perPage;
  const totalPages = Math.max(1, Math.ceil(sortedStudents.length / effectivePageSize));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * effectivePageSize;
  const endIndex =
    perPage === 'all' ? sortedStudents.length : Math.min(startIndex + perPage, sortedStudents.length);
  const pagedStudents = sortedStudents.slice(startIndex, endIndex);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected && !allVisibleSelected;
    }
  }, [someVisibleSelected, allVisibleSelected]);

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allVisibleSelected) {
        sortedStudents.forEach((student) => next.delete(student.id));
      } else {
        sortedStudents.forEach((student) => next.add(student.id));
      }
      return next;
    });
  }

  function SortableTh({ label, sortId, align }: { label: string; sortId: SortKey; align?: 'right' }) {
    const active = sortKey === sortId;
    return (
      <th className={`whitespace-nowrap px-2 py-2 text-${align ?? 'left'} font-medium text-slate-500`}>
        <button
          type="button"
          onClick={() => {
            if (active) {
              setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
            } else {
              setSortKey(sortId);
              setSortDir('asc');
            }
            setPage(1);
          }}
          className={`inline-flex items-center gap-1 ${active ? 'text-slate-900' : 'hover:text-slate-700'}`}
        >
          {label}
          {active ? (
            sortDir === 'asc' ? (
              <ArrowUp className="h-3.5 w-3.5" />
            ) : (
              <ArrowDown className="h-3.5 w-3.5" />
            )
          ) : (
            <ArrowUpDown className="h-3.5 w-3.5 opacity-40" />
          )}
        </button>
      </th>
    );
  }

  useEffect(() => {
    async function loadStudents() {
      const [data, seen, online] = await Promise.all([
        getStudents(),
        getStudentLastSeen(),
        getStudentPresence(),
      ]);
      setStudents(data);
      setLastSeen(seen);
      setPresence(online);
      setPresenceNow(Date.now());
      setLoading(false);
    }
    loadStudents();
  }, []);

  useEffect(() => {
    if (!presence?.available) return;
    let active = true;

    async function refreshPresence() {
      const next = await getStudentPresence();
      if (active) {
        setPresence(next);
        setPresenceNow(Date.now());
      }
    }

    const interval = window.setInterval(refreshPresence, PRESENCE_REFRESH_MS);
    const handleFocus = () => {
      void refreshPresence();
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [presence?.available]);

  async function handleSendWhatsApp(studentId: string) {
    setGenerating(true);
    const result = await generateStudentLoginDetails(studentId);
    setGenerating(false);

    if (!result.success) {
      alert(result.error ?? 'Unable to generate login details.');
      return;
    }

    setLoginDetails(result);
    setWhatsappModalOpen(true);
  }

  function formatPhoneForWhatsApp(phone: string): string {
    if (!phone) return '';
    let cleaned = phone.replace(/\D/g, '');
    
    if (cleaned.startsWith('0')) {
      cleaned = '254' + cleaned.substring(1);
    }
    
    if (cleaned.startsWith('+254')) {
      cleaned = cleaned.substring(1);
    }
    
    if (!cleaned.startsWith('254')) {
      cleaned = '254' + cleaned;
    }
    
    return cleaned;
  }

  function sendWhatsApp() {
    if (!loginDetails) return;
    
    const formattedPhone = formatPhoneForWhatsApp(loginDetails.phone ?? '');
    if (!formattedPhone) {
      alert('No phone number available for this student.');
      return;
    }
    
    const message = `Hello ${loginDetails.firstName} ${loginDetails.lastName},

Your VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED Student Portal login details have been reset.

Student Portal Login Details:

Admission Number: ${loginDetails.admissionNumber}
Email: ${loginDetails.email}
Temporary Password: ${loginDetails.temporaryPassword}

Student Portal: ${window.location.origin}/student

Please log in using the temporary password. For security purposes, you will be required to create a new password immediately after your first login.

Regards,
VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED`;
    
    const encodedMessage = encodeURIComponent(message);
    const whatsappUrl = `https://wa.me/${formattedPhone}?text=${encodedMessage}`;
    window.open(whatsappUrl, '_blank');
  }

  function copyLoginDetails() {
    if (!loginDetails) return;
    const text = `Student Portal Login Details\n\nAdmission Number: ${loginDetails.admissionNumber}\nEmail: ${loginDetails.email}\nTemporary Password: ${loginDetails.temporaryPassword}\n\nStudent Portal: ${window.location.origin}/student`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function openDeleteModal(student: StudentRow) {
    setDeleteTarget(student);
    setDeleteConfirm('');
  }

  function closeDeleteModal() {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteConfirm('');
  }

  const deleteReference = deleteTarget ? getAdmissionNumber(deleteTarget) : '';
  const deleteConfirmed =
    !!deleteTarget &&
    deleteConfirm.trim().toUpperCase() === String(deleteReference).trim().toUpperCase();

  function recomputeAccess(
    student: StudentRow,
    override: RecordingAccessOverride,
  ): { allowed: boolean; reason: RecordingAccessReason } {
    if (override === 'allow') return { allowed: true, reason: 'override_allow' };
    if (override === 'block') return { allowed: false, reason: 'override_block' };

    const { paid, balance } = student.feeSummary;
    const required = student.recordingAccess?.requiredAmount ?? 0;
    if (balance <= 0.01) return { allowed: true, reason: 'settled' };
    if (required > 0 && paid + 0.01 >= required) {
      return { allowed: true, reason: 'threshold_met' };
    }
    return { allowed: false, reason: 'balance_outstanding' };
  }

  async function handleToggleRecordingAccess(student: StudentRow) {
    if (accessUpdating) return;

    const nextOverride: RecordingAccessOverride =
      student.recordingAccess?.override === 'block' ? 'inherit' : 'block';

    setAccessUpdating(student.id);
    const result = await setStudentRecordingAccess({
      studentId: student.id,
      override: nextOverride,
      minAmount: student.recordingAccess?.minAmount ?? null,
    });
    setAccessUpdating(null);

    if (result.error) {
      alert(result.error);
      return;
    }

    const status = recomputeAccess(student, nextOverride);
    setStudents((current) =>
      current.map((row) =>
        row.id === student.id
          ? {
              ...row,
              recordingAccess: {
                allowed: status.allowed,
                reason: status.reason,
                override: nextOverride,
                minAmount: row.recordingAccess?.minAmount ?? null,
                requiredAmount: row.recordingAccess?.requiredAmount ?? 0,
              },
            }
          : row,
      ),
    );
  }

  async function handleDeleteStudent() {
    if (!deleteTarget || !deleteConfirmed) return;

    setDeleting(true);
    const result = await deleteStudentCompletely(deleteTarget.id, deleteConfirm);
    setDeleting(false);

    if (result.error) {
      alert(result.error);
      return;
    }

    setStudents((current) => current.filter((student) => student.id !== deleteTarget.id));
    setSelectedIds((current) => {
      const next = new Set(current);
      next.delete(deleteTarget.id);
      return next;
    });
    setDeleteTarget(null);
    setDeleteConfirm('');

    if (result.warning) {
      alert(result.warning);
    }
  }

  const bulkConfirmed = bulkConfirm.trim().toUpperCase() === 'DELETE';

  function openBulkDeleteModal() {
    if (selectedIds.size === 0) return;
    setBulkConfirm('');
    setBulkDeleteOpen(true);
  }

  function closeBulkDeleteModal() {
    if (bulkDeleting) return;
    setBulkDeleteOpen(false);
    setBulkConfirm('');
  }

  async function handleBulkDelete() {
    if (selectedIds.size === 0 || !bulkConfirmed) return;

    const ids = Array.from(selectedIds);
    setBulkDeleting(true);
    const result = await deleteStudentsCompletely(ids, bulkConfirm);
    setBulkDeleting(false);

    if ('error' in result) {
      alert(result.error);
      return;
    }

    const deletedIds = new Set(ids.filter((id) => !result.failed.some((item) => item.id === id)));
    setStudents((current) => current.filter((student) => !deletedIds.has(student.id)));
    setSelectedIds(new Set());
    setBulkDeleteOpen(false);
    setBulkConfirm('');

    if (result.failed.length > 0) {
      alert(
        `${result.deleted} student(s) deleted. ${result.failed.length} could not be deleted:\n\n` +
          result.failed.map((item) => `• ${item.name}: ${item.error}`).join('\n'),
      );
    } else if (result.warnings > 0) {
      alert(
        `${result.deleted} student(s) deleted, but ${result.warnings} portal login(s) could not be removed. Review them in Users & Roles.`,
      );
    }
  }

  if (loading) {
    return <div className="p-8 text-center text-slate-500">Loading students...</div>;
  }

  return (
    <div>
      <PageHeader
        title="Student List"
        description="Registered students only. Applicants and admitted applicants with no unit-fee payment recorded yet are managed under Admissions and appear here automatically once any payment is made."
        action={
          <>
            <Link href="/dashboard/admissions">
              <Button variant="secondary">Open Admissions</Button>
            </Link>
            <Link href="/dashboard/students/new">
              <Button>+ Register Student</Button>
            </Link>
          </>
        }
      />

      <div className="mb-6">
        <StudentSearch />
      </div>

      {lastSeen && !lastSeen.available && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Login history could not be loaded
          {lastSeen.error ? `: ${lastSeen.error}` : '.'}
        </div>
      )}

      {(lastSeen?.available || presence?.available) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {lastSeen?.available && (
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={neverOnly}
                  onChange={(e) => {
                    setNeverOnly(e.target.checked);
                    setSelectedIds(new Set());
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded border-slate-300 accent-[#1d3d8f]"
                />
                Only students who never signed in
              </label>
            )}
            {presence?.available && (
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={onlineOnly}
                  onChange={(e) => {
                    setOnlineOnly(e.target.checked);
                    setSelectedIds(new Set());
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded border-slate-300 accent-[#1d3d8f]"
                />
                <span className="inline-flex items-center gap-1.5">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  Online now
                </span>
              </label>
            )}
            {presence?.available && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                {onlineStudents.length} online
              </span>
            )}
          </div>
          {(neverOnly || onlineOnly) && (
            <span className="text-sm text-slate-500">
              {visibleStudents.length} of {students.length} students
            </span>
          )}
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
          <span className="text-sm text-slate-600">
            {selectedIds.size} student{selectedIds.size === 1 ? '' : 's'} selected
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>
              Clear selection
            </Button>
            <Button variant="danger" size="sm" onClick={openBulkDeleteModal}>
              <Trash2 className="mr-2 h-4 w-4" />
              Delete selected ({selectedIds.size})
            </Button>
          </div>
        </div>
      )}

      {students.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white py-16 text-center">
          <p className="font-medium text-slate-700">No registered students found.</p>
          <p className="mt-1 text-sm text-slate-500">
            Applicants and admitted applicants with no unit-fee payment recorded yet are under
            Admissions, not the Student List.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-4 text-sm">
            <Link href="/dashboard/admissions" className="text-blue-700 hover:underline">
              Open Admissions
            </Link>
            <Link href="/dashboard/students/new" className="text-blue-700 hover:underline">
              Register a student
            </Link>
          </div>
        </div>
      ) : (
        <>
        <DataTable>
          <table className="w-full text-[13px]">
            <thead className="border-b border-slate-100 bg-slate-50">
              <tr>
                <th className="w-8 px-2 py-2 text-left font-medium text-slate-500">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    disabled={sortedStudents.length === 0}
                    aria-label="Select all students"
                    title="Select all students in this view"
                    className="h-4 w-4 rounded border-slate-300 accent-[#1d3d8f]"
                  />
                </th>
                <th className="w-10 px-2 py-2 text-left font-medium text-slate-500">S/N</th>
                <SortableTh label="Admission #" sortId="admission" />
                <SortableTh label="Name" sortId="name" />
                <SortableTh label="Email" sortId="email" />
                <SortableTh label="Program" sortId="program" />
                <SortableTh label="Intake(s)" sortId="intakes" />
                <SortableTh label="Source" sortId="source" />
                <SortableTh label="LMS" sortId="lms" />
                <SortableTh label="Status" sortId="status" />
                <SortableTh label="Fees" sortId="fees" />
                <SortableTh label="Recordings" sortId="recordings" />
                <SortableTh label="Last Seen" sortId="lastSeen" />
                <SortableTh label="Enrolled" sortId="enrolled" />
                <th className="px-2 py-2 text-right font-medium text-slate-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedStudents.map((student, index) => (
                <tr
                  key={student.id}
                  className={`hover:bg-slate-50 ${selectedIds.has(student.id) ? 'bg-blue-50/60' : ''}`}
                >
                  <td className="px-2 py-2">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(student.id)}
                      onChange={() => toggleSelected(student.id)}
                      aria-label={`Select ${student.first_name} ${student.last_name}`}
                      className="h-4 w-4 rounded border-slate-300 accent-[#1d3d8f]"
                    />
                  </td>
                  <td className="px-2 py-2 text-slate-600">{startIndex + index + 1}</td>
                  <td className="whitespace-nowrap px-2 py-2 font-mono text-[11px]">
                    {getAdmissionNumber(student)}
                  </td>
                  <td className="px-2 py-2 font-medium text-slate-900">
                    <div className="flex items-center gap-1.5">
                      {isOnline(student) && (
                        <span className="relative flex h-2 w-2 shrink-0" title="Online now">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                        </span>
                      )}
                      <span
                        className="block max-w-[140px] truncate"
                        title={`${student.first_name} ${student.last_name}`}
                      >
                        {student.first_name} {student.last_name}
                      </span>
                    </div>
                  </td>
                  <td className="px-2 py-2 text-slate-600">
                    <span className="block max-w-[130px] truncate" title={student.email ?? ''}>
                      {student.email}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-slate-600">
                    {student.program && typeof student.program === 'object' && 'name' in student.program ? (student.program as { name: string }).name : '—'}
                  </td>
                  <td className="px-2 py-2 text-slate-600">
                    {student.intakes && Array.isArray(student.intakes) && student.intakes.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {student.intakes.map((intake: { id: string; name: string }) => (
                          <Badge key={intake.id} status="pending" variant="outline" className="whitespace-nowrap px-1.5">
                            {intake.name}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2">
                    <Badge
                      status={student.registration_source === 'self_registered' ? 'pending' : 'active'}
                      className="whitespace-nowrap px-1.5"
                    >
                      {getRegistrationSourceLabel(student.registration_source)}
                    </Badge>
                  </td>
                  <td className="px-2 py-2">
                    <Badge
                      status={
                        student.lms_sync_status === 'synced'
                          ? 'active'
                          : student.lms_sync_status === 'failed'
                            ? 'withdrawn'
                            : 'pending'
                      }
                    >
                      {student.lms_sync_status === 'synced'
                        ? 'Imported'
                        : student.lms_sync_status === 'failed'
                          ? 'Failed'
                          : 'Pending'}
                    </Badge>
                  </td>
                  <td className="px-2 py-2">
                    <Badge status={student.status}>{student.status}</Badge>
                  </td>
                  <td className="px-2 py-2">
                    <div className="whitespace-nowrap">
                      {student.feeSummary.billed <= 0 ? (
                        <>
                          <span className="font-medium text-amber-600">Not billed</span>
                          <span className="block text-[10px] text-slate-400">
                            No fee invoice raised yet
                          </span>
                        </>
                      ) : (
                        <>
                          {student.feeSummary.balance > 0 ? (
                            <span className="font-medium text-red-600">
                              {formatCurrency(student.feeSummary.balance)} due
                            </span>
                          ) : (
                            <span className="font-medium text-emerald-600">Cleared</span>
                          )}
                          <span className="block text-[10px] text-slate-400">
                            Paid {formatCurrency(student.feeSummary.paid)} of{' '}
                            {formatCurrency(student.feeSummary.billed)}
                          </span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex flex-col items-start gap-1">
                      {student.recordingAccess?.override === 'block' ? (
                        <Badge status="withdrawn">Restricted</Badge>
                      ) : student.recordingAccess?.allowed ? (
                        <Badge status="active">Allowed</Badge>
                      ) : (
                        <Badge status="pending">Fee lock</Badge>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleRecordingAccess(student)}
                        disabled={accessUpdating === student.id}
                        title={
                          student.recordingAccess?.override === 'block'
                            ? 'Remove the restriction and re-apply the fee policy'
                            : 'Block recorded classes for this student regardless of fees'
                        }
                        className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 disabled:opacity-50"
                      >
                        {accessUpdating === student.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : student.recordingAccess?.override === 'block' ? (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        ) : (
                          <ShieldOff className="h-3.5 w-3.5" />
                        )}
                        {student.recordingAccess?.override === 'block' ? 'Unrestrict' : 'Restrict'}
                      </button>
                    </div>
                  </td>
                  <td className="px-2 py-2 text-slate-600">
                    {isOnline(student) ? (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-emerald-600">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Online now
                      </span>
                    ) : !lastSeen?.available ? (
                      '—'
                    ) : getLastSeenValue(student) ? (
                      <span
                        className="block whitespace-nowrap"
                        title={formatLastSeen(getLastSeenValue(student) as string)}
                      >
                        <span className="block">{formatDate(getLastSeenValue(student) as string)}</span>
                        <span className="block text-[10px] text-slate-400">
                          {formatLastSeenTime(getLastSeenValue(student) as string)}
                        </span>
                      </span>
                    ) : (
                      <span className="font-medium text-amber-600">Never</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-slate-500">
                    {formatDate(student.enrollment_date)}
                  </td>
                  <td className="px-2 py-2 text-right">
                    <div className="flex justify-end gap-0.5">
                      <WhatsAppChatButton
                        phone={student.phone}
                        name={`${student.first_name} ${student.last_name ?? ''}`}
                        variant="icon"
                      />
                      {student.profile_id && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="px-1.5"
                          onClick={() => handleSendWhatsApp(student.id)}
                          disabled={generating}
                          title="Generate and send login details via WhatsApp"
                        >
                          <KeyRound className="h-4 w-4" />
                        </Button>
                      )}
                      <Link href={`/dashboard/students/${student.id}`}>
                        <Button variant="ghost" size="sm" className="px-2">View</Button>
                      </Link>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="px-1.5 text-red-600 hover:bg-red-50 hover:text-red-700"
                        onClick={() => openDeleteModal(student)}
                        title="Delete student permanently"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTable>
        <div className="mt-4 flex flex-col gap-3 text-[13px] text-slate-600 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex items-center gap-2">
            <span>Rows per page</span>
            <select
              value={String(perPage)}
              onChange={(event) => {
                setPerPage(event.target.value === 'all' ? 'all' : Number(event.target.value));
                setPage(1);
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-[13px] text-slate-700 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-100"
              aria-label="Rows per page"
            >
              <option value="10">10</option>
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="all">All</option>
            </select>
          </label>
          <span>
            Showing {sortedStudents.length === 0 ? 0 : startIndex + 1}–{endIndex} of{' '}
            {sortedStudents.length}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage(currentPage - 1)}
              disabled={currentPage === 1}
            >
              Previous
            </Button>
            <span className="px-1">
              Page {currentPage} of {totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage(currentPage + 1)}
              disabled={currentPage === totalPages}
            >
              Next
            </Button>
          </div>
        </div>
        </>
      )}

      {/* WhatsApp Modal */}
      <Modal
        open={whatsappModalOpen}
        onClose={() => setWhatsappModalOpen(false)}
        title="Student Login Details"
        size="lg"
      >
        <div className="space-y-6">
          <div className="flex items-center justify-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Admission Number</p>
              <p className="text-lg font-mono font-bold text-slate-900">{loginDetails?.admissionNumber}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Email</p>
              <p className="text-sm font-medium text-slate-900">{loginDetails?.email}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Temporary Password</p>
              <p className="text-lg font-mono font-bold text-slate-900">{loginDetails?.temporaryPassword}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Student Portal</p>
              <p className="text-sm font-medium text-blue-600">{window.location.origin}/student</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button onClick={copyLoginDetails} variant="secondary" className="flex-1">
              <Copy className="h-4 w-4 mr-2" />
              {copied ? 'Copied!' : 'Copy Details'}
            </Button>
            <Button onClick={sendWhatsApp} variant="secondary" className="flex-1">
              <MessageCircle className="h-4 w-4 mr-2" />
              Send via WhatsApp
            </Button>
            <Button onClick={() => setWhatsappModalOpen(false)} className="flex-1">
              Done
            </Button>
          </div>

          <p className="text-xs text-slate-500 text-center">
            A new temporary password has been generated. The student will be required to change it on next login.
          </p>
        </div>
      </Modal>

      {/* Permanent delete modal */}
      <Modal
        open={!!deleteTarget}
        onClose={closeDeleteModal}
        title="Delete student permanently"
        size="md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div className="text-sm text-red-800">
                <p className="font-semibold">This action cannot be undone.</p>
                <p className="mt-1">
                  Deleting <strong>{deleteTarget.first_name} {deleteTarget.last_name}</strong>{' '}
                  ({deleteReference}) also deletes their portal login, enrollments, attendance,
                  invoices, payment history, discounts, intakes and payment requests.
                </p>
                {deleteTarget.profile_id && (
                  <p className="mt-2">
                    If you only want to stop the student from studying, set their status to{' '}
                    <strong>Withdrawn</strong> instead so their records are kept.
                  </p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="delete-confirmation" className="block text-sm font-medium text-slate-700">
                Type <span className="font-mono font-semibold text-slate-900">{deleteReference}</span>{' '}
                to confirm
              </label>
              <input
                id="delete-confirmation"
                type="text"
                value={deleteConfirm}
                onChange={(event) => setDeleteConfirm(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && deleteConfirmed && !deleting) {
                    void handleDeleteStudent();
                  }
                }}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder={deleteReference}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={closeDeleteModal} disabled={deleting}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={handleDeleteStudent}
                disabled={!deleteConfirmed || deleting}
              >
                {deleting ? 'Deleting...' : 'Delete permanently'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
      {/* Bulk delete modal */}
      <Modal
        open={bulkDeleteOpen}
        onClose={closeBulkDeleteModal}
        title="Delete selected students permanently"
        size="md"
      >
        <div className="space-y-4">
          <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="text-sm text-red-800">
              <p className="font-semibold">This action cannot be undone.</p>
              <p className="mt-1">
                You are about to permanently delete{' '}
                <strong>
                  {selectedIds.size} student{selectedIds.size === 1 ? '' : 's'}
                </strong>
                . Their portal logins, enrollments, attendance, invoices, payment history,
                discounts, intakes and payment requests will also be deleted.
              </p>
              <p className="mt-2">
                If you only want to stop students from studying, set their status to{' '}
                <strong>Withdrawn</strong> instead so their records are kept.
              </p>
            </div>
          </div>

          <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
            <ul className="space-y-1">
              {students
                .filter((student) => selectedIds.has(student.id))
                .map((student) => (
                  <li key={student.id} className="flex justify-between gap-3">
                    <span>
                      {student.first_name} {student.last_name}
                    </span>
                    <span className="font-mono text-xs text-slate-500">
                      {getAdmissionNumber(student)}
                    </span>
                  </li>
                ))}
            </ul>
          </div>

          <div>
            <label htmlFor="bulk-delete-confirmation" className="block text-sm font-medium text-slate-700">
              Type <span className="font-mono font-semibold text-slate-900">DELETE</span> to confirm
            </label>
            <input
              id="bulk-delete-confirmation"
              type="text"
              value={bulkConfirm}
              onChange={(event) => setBulkConfirm(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && bulkConfirmed && !bulkDeleting) {
                  void handleBulkDelete();
                }
              }}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="DELETE"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeBulkDeleteModal} disabled={bulkDeleting}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleBulkDelete}
              disabled={!bulkConfirmed || bulkDeleting}
            >
              {bulkDeleting
                ? 'Deleting...'
                : `Delete ${selectedIds.size} student${selectedIds.size === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
