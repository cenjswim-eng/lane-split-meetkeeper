-- 0059_critical_multiclub_rls_quotas.sql
-- FASE 1 (Bloqueantes Críticos):
-- 1. Reescritura Multi-Club (club_id / get_user_club_ids / get_user_role / is_club_active) para:
--    - resolve_import_meet
--    - import_meet_payload (con validación de cuota de atletas antes de insertar nuevos desde .hy3/.zip)
--    - save_training_attendance (con clave única por club_id para colaboración multi-entrenador)
--    - recalculate_run_event y save_run_heat
-- 2. Cierre de RLS abierto en hytek.teams y hytek.athletes (+ neutralización de políticas 20261202*)
-- 3. Enforcement de cuotas de plan (max_athletes y max_coaches) mediante triggers BEFORE INSERT en PostgreSQL

-- ============================================================================
-- 1. ÍNDICE ÚNICO MULTI-ENTRENADOR EN training_attendance (por club_id)
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'training_attendance'
  ) THEN
    -- Conservar el registro más reciente si distintos entrenadores registraron el mismo atleta/fecha/sesión
    DELETE FROM public.training_attendance a
    USING public.training_attendance b
    WHERE a.club_id = b.club_id
      AND a.athlete_id = b.athlete_id
      AND a.training_date = b.training_date
      AND a.session = b.session
      AND (a.updated_at < b.updated_at OR (a.updated_at = b.updated_at AND a.id < b.id));

    CREATE UNIQUE INDEX IF NOT EXISTS idx_training_attendance_club_unique
      ON public.training_attendance (club_id, athlete_id, training_date, session);
  END IF;
END $$;

-- ============================================================================
-- 2. RPC resolve_import_meet COMPATIBLE CON MULTI-CLUB
-- ============================================================================
CREATE OR REPLACE FUNCTION public.resolve_import_meet(
  p_name text,
  p_start_date date,
  p_end_date date,
  p_location text,
  p_course text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_club_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (
    public.is_superadmin()
    OR (public.get_user_role() IN ('club_admin', 'coach', 'assistant') AND public.is_club_active())
  ) THEN
    RAISE EXCEPTION 'Solo administradores o entrenadores activos';
  END IF;

  v_club_id := public.get_user_club_id();
  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      jsonb_build_array(coalesce(v_club_id::text, 'global'), lower(btrim(p_name)), p_start_date, p_course)::text,
      0
    )
  );

  SELECT id INTO v_id
  FROM public.meets
  WHERE (v_club_id IS NULL OR club_id = v_club_id)
    AND lower(btrim(name)) = lower(btrim(p_name))
    AND start_date IS NOT DISTINCT FROM p_start_date
    AND course = p_course
  ORDER BY created_at, id
  LIMIT 1;

  IF v_id IS NULL THEN
    INSERT INTO public.meets (club_id, name, start_date, end_date, location, course)
    VALUES (v_club_id, btrim(p_name), p_start_date, p_end_date, p_location, p_course)
    RETURNING id INTO v_id;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_import_meet(text, date, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_import_meet(text, date, date, text, text) TO authenticated, service_role;

-- ============================================================================
-- 3. TRIGGERS BEFORE INSERT DE CUOTAS (max_athletes y max_coaches)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.enforce_club_plan_quotas()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_club_id uuid;
  v_club public.clubs%ROWTYPE;
  v_current_count integer := 0;
  v_limit integer := 0;
BEGIN
  -- Permitir migraciones/service_role (auth.uid() IS NULL) y superadmin SaaS
  IF auth.uid() IS NULL OR public.is_superadmin() THEN
    RETURN NEW;
  END IF;

  v_club_id := coalesce(NEW.club_id, public.get_user_club_id());
  IF v_club_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_club FROM public.clubs WHERE id = v_club_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'athletes' THEN
    v_limit := coalesce(v_club.max_athletes, 25);
    SELECT count(*)::int INTO v_current_count
    FROM public.athletes a
    WHERE a.club_id = v_club_id;

    IF v_current_count >= v_limit THEN
      RAISE EXCEPTION 'Límite de atletas alcanzado (%/% para el plan %). Actualiza tu suscripción para registrar más nadadores.',
        v_current_count, v_limit, upper(coalesce(v_club.plan_type, 'trial'))
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'club_members' THEN
    -- Aplicar cuota solo a entrenadores/staff operativo activos (no al directorio de nadadores)
    IF coalesce(NEW.active, true) = true
       AND (
         coalesce(NEW.app_role, '') IN ('club_admin', 'coach', 'assistant')
         OR NEW.member_role = 'entrenador'
       ) THEN
      -- Si es una actualización por conflicto del mismo usuario ya miembro, no contar doble
      IF NEW.user_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.club_members cm
        WHERE cm.club_id = v_club_id AND cm.user_id = NEW.user_id
      ) THEN
        RETURN NEW;
      END IF;

      v_limit := coalesce(v_club.max_coaches, 2);
      SELECT count(*)::int INTO v_current_count
      FROM public.club_members cm
      WHERE cm.club_id = v_club_id
        AND cm.active = true
        AND (
          coalesce(cm.app_role, '') IN ('club_admin', 'coach', 'assistant')
          OR cm.member_role = 'entrenador'
        );

      IF v_current_count >= v_limit THEN
        RAISE EXCEPTION 'Límite de entrenadores alcanzado (%/% para el plan %). Actualiza tu suscripción para agregar más entrenadores.',
          v_current_count, v_limit, upper(coalesce(v_club.plan_type, 'trial'))
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_club_plan_quotas() FROM PUBLIC, anon;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'athletes') THEN
    DROP TRIGGER IF EXISTS trg_z_enforce_club_plan_quotas ON public.athletes;
    -- Nombre con prefijo trg_z_ para garantizar ejecución posterior a trg_assign_tenant_club_id
    CREATE TRIGGER trg_z_enforce_club_plan_quotas
      BEFORE INSERT ON public.athletes
      FOR EACH ROW
      EXECUTE FUNCTION public.enforce_club_plan_quotas();
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'club_members') THEN
    DROP TRIGGER IF EXISTS trg_z_enforce_club_plan_quotas ON public.club_members;
    CREATE TRIGGER trg_z_enforce_club_plan_quotas
      BEFORE INSERT ON public.club_members
      FOR EACH ROW
      EXECUTE FUNCTION public.enforce_club_plan_quotas();
  END IF;
END $$;

-- ============================================================================
-- 4. RPC import_meet_payload REESCRITO A MULTI-CLUB + VALIDACIÓN DE CUOTA
-- ============================================================================
CREATE OR REPLACE FUNCTION public.import_meet_payload(p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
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
  v_club_row public.clubs%ROWTYPE;
  v_current_athletes integer := 0;
BEGIN
  IF uid IS NULL OR NOT (
    public.is_superadmin()
    OR (public.get_user_role() = 'club_admin' AND public.is_club_active())
  ) THEN
    RAISE EXCEPTION 'Acceso no autorizado: solo administradores de club activos pueden importar.';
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

  cid := coalesce(nullif(p_payload->>'clubId', '')::uuid, public.get_user_club_id());
  IF cid IS NULL THEN
    RAISE EXCEPTION 'Debes seleccionar un club activo para importar';
  END IF;

  IF cid = '00000000-0000-0000-0000-00000000de00'::uuid AND NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'El entorno Demo es de solo lectura';
  END IF;

  IF NOT public.is_superadmin() AND NOT EXISTS (
    SELECT 1 FROM public.get_user_club_ids() AS g(id) WHERE g.id = cid
  ) THEN
    RAISE EXCEPTION 'El club no pertenece a tu cuenta';
  END IF;

  SELECT * INTO v_club_row FROM public.clubs WHERE id = cid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Club no encontrado';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(cid::text || ':swim-import', 0));

  -- Resolver o crear la competencia aislada por club_id
  SELECT id INTO mid
  FROM public.meets
  WHERE club_id = cid
    AND lower(btrim(name)) = lower(btrim(m->>'name'))
    AND start_date IS NOT DISTINCT FROM (m->>'startDate')::date
    AND course = m->>'course'
  ORDER BY created_at, id
  LIMIT 1;

  IF mid IS NULL THEN
    INSERT INTO public.meets (owner_id, club_id, name, start_date, end_date, location, course, file_hash, source_format)
    VALUES (
      uid,
      cid,
      btrim(m->>'name'),
      (m->>'startDate')::date,
      (m->>'endDate')::date,
      m->>'location',
      m->>'course',
      p_payload->>'fileHash',
      p_payload->>'format'
    )
    RETURNING id INTO mid;
  ELSE
    UPDATE public.meets
    SET file_hash = p_payload->>'fileHash',
        source_format = p_payload->>'format'
    WHERE id = mid AND club_id = cid;
  END IF;

  INSERT INTO public.club_meets(club_id, meet_id)
  VALUES (cid, mid)
  ON CONFLICT (club_id, meet_id) DO NOTHING;

  FOR t IN SELECT value FROM jsonb_array_elements(coalesce(p_payload->'teams', '[]')) LOOP
    SELECT id INTO tid
    FROM public.teams
    WHERE club_id = cid AND upper(btrim(code)) = upper(btrim(t->>'code'))
    LIMIT 1;

    IF tid IS NOT NULL THEN
      UPDATE public.teams SET name = t->>'name' WHERE id = tid;
    ELSE
      INSERT INTO public.teams(owner_id, club_id, code, name, lsc)
      VALUES (uid, cid, t->>'code', t->>'name', t->>'lsc')
      ON CONFLICT (owner_id, code) DO UPDATE SET name = EXCLUDED.name, club_id = cid;
    END IF;
  END LOOP;

  SELECT count(*)::int INTO v_current_athletes FROM public.athletes WHERE club_id = cid;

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
        AND club_id = cid;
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
        SELECT id INTO aid FROM public.athletes WHERE club_id = cid AND tm_athlete_id = a->>'tmId' LIMIT 1;
      END IF;
      IF aid IS NULL AND nullif(a->>'federationId', '') IS NOT NULL THEN
        SELECT id INTO aid FROM public.athletes WHERE club_id = cid AND federation_id = a->>'federationId' LIMIT 1;
      END IF;
      IF aid IS NULL THEN
        SELECT count(*), min(id::text)::uuid INTO n, aid
        FROM public.athletes
        WHERE club_id = cid
          AND normalized_slug = slug;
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

    SELECT id INTO tid
    FROM public.teams
    WHERE club_id = cid AND upper(btrim(code)) = upper(btrim(a->>'teamCode'))
    LIMIT 1;

    IF aid IS NULL THEN
      -- Validación explícita de cuota antes de insertar nuevo atleta (reforzada además por trigger BEFORE INSERT)
      IF NOT public.is_superadmin() AND (v_current_athletes + nc) >= coalesce(v_club_row.max_athletes, 25) THEN
        RAISE EXCEPTION 'Límite de atletas alcanzado (%/% para el plan %). Actualiza tu plan para importar más atletas nuevos.',
          v_current_athletes + nc, coalesce(v_club_row.max_athletes, 25), upper(coalesce(v_club_row.plan_type, 'trial'))
          USING ERRCODE = 'check_violation';
      END IF;

      INSERT INTO public.athletes(
        owner_id, club_id, tm_athlete_id, federation_id, first_name, last_name,
        birth_date, gender, team_id, club_name, asociacion_name, estado_name
      )
      VALUES (
        uid,
        cid,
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
      WHERE club_id = cid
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
        INSERT INTO public.events(owner_id, club_id, meet_id, event_number, distance, stroke, gender, min_age, max_age, course, is_relay)
        VALUES (uid, cid, mid, r->>'eventNumber', (r->>'distance')::integer, (r->>'stroke')::smallint, r->>'gender', (r->>'minAge')::integer, (r->>'maxAge')::integer, cr, (r->>'stroke')::integer >= 6)
        RETURNING id INTO eid;
      END IF;

      INSERT INTO public.results(
        owner_id, club_id, athlete_id, meet_id, event_id, seed_time_ms, final_time_ms,
        course, round, place, is_dq, status, aqua_points,
        origin_team, representation_type, representation_name, representation_code
      )
      VALUES (
        uid, cid, aid, mid, eid, seed,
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
        INSERT INTO public.splits(owner_id, club_id, result_id, split_distance, cumulative_time_ms, lap_time_ms)
        VALUES (uid, cid, rid, (s->>'distance')::integer, st, st - prev)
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

  INSERT INTO public.import_logs(owner_id, club_id, file_name, file_type, summary)
  VALUES (
    uid,
    cid,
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

-- ============================================================================
-- 5. RPC save_training_attendance MULTI-CLUB (club_admin / coach / assistant)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.save_training_attendance(
  p_date date,
  p_session text,
  p_rows jsonb
) RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  n integer := 0;
  v_uid uuid := auth.uid();
  v_row jsonb;
  v_aid uuid;
  v_ath_club uuid;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_superadmin()
    OR (public.get_user_role() IN ('club_admin', 'coach', 'assistant') AND public.is_club_active())
  ) THEN
    RAISE EXCEPTION 'Acceso no autorizado para registrar asistencia';
  END IF;

  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Lista inválida';
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_aid := (v_row->>'athlete_id')::uuid;
    SELECT a.club_id INTO v_ath_club FROM public.athletes a WHERE a.id = v_aid;

    IF v_ath_club IS NULL THEN
      RAISE EXCEPTION 'Atleta no encontrado';
    END IF;

    IF v_ath_club = '00000000-0000-0000-0000-00000000de00'::uuid AND NOT public.is_superadmin() THEN
      RAISE EXCEPTION 'El entorno Demo es de solo lectura';
    END IF;

    IF NOT public.is_superadmin() AND NOT EXISTS (
      SELECT 1 FROM public.get_user_club_ids() AS g(id) WHERE g.id = v_ath_club
    ) THEN
      RAISE EXCEPTION 'No tienes permiso sobre el club de este atleta';
    END IF;

    INSERT INTO public.training_attendance (owner_id, club_id, athlete_id, training_date, session, status, notes)
    VALUES (v_uid, v_ath_club, v_aid, p_date, p_session, v_row->>'status', coalesce(v_row->>'notes', ''))
    ON CONFLICT (club_id, athlete_id, training_date, session) DO UPDATE SET
      status = EXCLUDED.status,
      notes = EXCLUDED.notes,
      owner_id = EXCLUDED.owner_id,
      updated_at = now();

    n := n + 1;
  END LOOP;

  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.save_training_attendance(date, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_training_attendance(date, text, jsonb) TO authenticated;

-- ============================================================================
-- 6. RPCs recalculate_run_event y save_run_heat MULTI-CLUB
-- ============================================================================
CREATE OR REPLACE FUNCTION public.recalculate_run_event(p_event uuid, p_round text)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  pts jsonb;
  v_club_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_superadmin()
    OR (public.get_user_role() IN ('club_admin', 'coach', 'assistant') AND public.is_club_active())
  ) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  SELECT
    m.club_id,
    CASE WHEN jsonb_typeof(m.scoring_system->'individual') = 'array' THEN m.scoring_system->'individual' ELSE '[]'::jsonb END
  INTO v_club_id, pts
  FROM public.meets m
  JOIN public.events e ON e.meet_id = m.id
  WHERE e.id = p_event
    AND (
      public.is_superadmin()
      OR m.club_id IN (SELECT public.get_user_club_ids())
    );

  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'Evento no disponible para tu club';
  END IF;

  UPDATE public.results
  SET place = NULL, points_scored = 0
  WHERE event_id = p_event AND round = p_round AND club_id = v_club_id;

  WITH valid AS (
    SELECT r.id, rank() OVER (PARTITION BY a.gender, r.scoring_category ORDER BY r.final_time_ms) pos
    FROM public.results r
    JOIN public.athletes a ON a.id = r.athlete_id
    WHERE r.event_id = p_event
      AND r.round = p_round
      AND r.club_id = v_club_id
      AND r.status = 'OK'
      AND r.final_time_ms IS NOT NULL
      AND NOT r.is_exhibition
  )
  UPDATE public.results r SET place = v.pos FROM valid v WHERE r.id = v.id;

  WITH ranked AS (
    SELECT
      r.id,
      a.gender,
      r.scoring_category,
      r.final_time_ms,
      rank() OVER (PARTITION BY a.gender, r.scoring_category ORDER BY r.final_time_ms) pos,
      count(*) OVER (PARTITION BY a.gender, r.scoring_category, r.final_time_ms) tied
    FROM public.results r
    JOIN public.athletes a ON a.id = r.athlete_id
    WHERE r.event_id = p_event
      AND r.round = p_round
      AND r.club_id = v_club_id
      AND r.status = 'OK'
      AND r.final_time_ms IS NOT NULL
      AND NOT r.is_exhibition
      AND NOT r.scoring_unattached
  ),
  scored AS (
    SELECT
      q.id,
      CASE
        WHEN p_round = 'F' THEN (
          SELECT coalesce(sum(coalesce((pts->>k)::numeric, 0)), 0) / q.tied
          FROM generate_series(q.pos::integer - 1, q.pos::integer + q.tied::integer - 2) k
        )
        ELSE 0
      END points
    FROM ranked q
  )
  UPDATE public.results r SET points_scored = s.points FROM scored s WHERE r.id = s.id;
END;
$$;

REVOKE ALL ON FUNCTION public.recalculate_run_event(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalculate_run_event(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_run_heat(
  p_meet uuid,
  p_event uuid,
  p_heat integer,
  p_round text,
  p_rows jsonb
) RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  ev public.events;
  m public.meets;
  r jsonb;
  ent public.meet_entries;
  relay public.relay_entries;
  a public.athletes;
  rid uuid;
  ms integer;
  state text;
  split jsonb;
  prev integer;
  dist integer;
  lastdist integer;
  category text;
  age integer;
  unattached boolean;
  n integer := 0;
  pts jsonb;
  v_uid uuid := auth.uid();
  v_club_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_superadmin()
    OR (public.get_user_role() IN ('club_admin', 'coach', 'assistant') AND public.is_club_active())
  ) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  SELECT * INTO m
  FROM public.meets
  WHERE id = p_meet
    AND (
      public.is_superadmin()
      OR club_id IN (SELECT public.get_user_club_ids())
    );

  SELECT * INTO ev
  FROM public.events
  WHERE id = p_event
    AND meet_id = p_meet
    AND club_id = m.club_id;

  IF m.id IS NULL OR ev.id IS NULL OR p_heat IS NULL OR p_heat < 1 OR p_round IS NULL OR p_round NOT IN ('F', 'P', 'S') OR jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Serie no disponible';
  END IF;

  v_club_id := m.club_id;
  IF v_club_id = '00000000-0000-0000-0000-00000000de00'::uuid AND NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'El entorno Demo es de solo lectura';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_meet::text || ':run', 0));

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) x GROUP BY x->>'id' HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Inscripciones duplicadas';
  END IF;

  IF ev.is_relay THEN
    SELECT count(*) INTO n FROM public.relay_entries WHERE event_id = p_event AND heat = p_heat AND club_id = v_club_id AND status <> 'SCR';
  ELSE
    SELECT count(*) INTO n FROM public.meet_entries WHERE event_id = p_event AND heat = p_heat AND club_id = v_club_id AND status <> 'SCR';
  END IF;

  IF n = 0 OR n <> jsonb_array_length(p_rows) THEN
    RAISE EXCEPTION 'Los carriles han cambiado; actualiza la serie';
  END IF;

  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    state := r->>'status';
    IF state IS NULL OR state NOT IN ('OK', 'DQ', 'NS', 'EXH') THEN
      RAISE EXCEPTION 'Estado inválido';
    END IF;
    IF r->>'timeMs' IS NOT NULL AND r->>'timeMs' !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'Tiempo no entero';
    END IF;
    ms := (r->>'timeMs')::integer;
    IF state IN ('OK', 'EXH') AND (ms IS NULL OR ms <= 0) THEN
      RAISE EXCEPTION 'Falta tiempo final';
    END IF;
    IF state = 'DQ' AND btrim(coalesce(r->>'dqCode', '')) = '' THEN
      RAISE EXCEPTION 'Indica la infracción de descalificación';
    END IF;

    IF ev.is_relay THEN
      IF p_round <> 'F' THEN
        RAISE EXCEPTION 'Relevos: solo finales por tiempo en esta versión';
      END IF;
      SELECT * INTO relay
      FROM public.relay_entries
      WHERE id = (r->>'id')::uuid AND event_id = p_event AND heat = p_heat AND status <> 'SCR' AND club_id = v_club_id;
      IF relay.id IS NULL THEN
        RAISE EXCEPTION 'Relevo no disponible';
      END IF;
      UPDATE public.relay_entries
      SET finals_time_ms = CASE WHEN state IN ('OK', 'EXH') THEN ms ELSE NULL END,
          status = CASE WHEN state IN ('OK', 'EXH') THEN 'COMPLETED' ELSE state END,
          is_exhibition = state = 'EXH',
          dq_code = CASE WHEN state = 'DQ' THEN r->>'dqCode' ELSE NULL END,
          points_scored = 0
      WHERE id = relay.id;
      IF jsonb_array_length(coalesce(r->'splits', '[]')) > 0 THEN
        RAISE EXCEPTION 'Parciales de relevo no disponibles; no se guardará información incompleta';
      END IF;
    ELSE
      SELECT * INTO ent
      FROM public.meet_entries
      WHERE id = (r->>'id')::uuid AND event_id = p_event AND heat = p_heat AND status <> 'SCR' AND club_id = v_club_id;
      IF ent.id IS NULL THEN
        RAISE EXCEPTION 'Inscripción no disponible';
      END IF;
      SELECT * INTO a FROM public.athletes WHERE id = ent.athlete_id AND club_id = v_club_id;
      age := extract(year FROM m.start_date)::integer - extract(year FROM a.birth_date)::integer;
      IF age IS NULL OR age < 0 THEN
        RAISE EXCEPTION 'Completa nacimiento y fecha de competencia';
      END IF;
      SELECT c.name INTO category
      FROM public.swim_categories c
      WHERE c.club_id = v_club_id AND age >= coalesce(c.age_min, 0) AND age <= coalesce(c.age_max, 999)
      ORDER BY c.sort
      LIMIT 1;
      category := coalesce(
        category,
        CASE WHEN age <= 8 THEN '8 y menor' WHEN age <= 10 THEN '9-10' WHEN age <= 12 THEN '11-12' WHEN age <= 14 THEN '13-14' WHEN age <= 17 THEN '15-17' ELSE '18+' END
      );
      unattached := a.is_unattached OR a.club_id IS NULL OR coalesce((SELECT c.is_unattached FROM public.clubs c WHERE c.id = a.club_id), false);

      INSERT INTO public.results (
        owner_id, club_id, athlete_id, meet_id, event_id, seed_time_ms, final_time_ms,
        course, round, heat, lane, status, is_dq, is_exhibition, dq_code, dq_description,
        scoring_club_id, scoring_unattached, scoring_category, run_entry_id
      )
      VALUES (
        v_uid, v_club_id, a.id, p_meet, p_event, ent.seed_time_ms,
        CASE WHEN state IN ('OK', 'EXH') THEN ms ELSE NULL END,
        coalesce(ev.course, m.course), p_round, p_heat, ent.lane,
        CASE WHEN state = 'EXH' THEN 'OK' ELSE state END,
        state = 'DQ', state = 'EXH',
        CASE WHEN state = 'DQ' THEN r->>'dqCode' ELSE NULL END,
        CASE WHEN state = 'DQ' THEN r->>'dqDescription' ELSE NULL END,
        a.club_id, unattached, category, ent.id
      )
      ON CONFLICT (athlete_id, event_id, round) DO UPDATE SET
        final_time_ms = EXCLUDED.final_time_ms,
        course = EXCLUDED.course,
        heat = EXCLUDED.heat,
        lane = EXCLUDED.lane,
        status = EXCLUDED.status,
        is_dq = EXCLUDED.is_dq,
        is_exhibition = EXCLUDED.is_exhibition,
        dq_code = EXCLUDED.dq_code,
        dq_description = EXCLUDED.dq_description,
        scoring_club_id = EXCLUDED.scoring_club_id,
        scoring_unattached = EXCLUDED.scoring_unattached,
        scoring_category = EXCLUDED.scoring_category,
        run_entry_id = EXCLUDED.run_entry_id
      RETURNING id INTO rid;

      DELETE FROM public.splits WHERE result_id = rid AND club_id = v_club_id;
      prev := 0;
      lastdist := 0;
      IF jsonb_typeof(coalesce(r->'splits', '[]')) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Parciales inválidos';
      END IF;
      FOR split IN SELECT value FROM jsonb_array_elements(coalesce(r->'splits', '[]')) LOOP
        IF split->>'timeMs' !~ '^[0-9]+$' OR split->>'distance' !~ '^[0-9]+$' THEN
          RAISE EXCEPTION 'Parcial no entero';
        END IF;
        dist := (split->>'distance')::integer;
        IF dist IS NULL OR dist <= lastdist OR dist > ev.distance OR (split->>'timeMs') IS NULL OR (split->>'timeMs')::integer <= prev OR (ms IS NOT NULL AND (split->>'timeMs')::integer > ms) THEN
          RAISE EXCEPTION 'Parciales fuera de orden o mayores que el final';
        END IF;
        INSERT INTO public.splits (owner_id, club_id, result_id, split_distance, cumulative_time_ms, lap_time_ms)
        VALUES (v_uid, v_club_id, rid, dist, (split->>'timeMs')::integer, (split->>'timeMs')::integer - prev);
        prev := (split->>'timeMs')::integer;
        lastdist := dist;
      END LOOP;
    END IF;
  END LOOP;

  IF ev.is_relay THEN
    SELECT CASE WHEN jsonb_typeof(m.scoring_system->'relay') = 'array' THEN m.scoring_system->'relay' ELSE '[]'::jsonb END INTO pts;
    WITH ranked AS (
      SELECT
        x.id,
        rank() OVER (ORDER BY x.finals_time_ms) pos,
        count(*) OVER (PARTITION BY x.finals_time_ms) tied
      FROM public.relay_entries x
      JOIN public.clubs c ON c.id = x.club_id
      WHERE x.event_id = p_event
        AND x.club_id = v_club_id
        AND x.status = 'COMPLETED'
        AND NOT x.is_exhibition
        AND NOT c.is_unattached
    ),
    scored AS (
      SELECT
        x.id,
        (SELECT coalesce(sum(coalesce((pts->>k)::numeric, 0)), 0) / x.tied FROM generate_series(x.pos::integer - 1, x.pos::integer + x.tied::integer - 2) k) points
      FROM ranked x
    )
    UPDATE public.relay_entries x SET points_scored = s.points FROM scored s WHERE x.id = s.id;
  ELSE
    PERFORM public.recalculate_run_event(p_event, p_round);
  END IF;

  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.save_run_heat(uuid, uuid, integer, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_run_heat(uuid, uuid, integer, text, jsonb) TO authenticated;

-- ============================================================================
-- 7. CIERRE RLS EN hytek.teams / hytek.athletes + NEUTRALIZACIÓN 20261202*
-- ============================================================================
DO $$
DECLARE
  v_default_club_id uuid;
  v_tbl text;
  pol record;
BEGIN
  SELECT id INTO v_default_club_id
  FROM public.clubs
  WHERE id <> '00000000-0000-0000-0000-00000000de00'::uuid
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_default_club_id IS NULL THEN
    INSERT INTO public.clubs (name, full_name, short_name, team_code, status, onboarding_completed)
    VALUES ('Club Principal', 'Club Principal', 'Principal', 'MAIN', 'active', true)
    RETURNING id INTO v_default_club_id;
  END IF;

  -- Asegurar club_id en hytek.teams con backfill seguro
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = 'teams') THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns WHERE table_schema = 'hytek' AND table_name = 'teams' AND column_name = 'club_id'
    ) THEN
      ALTER TABLE hytek.teams ADD COLUMN club_id uuid REFERENCES public.clubs(id) ON DELETE CASCADE;
    END IF;

    UPDATE hytek.teams ht
    SET club_id = c.id
    FROM public.clubs c
    WHERE ht.club_id IS NULL
      AND c.id <> '00000000-0000-0000-0000-00000000de00'::uuid
      AND upper(btrim(ht.team_code)) = upper(btrim(coalesce(c.team_code, '')));

    UPDATE hytek.teams SET club_id = v_default_club_id WHERE club_id IS NULL;
    ALTER TABLE hytek.teams ALTER COLUMN club_id SET NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_hytek_teams_club_id ON hytek.teams (club_id);
  END IF;

  -- Asegurar club_id en hytek.athletes con backfill seguro desde hytek.teams
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = 'athletes') THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns WHERE table_schema = 'hytek' AND table_name = 'athletes' AND column_name = 'club_id'
    ) THEN
      ALTER TABLE hytek.athletes ADD COLUMN club_id uuid REFERENCES public.clubs(id) ON DELETE CASCADE;
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = 'teams') THEN
      UPDATE hytek.athletes ha
      SET club_id = ht.club_id
      FROM hytek.teams ht
      WHERE ha.club_id IS NULL AND ha.team_id = ht.id;
    END IF;

    UPDATE hytek.athletes SET club_id = v_default_club_id WHERE club_id IS NULL;
    ALTER TABLE hytek.athletes ALTER COLUMN club_id SET NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_hytek_athletes_club_id ON hytek.athletes (club_id);
  END IF;

  -- Eliminar cualquier política abierta heredada de 20261202* y aplicar RLS estricto por get_user_club_ids()
  FOREACH v_tbl IN ARRAY ARRAY['teams', 'athletes', 'meets', 'meet_events', 'meet_entries', 'relay_entries', 'relay_swimmers'] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = v_tbl) THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE hytek.%I ENABLE ROW LEVEL SECURITY', v_tbl);

    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'hytek' AND tablename = v_tbl LOOP
      EXECUTE format('DROP POLICY %I ON hytek.%I', pol.policyname, v_tbl);
    END LOOP;

    IF v_tbl IN ('teams', 'athletes') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_assign_tenant_club_id ON hytek.%I', v_tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_assign_tenant_club_id BEFORE INSERT ON hytek.%I FOR EACH ROW EXECUTE FUNCTION public.assign_tenant_club_id()',
        v_tbl
      );
    END IF;

    EXECUTE format(
      'CREATE POLICY "hytek_rls_select" ON hytek.%I FOR SELECT TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active()))',
      v_tbl
    );

    IF v_tbl IN ('teams', 'athletes') THEN
      EXECUTE format(
        'CREATE POLICY "hytek_rls_insert" ON hytek.%I FOR INSERT TO authenticated WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = ''club_admin''))',
        v_tbl
      );
      EXECUTE format(
        'CREATE POLICY "hytek_rls_update" ON hytek.%I FOR UPDATE TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = ''club_admin'')) WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = ''club_admin''))',
        v_tbl
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY "hytek_rls_insert" ON hytek.%I FOR INSERT TO authenticated WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'', ''assistant'')))',
        v_tbl
      );
      EXECUTE format(
        'CREATE POLICY "hytek_rls_update" ON hytek.%I FOR UPDATE TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'', ''assistant''))) WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'', ''assistant'')))',
        v_tbl
      );
    END IF;

    EXECUTE format(
      'CREATE POLICY "hytek_rls_delete" ON hytek.%I FOR DELETE TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = ''club_admin''))',
      v_tbl
    );
  END LOOP;
END $$;
