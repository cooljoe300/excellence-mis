-- Migration 077 assigned pre-existing recorded classes to the current intake
-- (Jan-April 2027). Those recordings were made for the September 2026 intake.
UPDATE public.online_lessons AS lesson
SET intake_id = intake.id
FROM public.intakes AS intake
WHERE intake.code = 'sep-2026'
  AND lesson.class_type = 'recorded'
  AND lesson.created_at < '2026-12-22'
  AND lesson.intake_id IS DISTINCT FROM intake.id;
