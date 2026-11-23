-- Make the admission-number year follow the student's intake.
--
-- Until now the year in {YY}/{YYYY} (and the per-prefix sequence counter) was
-- always the calendar year of the moment a student was registered. A January
-- 2027 intake registered in November 2026 therefore received "/26".
--
-- The generator and the preview now take the year from the intake's start
-- date, so the Jan–April 2027 intake produces "/27" from day one while 2026
-- intakes keep "/26". Settings → Admission Number Format stores
-- `admission_year` as a fallback for registrations that have no intake
-- (and for students created without one). If neither is available the
-- current calendar year is used.

CREATE OR REPLACE FUNCTION public.admission_year()
RETURNS INTEGER
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT CASE
               WHEN btrim(value) ~ '^[0-9]{4}$'
                AND btrim(value)::INTEGER BETWEEN 2000 AND 2100
               THEN btrim(value)::INTEGER
             END
      FROM public.system_settings
      WHERE key = 'admission_year'
    ),
    EXTRACT(YEAR FROM NOW())::INTEGER
  );
$$;

COMMENT ON FUNCTION public.admission_year() IS
  'Fallback admission year used by {YY}/{YYYY} and the sequence counters when a student has no intake. Reads system_settings.admission_year, falling back to the current calendar year.';

-- ---------------------------------------------------------------------------
-- Generator
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.generate_unique_admission_number(
  p_program_id UUID,
  p_intake_id UUID DEFAULT NULL,
  p_study_mode TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_program public.programs%ROWTYPE;
  v_intake public.intakes%ROWTYPE;
  v_format TEXT;
  v_code TEXT;
  v_academic_year TEXT;
  v_intake_name TEXT;
  v_campus TEXT;
  v_year INTEGER;
  v_start INTEGER;
  v_sequence INTEGER;
  v_candidate TEXT;
  v_attempt INTEGER := 0;
BEGIN
  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'A programme is required to generate an admission number.';
  END IF;

  SELECT * INTO v_program FROM public.programs WHERE id = p_program_id;
  IF v_program.id IS NULL THEN
    RAISE EXCEPTION 'The selected programme does not exist.';
  END IF;
  IF v_program.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'Programme "%" is inactive; an admission number cannot be generated.', v_program.name;
  END IF;

  IF p_intake_id IS NOT NULL THEN
    SELECT * INTO v_intake FROM public.intakes WHERE id = p_intake_id;
    IF v_intake.id IS NULL THEN
      RAISE EXCEPTION 'The selected intake does not exist.';
    END IF;
  END IF;

  -- The number is stamped with the intake's start year (Jan–April 2027 → 27)
  -- so a 2027 registration made in 2026 still belongs to the 2027 cohort.
  v_year := COALESCE(
    EXTRACT(YEAR FROM v_intake.start_date)::INTEGER,
    public.admission_year()
  );
  v_format := public.resolve_admission_number_format(p_program_id);
  v_code := COALESCE(
    NULLIF(upper(btrim(v_program.admission_prefix)), ''),
    NULLIF(upper(btrim(v_program.code)), '')
  );
  v_academic_year := COALESCE(
    NULLIF(btrim(v_intake.academic_year), ''),
    v_year::TEXT || '/' || (v_year + 1)::TEXT
  );
  v_intake_name := NULLIF(btrim(v_intake.name), '');
  v_campus := NULLIF(btrim(COALESCE(v_program.campus, '')), '');
  v_start := GREATEST(COALESCE(v_program.admission_sequence_start, 1), 1);

  LOOP
    v_attempt := v_attempt + 1;
    v_sequence := public.next_admission_seq(COALESCE(v_code, 'GEN'), v_year, v_start);
    v_candidate := public.build_admission_number(
      v_format, v_code, v_year, v_academic_year,
      v_intake_name, p_study_mode, v_campus, v_sequence
    );

    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.students WHERE admission_number = v_candidate
    );

    IF v_attempt >= 500 THEN
      RAISE EXCEPTION
        'Unable to generate a unique admission number for programme "%" after % attempts. Check the programme admission format and sequence.',
        v_program.name, v_attempt;
    END IF;
  END LOOP;

  RETURN v_candidate;
END;
$$;

-- ---------------------------------------------------------------------------
-- Preview (does not consume a sequence value)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.preview_unique_admission_number(
  p_program_id UUID,
  p_intake_id UUID DEFAULT NULL,
  p_study_mode TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_program public.programs%ROWTYPE;
  v_intake public.intakes%ROWTYPE;
  v_format TEXT;
  v_code TEXT;
  v_academic_year TEXT;
  v_intake_name TEXT;
  v_campus TEXT;
  v_year INTEGER;
  v_start INTEGER;
  v_last INTEGER;
  v_sequence INTEGER;
  v_candidate TEXT;
  v_attempt INTEGER := 0;
BEGIN
  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'A programme is required to preview an admission number.';
  END IF;

  SELECT * INTO v_program FROM public.programs WHERE id = p_program_id;
  IF v_program.id IS NULL THEN
    RAISE EXCEPTION 'The selected programme does not exist.';
  END IF;
  IF v_program.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'Programme "%" is inactive; an admission number cannot be generated.', v_program.name;
  END IF;

  IF p_intake_id IS NOT NULL THEN
    SELECT * INTO v_intake FROM public.intakes WHERE id = p_intake_id;
    IF v_intake.id IS NULL THEN
      RAISE EXCEPTION 'The selected intake does not exist.';
    END IF;
  END IF;

  -- Mirror the generator: the intake's start year wins, the Settings value is
  -- only a fallback for students without an intake.
  v_year := COALESCE(
    EXTRACT(YEAR FROM v_intake.start_date)::INTEGER,
    public.admission_year()
  );
  v_format := public.resolve_admission_number_format(p_program_id);
  v_code := COALESCE(
    NULLIF(upper(btrim(v_program.admission_prefix)), ''),
    NULLIF(upper(btrim(v_program.code)), '')
  );
  v_academic_year := COALESCE(
    NULLIF(btrim(v_intake.academic_year), ''),
    v_year::TEXT || '/' || (v_year + 1)::TEXT
  );
  v_intake_name := NULLIF(btrim(v_intake.name), '');
  v_campus := NULLIF(btrim(COALESCE(v_program.campus, '')), '');
  v_start := GREATEST(COALESCE(v_program.admission_sequence_start, 1), 1);

  SELECT last_value INTO v_last
  FROM public.admission_counters
  WHERE prefix = COALESCE(v_code, 'GEN')
    AND year = v_year;

  IF v_last IS NULL THEN
    v_sequence := v_start;
  ELSE
    v_sequence := v_last + 1;
  END IF;

  LOOP
    v_attempt := v_attempt + 1;
    v_candidate := public.build_admission_number(
      v_format, v_code, v_year, v_academic_year,
      v_intake_name, p_study_mode, v_campus, v_sequence
    );

    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.students WHERE admission_number = v_candidate
    );

    v_sequence := v_sequence + 1;

    IF v_attempt >= 500 THEN
      RAISE EXCEPTION
        'Unable to preview a unique admission number for programme "%".',
        v_program.name;
    END IF;
  END LOOP;

  RETURN v_candidate;
END;
$$;
