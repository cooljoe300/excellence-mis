import Link from 'next/link';
import { ArrowRight, Clock3, ExternalLink, Wallet } from 'lucide-react';
import type { WaitingAdmissionStudent } from '@/lib/admissions-constants';
import { formatCurrency, formatDate } from '@/lib/utils';
import { DeleteWaitingStudentButton } from '@/components/admissions/delete-waiting-student-button';
import { WhatsAppChatButton } from '@/components/ui/whatsapp-chat-button';
import { Badge } from '@/components/ui/badge';

function applicantName(student: WaitingAdmissionStudent) {
  return [student.firstName, student.lastName].filter(Boolean).join(' ');
}

function statusText(student: WaitingAdmissionStudent) {
  if (student.billed <= 0) return 'Invoice not raised';
  if (student.paid > 0.01) return 'Payment recorded — moving to Student List';
  return 'No payment recorded yet';
}

export function WaitingStudents({ students }: { students: WaitingAdmissionStudent[] }) {
  return (
    <section className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Clock3 className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Admitted — waiting for fees
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Not in the Student List yet. Offer letters are issued and they move into the
              Student List automatically as soon as any payment is recorded toward the invoice
              below; the remaining balance stays on the invoice.
            </p>
          </div>
        </div>
        <span className="inline-flex w-fit items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
          {students.length} waiting
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1120px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-white text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Admitted</th>
              <th className="px-4 py-3 font-semibold">Applicant</th>
              <th className="px-4 py-3 font-semibold">Offer</th>
              <th className="px-4 py-3 font-semibold">Programme</th>
              <th className="px-4 py-3 font-semibold">Admission fees</th>
              <th className="px-4 py-3 font-semibold">Invoice</th>
              <th className="px-4 py-3 font-semibold">Balance</th>
              <th className="px-4 py-3 text-right font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {students.map((student) => (
              <tr key={student.studentId} className="hover:bg-slate-50/60">
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                  {formatDate(student.admittedAt)}
                </td>
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900">{applicantName(student)}</p>
                  <p className="text-xs text-slate-500">{student.email}</p>
                  <p className="text-xs text-slate-500">{student.phone ?? '—'}</p>
                </td>
                <td className="px-4 py-3">
                  {student.applicationId && student.applicationNumber ? (
                    <Link
                      href={`/dashboard/admissions/${student.applicationId}`}
                      className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-primary hover:underline"
                    >
                      {student.applicationNumber}
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    {student.admissionNumber ?? 'Admission # pending'}
                  </p>
                  <p
                    className={`mt-1 text-xs ${
                      student.hasAccount ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  >
                    {student.hasAccount ? 'Portal account ready' : 'No portal account yet'}
                  </p>
                </td>
                <td className="px-4 py-3 text-slate-600">
                  <p>{student.programName ?? '—'}</p>
                  <p className="text-xs text-slate-500">{student.intakeName ?? 'No intake'}</p>
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {student.admissionFeeStatus ? (
                    <>
                      <p className="font-medium text-slate-900">
                        {formatCurrency(student.admissionFeePaid)}
                        {student.admissionFeeStatus === 'partial' &&
                          student.admissionFeeBilled > 0 && (
                            <span className="font-normal text-slate-500">
                              {' '}
                              / {formatCurrency(student.admissionFeeBilled)}
                            </span>
                          )}
                      </p>
                      <Badge status={student.admissionFeeStatus} className="mt-1">
                        {student.admissionFeeStatus}
                      </Badge>
                      {student.admissionFeeReceiptId && (
                        <Link
                          href={`/dashboard/fees/fee-receipt/${student.admissionFeeReceiptId}`}
                          target="_blank"
                          className="mt-1 block text-xs font-medium text-blue-700 hover:underline"
                        >
                          Receipt
                        </Link>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {student.billed > 0 ? (
                    <>
                      <p className="font-medium text-slate-900">{formatCurrency(student.billed)}</p>
                      <p className="text-xs text-slate-500">
                        {student.unitCount} unit{student.unitCount === 1 ? '' : 's'}
                        {student.termName ? ` · ${student.termName}` : ''}
                      </p>
                      {student.paid > 0 && (
                        <p className="text-xs text-emerald-700">
                          Paid {formatCurrency(student.paid)}
                        </p>
                      )}
                    </>
                  ) : (
                    <span className="text-xs font-medium text-amber-700">
                      No invoice — raise one in Fees
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {student.billed <= 0 ? (
                    <span className="text-xs text-slate-400">—</span>
                  ) : student.balance > 0.01 ? (
                    <span className="font-semibold text-red-600">
                      {formatCurrency(student.balance)}
                    </span>
                  ) : (
                    <span className="font-medium text-emerald-600">Cleared</span>
                  )}
                  <p className="mt-1 text-xs text-slate-400">{statusText(student)}</p>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <WhatsAppChatButton phone={student.phone} name={applicantName(student)} />
                    <Link
                      href={`/dashboard/fees?student=${student.studentId}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-primary hover:text-primary"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      Record payment
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <DeleteWaitingStudentButton
                      studentId={student.studentId}
                      name={applicantName(student)}
                      reference={student.admissionNumber ?? 'Admission # pending'}
                      applicationNumber={student.applicationNumber}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
