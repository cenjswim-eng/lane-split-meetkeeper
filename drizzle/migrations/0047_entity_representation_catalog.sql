
ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS representation_type text NOT NULL DEFAULT 'club'
    CHECK (representation_type IN ('club', 'asociacion', 'estado')),
  ADD COLUMN IF NOT EXISTS representation_name text,
  ADD COLUMN IF NOT EXISTS representation_code text;

ALTER TABLE public.meet_entries
  ADD COLUMN IF NOT EXISTS representation_type text NOT NULL DEFAULT 'club'
    CHECK (representation_type IN ('club', 'asociacion', 'estado')),
  ADD COLUMN IF NOT EXISTS representation_name text,
  ADD COLUMN IF NOT EXISTS representation_code text;

COMMENT ON COLUMN public.results.representation_code IS 'Team code exactly as it appeared in the results file for this swim';
COMMENT ON COLUMN public.results.representation_type IS 'Entity level the athlete represented in this swim: club, asociacion or estado';

CREATE INDEX IF NOT EXISTS idx_results_representation_type_code
  ON public.results (representation_type, representation_code);

ALTER TABLE public.athletes
  ADD COLUMN IF NOT EXISTS club_name text,
  ADD COLUMN IF NOT EXISTS asociacion_name text,
  ADD COLUMN IF NOT EXISTS estado_name text;

CREATE TABLE IF NOT EXISTS public.entity_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid DEFAULT auth.uid(),
  hytek_code text NOT NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('club', 'asociacion', 'estado')),
  entity_name text NOT NULL,
  club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL,
  club_name text,
  asociacion_name text,
  estado_name text,
  is_global boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (btrim(hytek_code) <> '' AND btrim(entity_name) <> ''),
  CHECK (is_global = (owner_id IS NULL))
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.entity_mappings TO authenticated;
GRANT ALL ON public.entity_mappings TO service_role;
ALTER TABLE public.entity_mappings ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS idx_entity_mappings_unique_scope
  ON public.entity_mappings (coalesce(owner_id, '00000000-0000-0000-0000-000000000000'::uuid), upper(btrim(hytek_code)), entity_type);
CREATE INDEX IF NOT EXISTS idx_entity_mappings_club ON public.entity_mappings (club_id);

CREATE POLICY "entity_mappings_select" ON public.entity_mappings
  FOR SELECT TO authenticated
  USING (is_global OR (owner_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'admin'))));
CREATE POLICY "entity_mappings_insert" ON public.entity_mappings
  FOR INSERT TO authenticated
  WITH CHECK (NOT is_global AND owner_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "entity_mappings_update" ON public.entity_mappings
  FOR UPDATE TO authenticated
  USING (NOT is_global AND owner_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK (NOT is_global AND owner_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "entity_mappings_delete" ON public.entity_mappings
  FOR DELETE TO authenticated
  USING (NOT is_global AND owner_id = (select auth.uid()) AND (select public.has_role((select auth.uid()), 'admin')));

INSERT INTO public.entity_mappings (owner_id, hytek_code, entity_type, entity_name, asociacion_name, estado_name, is_global)
VALUES
  (NULL, 'ADAEL', 'asociacion', 'ADAEL', 'ADAEL', 'Lara', true),
  (NULL, 'LAR', 'estado', 'Lara', 'ADAEL', 'Lara', true),
  (NULL, 'LARA', 'estado', 'Lara', 'ADAEL', 'Lara', true)
ON CONFLICT DO NOTHING;

INSERT INTO public.entity_mappings (owner_id, hytek_code, entity_type, entity_name, club_id, club_name, asociacion_name, estado_name)
SELECT c.owner_id, upper(btrim(c.team_code)), 'club', coalesce(nullif(btrim(c.full_name), ''), c.name), c.id,
       coalesce(nullif(btrim(c.full_name), ''), c.name),
       CASE WHEN c.region_lsc ILIKE '%ADAEL%' THEN 'ADAEL' END,
       CASE WHEN c.region_lsc ILIKE '%ADAEL%' THEN 'Lara' END
FROM public.clubs c
WHERE c.owner_id IS NOT NULL AND nullif(btrim(c.team_code), '') IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.import_meet_payload(p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  m jsonb := p_payload->'meet';
  a jsonb;
  r jsonb;
  s jsonb;
  t jsonb;
  uid uuid := auth.uid();
  cid uuid;
  mid uuid;
  aid uuid;
  eid uuid;
  rid uuid;
  tid uuid;
  nc integer := 0;
  nm integer := 0;
  nr integer := 0;
  ns integer := 0;
  prev integer;
  sd integer;
  st integer;
  ms integer;
  seed integer;
  stat text;
  cr text;
  slug text;
  n integer;
  v_default_rep_type text := coalesce(nullif(p_payload->>'representationType', ''), 'club');
  v_rep_type text;
  v_rep_name text;
  v_rep_code text;
  v_origin_team text;
BEGIN
  IF uid IS NULL OR NOT public.has_role(uid, 'admin') THEN
    RAISE EXCEPTION 'Acceso no autorizado';
  END IF;

  IF v_default_rep_type NOT IN ('club', 'asociacion', 'estado') THEN
    v_default_rep_type := 'club';
  END IF;

  IF jsonb_typeof(p_payload->'athletes') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_payload->'results') IS DISTINCT FROM 'array'
     OR btrim(coalesce(m->>'name', '')) = ''
     OR m->>'startDate' IS NULL
     OR coalesce(m->>'course', '') NOT IN ('LCM', 'SCM', 'SCY') THEN
    RAISE EXCEPTION 'Revisa competencia, fecha, piscina y atletas';
  END IF;

  IF jsonb_array_length(p_payload->'athletes') > 10000
     OR jsonb_array_length(p_payload->'results') > 100000 THEN
    RAISE EXCEPTION 'Archivo demasiado grande';
  END IF;

  cid := nullif(p_payload->>'clubId', '')::uuid;
  IF cid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.clubs WHERE id = cid AND owner_id = uid) THEN
    RAISE EXCEPTION 'El club no pertenece a tu cuenta';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(uid::text || ':swim-import', 0));
  mid := public.resolve_import_meet(m->>'name', (m->>'startDate')::date, (m->>'endDate')::date, m->>'location', m->>'course');
  UPDATE public.meets
  SET file_hash = p_payload->>'fileHash',
      source_format = p_payload->>'format'
  WHERE id = mid;

  IF cid IS NOT NULL THEN
    INSERT INTO public.club_meets(club_id, meet_id)
    VALUES (cid, mid)
    ON CONFLICT (club_id, meet_id) DO NOTHING;
  END IF;

  FOR t IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'teams', '[]')) LOOP
    INSERT INTO public.teams(owner_id, code, name, lsc)
    VALUES (uid, t->>'code', t->>'name', t->>'lsc')
    ON CONFLICT (owner_id, code) DO UPDATE SET name = EXCLUDED.name;
  END LOOP;

  FOR a IN SELECT value FROM jsonb_array_elements(p_payload->'athletes') LOOP
    IF btrim(coalesce(a->>'firstName', '')) = '' OR btrim(coalesce(a->>'lastName', '')) = '' THEN
      RAISE EXCEPTION 'Nombre de atleta incompleto';
    END IF;

    aid := null;
    tid := null;
    slug := public.swimmer_slug(a->>'firstName', a->>'lastName', (a->>'birthDate')::date);

    IF nullif(a->>'linkedAthleteId', '') IS NOT NULL THEN
      SELECT id INTO aid
      FROM public.athletes
      WHERE id = (a->>'linkedAthleteId')::uuid
        AND owner_id = uid
        AND (v_default_rep_type <> 'club' OR cid IS NULL OR club_id = cid);
      IF aid IS NULL THEN
        RAISE EXCEPTION 'Vinculación fuera del club';
      END IF;
      IF EXISTS(
        SELECT 1 FROM public.athletes
        WHERE id = aid
          AND ((birth_date IS NOT NULL AND a->>'birthDate' IS NOT NULL AND birth_date <> (a->>'birthDate')::date)
            OR (gender IN ('M', 'F') AND a->>'gender' IN ('M', 'F') AND gender <> a->>'gender')
            OR (nullif(federation_id, '') IS NOT NULL AND nullif(a->>'federationId', '') IS NOT NULL AND federation_id <> a->>'federationId'))
      ) THEN
        RAISE EXCEPTION 'Documento, nacimiento o sexo no coinciden';
      END IF;
    ELSE
      IF nullif(a->>'tmId', '') IS NOT NULL THEN
        SELECT id INTO aid FROM public.athletes WHERE owner_id = uid AND tm_athlete_id = a->>'tmId' LIMIT 1;
      END IF;
      IF aid IS NULL AND nullif(a->>'federationId', '') IS NOT NULL THEN
        SELECT id INTO aid FROM public.athletes WHERE owner_id = uid AND federation_id = a->>'federationId' LIMIT 1;
      END IF;
      IF aid IS NULL THEN
        SELECT count(*), min(id::text)::uuid INTO n, aid
        FROM public.athletes
        WHERE owner_id = uid
          AND normalized_slug = slug
          AND (v_default_rep_type <> 'club' OR cid IS NULL OR club_id = cid);
        IF n > 1 THEN
          RAISE EXCEPTION 'Identidad ambigua';
        END IF;
      END IF;
      IF aid IS NOT NULL AND EXISTS(
        SELECT 1 FROM public.athletes
        WHERE id = aid
          AND normalized_slug <> slug
          AND (birth_date IS DISTINCT FROM (a->>'birthDate')::date OR lower(last_name) <> lower(a->>'lastName'))
      ) THEN
        RAISE EXCEPTION 'ID asociado a otra identidad';
      END IF;
    END IF;

    SELECT id INTO tid FROM public.teams WHERE owner_id = uid AND code = a->>'teamCode';

    -- REGLA CRÍTICA: Si el atleta ya existe, NO sobrescribir su club base cuando el torneo sea por Asociación o Estado.
    IF aid IS NULL THEN
      INSERT INTO public.athletes(
        owner_id, club_id, tm_athlete_id, federation_id, first_name, last_name,
        birth_date, gender, team_id, club_name, asociacion_name, estado_name
      )
      VALUES (
        uid,
        CASE WHEN v_default_rep_type = 'club' THEN cid ELSE NULL END,
        nullif(a->>'tmId', ''),
        nullif(a->>'federationId', ''),
        a->>'firstName',
        a->>'lastName',
        (a->>'birthDate')::date,
        a->>'gender',
        CASE WHEN v_default_rep_type = 'club' THEN tid ELSE NULL END,
        CASE WHEN v_default_rep_type = 'club' THEN nullif(a->>'clubName', '') ELSE NULL END,
        nullif(a->>'asociacionName', ''),
        nullif(a->>'estadoName', '')
      )
      RETURNING id INTO aid;
      nc := nc + 1;
    ELSE
      nm := nm + 1;
      -- Solo completar metadata faltante sin alterar club_id/club_name existente
      UPDATE public.athletes
      SET
        asociacion_name = COALESCE(asociacion_name, nullif(a->>'asociacionName', '')),
        estado_name = COALESCE(estado_name, nullif(a->>'estadoName', ''))
      WHERE id = aid
        AND (asociacion_name IS NULL OR estado_name IS NULL);
    END IF;

    FOR r IN SELECT value FROM jsonb_array_elements(p_payload->'results') WHERE value->>'athleteKey' = a->>'key' LOOP
      cr := coalesce(r->>'course', m->>'course');
      stat := coalesce(r->>'status', CASE WHEN (r->>'isDq')::boolean THEN 'DQ' ELSE 'OK' END);
      IF cr NOT IN ('LCM', 'SCM', 'SCY')
         OR stat NOT IN ('OK', 'DQ', 'NS', 'SCR', 'DNF', 'NT')
         OR coalesce(r->>'round', '') NOT IN ('F', 'P', 'S')
         OR (r->>'distance')::integer <= 0
         OR (r->>'stroke')::integer NOT BETWEEN 1 AND 7 THEN
        RAISE EXCEPTION 'Prueba o estado inválido';
      END IF;
      IF (r->>'finalMs' IS NOT NULL AND r->>'finalMs' !~ '^[0-9]+$')
         OR (r->>'seedMs' IS NOT NULL AND r->>'seedMs' !~ '^[0-9]+$') THEN
        RAISE EXCEPTION 'Tiempos no enteros';
      END IF;
      ms := (r->>'finalMs')::integer;
      seed := (r->>'seedMs')::integer;
      IF ms <= 0 OR seed <= 0 THEN
        RAISE EXCEPTION 'Tiempos inválidos';
      END IF;

      v_rep_type := coalesce(nullif(r->>'representationType', ''), v_default_rep_type);
      IF v_rep_type NOT IN ('club', 'asociacion', 'estado') THEN
        v_rep_type := 'club';
      END IF;
      v_rep_code := coalesce(nullif(upper(btrim(r->>'representationCode')), ''), nullif(upper(btrim(a->>'teamCode')), ''), nullif(upper(btrim(r->>'originTeam')), ''));
      v_rep_name := coalesce(nullif(btrim(r->>'representationName'), ''), v_rep_code);
      v_origin_team := coalesce(nullif(upper(btrim(r->>'originTeam')), ''), v_rep_code);

      eid := null;
      SELECT id INTO eid
      FROM public.events
      WHERE owner_id = uid
        AND meet_id = mid
        AND distance = (r->>'distance')::integer
        AND stroke = (r->>'stroke')::smallint
        AND gender IS NOT DISTINCT FROM r->>'gender'
        AND min_age IS NOT DISTINCT FROM (r->>'minAge')::integer
        AND max_age IS NOT DISTINCT FROM (r->>'maxAge')::integer
        AND (event_number IS NOT DISTINCT FROM r->>'eventNumber' OR event_number IS NULL OR r->>'eventNumber' IS NULL)
        AND (course = cr OR course IS NULL)
      ORDER BY (course = cr) DESC NULLS LAST, id
      LIMIT 1;

      IF eid IS NULL THEN
        INSERT INTO public.events(owner_id, meet_id, event_number, distance, stroke, gender, min_age, max_age, course, is_relay)
        VALUES (uid, mid, r->>'eventNumber', (r->>'distance')::integer, (r->>'stroke')::smallint, r->>'gender', (r->>'minAge')::integer, (r->>'maxAge')::integer, cr, (r->>'stroke')::integer >= 6)
        RETURNING id INTO eid;
      END IF;

      INSERT INTO public.results(
        owner_id, athlete_id, meet_id, event_id, seed_time_ms, final_time_ms,
        course, round, place, is_dq, status, aqua_points,
        origin_team, representation_type, representation_name, representation_code
      )
      VALUES (
        uid, aid, mid, eid, seed,
        CASE WHEN stat = 'OK' THEN ms ELSE NULL END,
        cr, r->>'round', (r->>'place')::integer, stat = 'DQ', stat,
        (r->>'aquaPoints')::integer,
        v_origin_team, v_rep_type, v_rep_name, v_rep_code
      )
      ON CONFLICT (athlete_id, event_id, round) DO UPDATE SET
        seed_time_ms = coalesce(EXCLUDED.seed_time_ms, results.seed_time_ms),
        final_time_ms = CASE WHEN ms IS NOT NULL OR stat IN ('DQ', 'NS', 'SCR', 'DNF') THEN EXCLUDED.final_time_ms ELSE results.final_time_ms END,
        is_dq = CASE WHEN ms IS NOT NULL OR stat IN ('DQ', 'NS', 'SCR', 'DNF') THEN EXCLUDED.is_dq ELSE results.is_dq END,
        status = CASE WHEN ms IS NOT NULL OR stat IN ('DQ', 'NS', 'SCR', 'DNF') THEN stat ELSE results.status END,
        place = coalesce(EXCLUDED.place, results.place),
        aqua_points = CASE WHEN ms IS NOT NULL OR stat IN ('DQ', 'NS', 'SCR', 'DNF') THEN EXCLUDED.aqua_points ELSE results.aqua_points END,
        origin_team = coalesce(EXCLUDED.origin_team, results.origin_team),
        representation_type = coalesce(EXCLUDED.representation_type, results.representation_type),
        representation_name = coalesce(EXCLUDED.representation_name, results.representation_name),
        representation_code = coalesce(EXCLUDED.representation_code, results.representation_code)
      RETURNING id INTO rid;

      nr := nr + 1;
      prev := 0;
      sd := 0;
      FOR s IN SELECT value FROM jsonb_array_elements(coalesce(r->'splits', '[]')) ORDER BY (value->>'distance')::integer LOOP
        IF s->>'cumulative_ms' !~ '^[0-9]+$' THEN
          RAISE EXCEPTION 'Parcial no entero';
        END IF;
        st := (s->>'cumulative_ms')::integer;
        IF (s->>'distance')::integer <= sd OR (s->>'distance')::integer > (r->>'distance')::integer OR st <= prev THEN
          RAISE EXCEPTION 'Parciales no crecientes';
        END IF;
        INSERT INTO public.splits(owner_id, result_id, split_distance, cumulative_time_ms, lap_time_ms)
        VALUES (uid, rid, (s->>'distance')::integer, st, st - prev)
        ON CONFLICT (result_id, split_distance) DO UPDATE SET
          cumulative_time_ms = EXCLUDED.cumulative_time_ms,
          lap_time_ms = EXCLUDED.lap_time_ms;
        prev := st;
        sd := (s->>'distance')::integer;
        ns := ns + 1;
      END LOOP;
    END LOOP;
  END LOOP;

  IF EXISTS(
    SELECT 1
    FROM jsonb_array_elements(p_payload->'results') AS result_rows(result_json)
    WHERE NOT EXISTS(
      SELECT 1
      FROM jsonb_array_elements(p_payload->'athletes') AS athlete_rows(athlete_json)
      WHERE athlete_rows.athlete_json->>'key' = result_rows.result_json->>'athleteKey'
    )
  ) THEN
    RAISE EXCEPTION 'Resultado sin atleta';
  END IF;

  INSERT INTO public.import_logs(file_name, file_type, summary)
  VALUES (
    coalesce(p_payload->>'fileName', 'Importación revisada'),
    p_payload->>'format',
    jsonb_build_object('meetId', mid, 'fileHash', p_payload->>'fileHash', 'representationType', v_default_rep_type, 'results', nr, 'splits', ns)
  );

  RETURN jsonb_build_object(
    'meetId', mid,
    'meetName', m->>'name',
    'representationType', v_default_rep_type,
    'teams', jsonb_array_length(coalesce(p_payload->'teams', '[]')),
    'athletesNew', nc,
    'athletesMatched', nm,
    'results', nr,
    'splits', ns
  );
END $$;

REVOKE ALL ON FUNCTION public.import_meet_payload(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_meet_payload(jsonb) TO authenticated;
