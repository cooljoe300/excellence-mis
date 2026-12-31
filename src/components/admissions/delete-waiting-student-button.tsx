'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { deleteWaitingAdmissionStudent } from '@/app/actions/admissions';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useToast } from '@/components/ui/toast';

export function DeleteWaitingStudentButton({
  studentId,
  name,
  reference,
  applicationNumber,
}: {
  studentId: string;
  name: string;
  reference: string;
  applicationNumber?: string | null;
}) {
  const router = useRouter();
  const { success, error: toastError } = useToast();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    setDeleting(true);
    try {
      const result = await deleteWaitingAdmissionStudent(studentId);
      if ('error' in result && result.error) {
        toastError(result.error);
        setDeleting(false);
        return;
      }

      setOpen(false);
      setDeleting(false);
      if (result.warning) {
        toastError(result.warning);
      } else {
        success(`Deleted waiting applicant "${name}"`);
      }
      router.refresh();
    } catch {
      toastError('The waiting applicant could not be deleted. Please try again.');
      setDeleting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
      >
        <Trash2 className="h-3.5 w-3.5" />
        Delete
      </button>
      <ConfirmDialog
        open={open}
        onClose={() => {
          if (!deleting) setOpen(false);
        }}
        onConfirm={handleDelete}
        title="Delete waiting applicant?"
        description={`${name}${
          applicationNumber ? ` (${applicationNumber})` : ''
        } and admission record ${reference} will be permanently deleted. Their invoice, recorded payments, portal login and linked admission application will also be removed. This cannot be undone.`}
        confirmLabel="Delete waiting applicant"
        loading={deleting}
      />
    </>
  );
}
