-- 0052_normalize_roster_names_and_cedulas.sql
-- Estandariza los nombres (Title Case conservando tildes) y cédulas (formato punteado 33.440.206)
-- de todos los atletas ya inscritos en el roster según el formato HY-TEK Team Manager 8.0.

CREATE OR REPLACE FUNCTION public.format_roster_title_case(raw_text TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  cleaned TEXT;
  words TEXT[];
  w TEXT;
  low TEXT;
  i INT;
  out_words TEXT[] := ARRAY[]::TEXT[];
  lower_particles TEXT[] := ARRAY['de','del','la','las','los','y','da','do','dos','das','van','von'];
BEGIN
  IF raw_text IS NULL THEN
    RETURN NULL;
  END IF;

  cleaned := btrim(regexp_replace(replace(raw_text, ',', ' '), '\s+', ' ', 'g'));
  IF cleaned = '' THEN
    RETURN '';
  END IF;

  words := regexp_split_to_array(cleaned, '\s+');
  FOR i IN 1 .. coalesce(array_length(words, 1), 0) LOOP
    w := words[i];
    low := lower(w);
    IF i > 1 AND low = ANY(lower_particles) THEN
      out_words := array_append(out_words, low);
    ELSE
      out_words := array_append(
        out_words,
        upper(substr(low, 1, 1)) || substr(low, 2)
      );
    END IF;
  END LOOP;

  RETURN array_to_string(out_words, ' ');
END;
$$;

CREATE OR REPLACE FUNCTION public.format_roster_cedula(raw_id TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  compact TEXT;
  stripped TEXT;
  digits TEXT;
BEGIN
  IF raw_id IS NULL THEN
    RETURN NULL;
  END IF;

  compact := upper(regexp_replace(btrim(raw_id), '\s+', '', 'g'));
  IF compact = '' OR compact IN ('—', '-') THEN
    RETURN NULL;
  END IF;

  -- Quitar puntos/guiones/dos puntos de agrupación y extraer dígitos si es cédula de 6 a 9 dígitos
  stripped := regexp_replace(compact, '[.\-:]', '', 'g');

  IF stripped ~ '^[VE]?\d{6,9}$' THEN
    digits := regexp_replace(stripped, '^[VE]', '');
    digits := regexp_replace(digits, '^0+(?=\d{6,})', '');
    -- Formatear con separadores de miles por puntos: 33440206 -> 33.440.206
    IF length(digits) > 6 THEN
      RETURN substr(digits, 1, length(digits) - 6)
        || '.' || substr(digits, length(digits) - 5, 3)
        || '.' || substr(digits, length(digits) - 2, 3);
    ELSIF length(digits) > 3 THEN
      RETURN substr(digits, 1, length(digits) - 3)
        || '.' || substr(digits, length(digits) - 2, 3);
    END IF;
    RETURN digits;
  END IF;

  RETURN substr(regexp_replace(compact, '[^A-Z0-9.]', '', 'g'), 1, 14);
END;
$$;

-- 1) Estandarizar nombres, apellidos e inicial del segundo nombre sin violar límites Hy-Tek (20 chars)
UPDATE public.athletes AS a
SET
  last_name = left(
    public.format_roster_title_case(
      CASE
        WHEN position(',' IN coalesce(a.last_name, '')) > 0
          THEN split_part(a.last_name, ',', 1)
        ELSE a.last_name
      END
    ),
    20
  ),
  first_name = left(
    public.format_roster_title_case(
      regexp_replace(
        CASE
          WHEN coalesce(btrim(a.first_name), '') = '' AND position(',' IN coalesce(a.last_name, '')) > 0
            THEN btrim(split_part(a.last_name, ',', 2))
          ELSE a.first_name
        END,
        '\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]\.?$',
        ''
      )
    ),
    20
  ),
  middle_initial = COALESCE(
    NULLIF(upper(left(btrim(a.middle_initial), 1)), ''),
    NULLIF(
      upper(
        left(
          substring(btrim(coalesce(a.first_name, '')) FROM '\s+([A-Za-z])\.?$'),
          1
        )
      ),
      ''
    )
  )
WHERE
  a.first_name IS DISTINCT FROM left(
    public.format_roster_title_case(
      regexp_replace(
        CASE
          WHEN coalesce(btrim(a.first_name), '') = '' AND position(',' IN coalesce(a.last_name, '')) > 0
            THEN btrim(split_part(a.last_name, ',', 2))
          ELSE a.first_name
        END,
        '\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]\.?$',
        ''
      )
    ),
    20
  )
  OR a.last_name IS DISTINCT FROM left(
    public.format_roster_title_case(
      CASE
        WHEN position(',' IN coalesce(a.last_name, '')) > 0
          THEN split_part(a.last_name, ',', 1)
        ELSE a.last_name
      END
    ),
    20
  );

-- 2) Estandarizar cédulas / federation_id a formato punteado (33.440.206) omitiendo colisiones por owner_id
UPDATE public.athletes AS a
SET federation_id = public.format_roster_cedula(a.federation_id)
WHERE a.federation_id IS NOT NULL
  AND btrim(a.federation_id) <> ''
  AND public.format_roster_cedula(a.federation_id) IS DISTINCT FROM a.federation_id
  AND NOT EXISTS (
    SELECT 1
    FROM public.athletes AS other
    WHERE other.id <> a.id
      AND other.owner_id IS NOT DISTINCT FROM a.owner_id
      AND upper(btrim(coalesce(other.federation_id, ''))) = upper(btrim(public.format_roster_cedula(a.federation_id)))
  );
