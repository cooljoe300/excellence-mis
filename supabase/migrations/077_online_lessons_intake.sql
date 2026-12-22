-- Replace per-semester lesson classification with per-intake classification.

ALTER TABLE public.online_lessons
  ADD COLUMN IF NOT EXISTS intake_id UUID;

DO $$
BEGIN
  ALTER TABLE public.online_lessons
    ADD CONSTRAINT online_lessons_intake_id_fkey
    FOREIGN KEY (intake_id) REFERENCES public.intakes(id) ON DELETE SET NULL;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Existing lessons belong to the current intake; admins can reassign them later.
UPDATE public.online_lessons AS lesson
SET intake_id = (
  SELECT intake.id
  FROM public.intakes AS intake
  WHERE intake.is_current = TRUE
  ORDER BY intake.start_date DESC
  LIMIT 1
)
WHERE lesson.intake_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_online_lessons_course_intake
  ON public.online_lessons (course_id, intake_id);

COMMENT ON COLUMN public.online_lessons.intake_id IS
  'Intake this class belongs to; students only see lessons for their intake.';

ALTER TABLE public.online_lessons DROP COLUMN IF EXISTS semester;
