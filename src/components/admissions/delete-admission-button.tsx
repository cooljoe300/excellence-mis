'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Trash2 } from 'lucide-react';
import { deleteAdmissionApplication } from '@/app/actions/admissions';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

export function DeleteAdmissionButton({
  applicationId,
  applicationNumber,
  applicantName,
}: {
  applicationId: string;
  applicationNumber: string;
  applicantName: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleting(true);
    setError(null);

    try {
      const result = await deleteAdmissionApplication(applicationId);
      if ('error' in result && result.error) {
        setError(result.error);
        setDeleting(false);
        return;
      }

      setOpen(false);
      setDeleting(false);
      router.push('/dashboard/admissions');
      router.refresh();
    } catch {
      setError('The application could not be deleted. Please try again.');
      setDeleting(false);
    }
  }

  return (
    <>
      {error && (
        <p className="w-full rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        className="inline-flex items-center gap-2 rounded-lg border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50"
      >
        <Trash2 className="h-4 w-4" />
        Delete application
      </button>

      <ConfirmDialog
        open={open}
        onClose={() => {
          if (!deleting) setOpen(false);
        }}
        onConfirm={handleDelete}
        title="Delete application?"
        description={`Application ${applicationNumber} for ${applicantName} will be permanently deleted. Payment attempts recorded against it are also removed. Any student record already created from this application is kept in the Student Register.`}
        confirmLabel="Delete application"
        loading={deleting}
      />
    </>
  );
}
