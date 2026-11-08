-- Add manual display ordering for recorded classes so admins can move a
-- recording to the top of its unit or one position up/down.
-- Order is scoped per unit (course_id), matching how recorded classes are grouped
-- in the admin hierarchy.

ALTER TABLE online_lessons ADD COLUMN IF NOT EXISTS display_order INTEGER;

-- Backfill existing recorded classes: oldest first within each unit, so the
-- current creation order is preserved as the initial manual order.
WITH ordered AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY course_id
      ORDER BY created_at ASC, id ASC
    ) AS position
  FROM online_lessons
  WHERE class_type = 'recorded'
)
UPDATE online_lessons AS lesson
SET display_order = ordered.position
FROM ordered
WHERE lesson.id = ordered.id
  AND lesson.display_order IS NULL;

-- Lessons created before this migration in other class types do not need
-- ordering, but the column must stay non-null for consistent sorting.
UPDATE online_lessons SET display_order = 1 WHERE display_order IS NULL;

ALTER TABLE online_lessons ALTER COLUMN display_order SET DEFAULT 1;
ALTER TABLE online_lessons ALTER COLUMN display_order SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_online_lessons_recorded_display_order
  ON online_lessons (course_id, display_order)
  WHERE class_type = 'recorded';

COMMENT ON COLUMN online_lessons.display_order IS
  'Manual display position of a recorded class within its unit (1-based)';
