-- Security and integrity hardening identified during a deep code audit.
-- Safe to run on existing data; no destructive statements.

-- 1. Staff helper should not include teachers. Teachers get explicit, scoped
--    policies below (LMS, lessons and timetable already have their own).
CREATE OR REPLACE FUNCTION public.is_staff_or_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND role IN ('superadmin', 'admin', 'staff')
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public;

-- Teachers may manage LMS learning activities (used by the teacher LMS pages),
-- but must not inherit broad staff management over students, fees or enrolment.
DROP POLICY IF EXISTS "Teachers can manage learning activities" ON public.lms_learning_activities;
CREATE POLICY "Teachers can manage learning activities"
  ON public.lms_learning_activities
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'teacher'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'teacher'
    )
  );

-- 2. Self-signup must never choose its own role. Always create a student
--    profile; privileged roles are assigned afterwards by an admin server
--    action using the service role (createUser / createStudent / admissions).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  safe_full_name TEXT;
BEGIN
  safe_full_name :=
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name', ''), split_part(COALESCE(NEW.email, ''), '@', 1), 'User');

  BEGIN
    INSERT INTO public.profiles (id, email, full_name, role)
    VALUES (
      NEW.id,
      COALESCE(NEW.email, ''),
      safe_full_name,
      'student'::public.user_role
    )
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    -- Never block auth user creation if profile creation fails.
    RETURN NEW;
  END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 3. Profiles: signed-in users may edit their own contact details, but not
--    privilege-bearing or administrative fields. Admin actions use the
--    service-role client, which bypasses this guard via current_user.
CREATE OR REPLACE FUNCTION public.guard_profile_protected_fields()
RETURNS TRIGGER AS $$
BEGIN
  IF current_user IN ('service_role', 'postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.can_teach IS DISTINCT FROM OLD.can_teach
     OR NEW.staff_number IS DISTINCT FROM OLD.staff_number
     OR NEW.department IS DISTINCT FROM OLD.department
     OR NEW.specialization IS DISTINCT FROM OLD.specialization
     OR NEW.employment_status IS DISTINCT FROM OLD.employment_status
     OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'This profile field cannot be changed from a user session.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS guard_profile_protected_fields ON public.profiles;
CREATE TRIGGER guard_profile_protected_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_protected_fields();

-- 4. online_lessons contains recording_url and passcode. The app now fetches
--    student lessons via the server after validating enrolment/term/intake,
--    so remove direct student table reads that exposed every column.
DROP POLICY IF EXISTS "Students can view published lessons for enrolled courses" ON public.online_lessons;

-- 5. Students must not create fee invoices or invoice items directly; all
--    student enrolment/registration writes now go through validated server
--    actions using the service-role client.
DROP POLICY IF EXISTS "Students can create own fees" ON public.fee_payments;
DROP POLICY IF EXISTS "Students can create own fee items" ON public.fee_payment_items;

-- 6. Audit logs: only administrators can read them through RLS, entries are
--    written by the server-side logger, and SECURITY DEFINER RPCs must not be
--    callable by ordinary sessions (they could forge or read audit data).
DROP POLICY IF EXISTS "Superadmins and admins can insert audit logs" ON public.audit_logs;
CREATE POLICY "Superadmins and admins can insert audit logs"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role IN ('superadmin', 'admin')
    )
  );

-- Revoke execute on every overload of the audit RPCs regardless of which
-- migrations are present, then grant only to the service role.
DO $$
DECLARE
  fn RECORD;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('log_audit', 'get_audit_logs', 'count_audit_logs')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.signature);
  END LOOP;
END $$;

-- 7. One admission payment reference can only be claimed once.
--    Pre-checked on production: 10 rows, 10 distinct non-null references.
CREATE UNIQUE INDEX IF NOT EXISTS admission_application_payments_claimed_reference_key
  ON public.admission_application_payments (claimed_reference)
  WHERE claimed_reference IS NOT NULL;

NOTIFY pgrst, 'reload schema';
