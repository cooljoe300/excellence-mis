-- Classify online/recorded lessons by semester so students only see content
-- for the semester they are currently registered in.

ALTER TABLE online_lessons ADD COLUMN IF NOT EXISTS semester INTEGER;

-- Backfill existing lessons from the curriculum unit semester where possible.
UPDATE online_lessons AS lesson
SET semester = COALESCE(
  (
    SELECT MIN(cu.semester)
    FROM curriculum_units AS cu
    WHERE cu.course_id = lesson.course_id
  ),
  1
)
WHERE lesson.semester IS NULL;

ALTER TABLE online_lessons ALTER COLUMN semester SET DEFAULT 1;
ALTER TABLE online_lessons ALTER COLUMN semester SET NOT NULL;

DO $$
BEGIN
  ALTER TABLE online_lessons
    ADD CONSTRAINT online_lessons_semester_check CHECK (semester >= 1);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_online_lessons_course_semester
  ON online_lessons (course_id, semester);

COMMENT ON COLUMN online_lessons.semester IS
  'Semester this class belongs to; students only see lessons for their current semester.';
