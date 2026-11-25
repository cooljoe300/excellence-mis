-- Announcements (news) broadcast to selected roles.
-- Students see unread announcements in a pop-up when they open the portal.

CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info' CHECK (type IN ('info', 'success', 'warning', 'error', 'system')),
  target_roles TEXT[] NOT NULL DEFAULT ARRAY['student']::TEXT[]
    CHECK (target_roles <@ ARRAY['student', 'teacher', 'staff', 'admin', 'superadmin']::TEXT[]),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  publish_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS announcements_active_publish_idx
  ON public.announcements(active, publish_at DESC);

-- One row per (announcement, user) once the user dismisses the pop-up.
CREATE TABLE IF NOT EXISTS public.announcement_reads (
  announcement_id UUID NOT NULL REFERENCES public.announcements(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (announcement_id, user_id)
);

CREATE INDEX IF NOT EXISTS announcement_reads_user_idx
  ON public.announcement_reads(user_id);

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;

-- Publishing is limited to admins and staff (teachers may only read).
CREATE OR REPLACE FUNCTION public.can_manage_announcements()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('superadmin', 'admin', 'staff')
  );
$$;

-- Everyone signed in can read currently published announcements.
CREATE POLICY "Authenticated can view published announcements" ON public.announcements
  FOR SELECT TO authenticated
  USING (active AND publish_at <= NOW() AND (expires_at IS NULL OR expires_at > NOW()));

-- Staff and admins can also see drafts/inactive announcements in the manager.
CREATE POLICY "Staff can view all announcements" ON public.announcements
  FOR SELECT TO authenticated
  USING (is_staff_or_admin());

CREATE POLICY "Staff can create announcements" ON public.announcements
  FOR INSERT TO authenticated
  WITH CHECK (can_manage_announcements());

CREATE POLICY "Staff can update announcements" ON public.announcements
  FOR UPDATE TO authenticated
  USING (can_manage_announcements())
  WITH CHECK (can_manage_announcements());

CREATE POLICY "Staff can delete announcements" ON public.announcements
  FOR DELETE TO authenticated
  USING (can_manage_announcements());

-- Read receipts are per-user.
CREATE POLICY "Users can view own announcement reads" ON public.announcement_reads
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can record own announcement reads" ON public.announcement_reads
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Staff can view all announcement reads" ON public.announcement_reads
  FOR SELECT TO authenticated
  USING (is_staff_or_admin());

-- Seed: message of encouragement for students sitting exams.
INSERT INTO public.announcements (title, message, type, target_roles)
SELECT
  'Wishing You Success in Your Exams',
  'Dear student, as you begin your examinations, we wish you calm, focus, and success. Believe in yourself — you have prepared for this moment. Read every question carefully, manage your time well, and give it your best. You have got this! All the best from Virtual & Leadership Excellence Professionals Limited.',
  'success',
  ARRAY['student']::TEXT[]
WHERE NOT EXISTS (
  SELECT 1 FROM public.announcements WHERE title = 'Wishing You Success in Your Exams'
);
