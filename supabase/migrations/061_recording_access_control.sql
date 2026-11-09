-- Recording access control
--
-- Recorded classes are fee-gated. The default policy blocks students who still
-- have an outstanding fee balance. Administrators can lower the bar globally by
-- setting a minimum confirmed-payment amount, and can override access for an
-- individual student (allow, block or a custom amount).
--
-- Two pieces of configuration:
--   1. system_settings.recording_access_enabled / recording_access_min_amount
--      (global policy)
--   2. student_recording_access (per-student override)
--
-- Recording URLs are withheld by the application when access is denied; the
-- override table is admin-write-only so a student cannot grant themselves
-- access through their own student-record update policy.

-- ---------------------------------------------------------------------------
-- Global policy
-- ---------------------------------------------------------------------------

INSERT INTO public.system_settings (key, value)
VALUES
  ('recording_access_enabled', 'true'),
  ('recording_access_min_amount', '0')
ON CONFLICT (key) DO NOTHING;

-- Students and staff need to read these two keys to evaluate the gate. All
-- other system settings remain admin-only (see migration 005).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'system_settings'
      AND policyname = 'Authenticated can read recording access settings'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY "Authenticated can read recording access settings"
        ON public.system_settings FOR SELECT
        TO authenticated
        USING (key IN ('recording_access_enabled', 'recording_access_min_amount'))
    $policy$;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Per-student override
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.student_recording_access (
  student_id UUID PRIMARY KEY REFERENCES public.students(id) ON DELETE CASCADE,
  override TEXT NOT NULL DEFAULT 'inherit'
    CHECK (override IN ('inherit', 'allow', 'block')),
  min_amount NUMERIC(12, 2)
    CHECK (min_amount IS NULL OR min_amount >= 0),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.student_recording_access IS
  'Per-student overrides for recorded-class access. Missing rows inherit the global policy.';
COMMENT ON COLUMN public.student_recording_access.override IS
  'inherit = use global policy, allow = always allow, block = always block.';
COMMENT ON COLUMN public.student_recording_access.min_amount IS
  'Optional custom minimum confirmed payments for this student. NULL inherits the global amount.';

DROP TRIGGER IF EXISTS student_recording_access_updated_at ON public.student_recording_access;
CREATE TRIGGER student_recording_access_updated_at
  BEFORE UPDATE ON public.student_recording_access
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.student_recording_access ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'student_recording_access'
      AND policyname = 'Students can view own recording access'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY "Students can view own recording access"
        ON public.student_recording_access FOR SELECT
        TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = student_recording_access.student_id
              AND s.profile_id = auth.uid()
          )
        )
    $policy$;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'student_recording_access'
      AND policyname = 'Staff can manage recording access'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY "Staff can manage recording access"
        ON public.student_recording_access FOR ALL
        TO authenticated
        USING (
          EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role IN ('superadmin', 'admin', 'staff', 'teacher')
          )
        )
        WITH CHECK (
          EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role IN ('superadmin', 'admin', 'staff', 'teacher')
          )
        )
    $policy$;
  END IF;
END $$;

-- There is deliberately no INSERT/UPDATE/DELETE policy for students: overrides
-- can only be written by staff.
