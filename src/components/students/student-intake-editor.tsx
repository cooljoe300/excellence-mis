'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Select from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { updateStudentIntake } from '@/app/actions/students';
import type { Intake } from '@/lib/types';

interface StudentIntakeEditorProps {
  studentId: string;
  intakeId: string | null;
  intakes: Pick<Intake, 'id' | 'code' | 'name'>[];
}

/** Inline intake change on the student profile, so staff do not have to open
 *  the full edit form just to move a student to another intake. */
export function StudentIntakeEditor({ studentId, intakeId, intakes }: StudentIntakeEditorProps) {
  const router = useRouter();
  const [value, setValue] = useState(intakeId ?? '');
  const [savedValue, setSavedValue] = useState(intakeId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const options = [
    { value: '', label: 'No intake' },
    ...intakes.map((intake) => ({
      value: intake.id,
      label: `${intake.code} — ${intake.name}`,
    })),
  ];

  const dirty = value !== savedValue;

  const handleSave = () => {
    setError(null);
    startTransition(async () => {
      const result = await updateStudentIntake(studentId, value || null);
      if ('error' in result && result.error) {
        setError(result.error);
        return;
      }
      setSavedValue(value);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <Select
          id="student-intake"
          value={value}
          onChange={setValue}
          options={options}
          disabled={pending}
          className="h-8 w-44 text-xs"
        />
        <Button
          type="button"
          size="sm"
          variant={dirty ? 'primary' : 'secondary'}
          onClick={handleSave}
          disabled={!dirty || pending}
        >
          {pending ? 'Saving…' : 'Update'}
        </Button>
      </div>
      {error && <p className="max-w-[16rem] text-right text-xs text-red-600">{error}</p>}
    </div>
  );
}
