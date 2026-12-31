-- Enforce one email address per student login account at the database level.
-- Existing rows are normalised first, then unique indexes prevent duplicates
-- that differ only by letter case or surrounding whitespace.

UPDATE public.students
SET email = lower(btrim(email))
WHERE email IS NOT NULL
  AND email <> lower(btrim(email));

UPDATE public.profiles
SET email = lower(btrim(email))
WHERE email IS NOT NULL
  AND email <> lower(btrim(email));

CREATE UNIQUE INDEX IF NOT EXISTS students_email_normalized_unique
  ON public.students (lower(btrim(email)))
  WHERE email IS NOT NULL AND btrim(email) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_normalized_unique
  ON public.profiles (lower(btrim(email)))
  WHERE email IS NOT NULL AND btrim(email) <> '';

-- One auth account/profile can own at most one student record.
CREATE UNIQUE INDEX IF NOT EXISTS students_profile_id_unique
  ON public.students (profile_id)
  WHERE profile_id IS NOT NULL;
