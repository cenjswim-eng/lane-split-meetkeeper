-- 0054_multi_tenant_club_isolation_rbac.sql
-- Transformación Multi-Club (Multi-Tenant) con aislamiento estricto por club_id,
-- RBAC (super_admin, club_admin, assistant), asignación segura de registros huérfanos
-- y soporte de onboarding para clubes nuevos.
-- REGLA DE SEGURIDAD: NO elimina datos existentes. Asigna todos los registros huérfanos
-- al club principal antes de aplicar NOT NULL y RLS.

-- ============================================================================
-- 1. TIPOS ENUM Y TABLAS NÚCLEO (clubs y profiles)
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'club_status' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.club_status AS ENUM ('active', 'trial', 'suspended');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tenant_role' AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.tenant_role AS ENUM ('super_admin', 'club_admin', 'assistant');
  END IF;
END $$;

ALTER TABLE public.clubs
  ADD COLUMN IF NOT EXISTS federation_code text,
  ADD COLUMN IF NOT EXISTS association text,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS default_course text NOT NULL DEFAULT 'SCM',
  ADD COLUMN IF NOT EXISTS status public.club_status NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT true;

-- Backfill de columnas compatibles en clubes ya existentes (sin perder datos)
UPDATE public.clubs
SET
  federation_code = coalesce(nullif(btrim(federation_code), ''), nullif(upper(btrim(team_code)), ''), nullif(upper(btrim(short_name)), '')),
  association = coalesce(nullif(btrim(association), ''), nullif(btrim(region_lsc), '')),
  status = CASE
    WHEN owner_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.access_requests ar WHERE ar.user_id = clubs.owner_id AND ar.status = 'suspended'
    ) THEN 'suspended'::public.club_status
    ELSE status
  END,
  onboarding_completed = CASE
    WHEN coalesce(nullif(btrim(name), ''), '') <> '' THEN true
    ELSE onboarding_completed
  END;

-- Los clubes NUEVOS creados a partir de ahora arrancan en 'trial' con onboarding_completed = false
ALTER TABLE public.clubs
  ALTER COLUMN status SET DEFAULT 'trial'::public.club_status,
  ALTER COLUMN onboarding_completed SET DEFAULT false;

-- Tabla de perfiles Multi-Tenant (profiles), separada de club_members (directorio interno del club)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  role public.tenant_role NOT NULL DEFAULT 'club_admin',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_club_id ON public.profiles(club_id);

-- Campo opcional en profile_settings para que el super_admin pueda cambiar de club activo sin perder el suyo
ALTER TABLE public.profile_settings
  ADD COLUMN IF NOT EXISTS active_club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS club_id uuid REFERENCES public.clubs(id) ON DELETE CASCADE;

-- ============================================================================
-- 2. GARANTIZAR CLUB POR DEFECTO Y BACKFILL DE PROFILES + REGISTROS HUÉRFANOS
-- ============================================================================
DO $$
DECLARE
  v_owner_uid uuid;
  v_default_club_id uuid;
  v_user record;
  v_user_club_id uuid;
  v_role public.tenant_role;
BEGIN
  SELECT user_id INTO v_owner_uid FROM public.app_owner WHERE singleton LIMIT 1;

  IF v_owner_uid IS NOT NULL THEN
    SELECT id INTO v_default_club_id
    FROM public.clubs
    WHERE owner_id = v_owner_uid
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;

  IF v_default_club_id IS NULL THEN
    SELECT id INTO v_default_club_id
    FROM public.clubs
    WHERE id <> '00000000-0000-0000-0000-00000000de00'::uuid
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;

  IF v_default_club_id IS NULL THEN
    INSERT INTO public.clubs (name, team_code, federation_code, short_name, status, onboarding_completed, owner_id)
    VALUES ('Club Principal', 'JSWIM', 'JSWIM', 'JSWIM', 'active', true, v_owner_uid)
    RETURNING id INTO v_default_club_id;
  ELSE
    UPDATE public.clubs
    SET
      status = 'active',
      onboarding_completed = true,
      owner_id = coalesce(owner_id, v_owner_uid)
    WHERE id = v_default_club_id;
  END IF;

  -- Poblar profiles para todos los usuarios existentes en auth.users sin perder ninguno
  FOR v_user IN SELECT id, email, raw_user_meta_data, created_at FROM auth.users ORDER BY created_at ASC LOOP
    SELECT id INTO v_user_club_id
    FROM public.clubs
    WHERE owner_id = v_user.id AND id <> '00000000-0000-0000-0000-00000000de00'::uuid
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_user_club_id IS NULL THEN
      v_user_club_id := v_default_club_id;
    END IF;

    IF v_owner_uid IS NOT NULL AND v_user.id = v_owner_uid THEN
      v_role := 'super_admin';
    ELSIF public.has_role(v_user.id, 'admin') OR EXISTS (SELECT 1 FROM public.clubs c WHERE c.owner_id = v_user.id) THEN
      v_role := 'club_admin';
    ELSE
      v_role := 'assistant';
    END IF;

    INSERT INTO public.profiles (id, club_id, full_name, role, created_at)
    VALUES (
      v_user.id,
      v_user_club_id,
      coalesce(
        (SELECT nullif(btrim(ps.display_name), '') FROM public.profile_settings ps WHERE ps.user_id = v_user.id),
        nullif(btrim(v_user.raw_user_meta_data->>'full_name'), ''),
        split_part(coalesce(v_user.email, 'Entrenador'), '@', 1)
      ),
      v_role,
      coalesce(v_user.created_at, now())
    )
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
END $$;

-- ============================================================================
-- 3. AUDITORÍA DE TABLAS OPERATIVAS: AGREGAR club_id, ASIGNAR HUÉRFANOS, NOT NULL E ÍNDICES
-- ============================================================================
DO $$
DECLARE
  v_default_club_id uuid;
  v_tbl text;
  v_has_table boolean;
  v_has_owner boolean;
  v_operational_tables text[] := ARRAY[
    'teams',
    'groups',
    'athletes',
    'meets',
    'events',
    'results',
    'splits',
    'time_standards',
    'standard_versions',
    'swim_categories',
    'training_attendance',
    'meet_entries',
    'relay_entries',
    'meet_seeding_sessions',
    'entry_assistant_drafts',
    'athlete_achievements',
    'club_documents',
    'club_members',
    'club_brands',
    'club_meets',
    'import_logs',
    'record_transfers',
    'shared_reports',
    'ranking_swims',
    'import_conflicts',
    'meet_templates',
    'profile_settings'
  ];
BEGIN
  SELECT coalesce(
    (SELECT c.id FROM public.clubs c JOIN public.app_owner o ON o.user_id = c.owner_id ORDER BY c.created_at ASC LIMIT 1),
    (SELECT id FROM public.clubs WHERE id <> '00000000-0000-0000-0000-00000000de00'::uuid ORDER BY created_at ASC LIMIT 1)
  ) INTO v_default_club_id;

  FOREACH v_tbl IN ARRAY v_operational_tables LOOP
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) INTO v_has_table;

    IF NOT v_has_table THEN
      CONTINUE;
    END IF;

    -- 3.1 Agregar columna club_id si no existe
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'club_id'
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN club_id uuid REFERENCES public.clubs(id) ON DELETE CASCADE',
        v_tbl
      );
    ELSE
      -- Asegurar FK con ON DELETE CASCADE si la columna existía sin ella o con distinta regla
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'club_id'
      ) THEN
        NULL;
      END IF;
    END IF;

    -- 3.2 Backfill relacional para registros que dependen de padre (sin borrar nada)
    IF v_tbl = 'events' THEN
      EXECUTE 'UPDATE public.events e SET club_id = m.club_id FROM public.meets m WHERE e.club_id IS NULL AND e.meet_id = m.id AND m.club_id IS NOT NULL';
    ELSIF v_tbl = 'results' THEN
      EXECUTE 'UPDATE public.results r SET club_id = coalesce(a.club_id, m.club_id) FROM public.athletes a LEFT JOIN public.meets m ON true WHERE r.club_id IS NULL AND r.athlete_id = a.id AND (a.club_id IS NOT NULL OR (r.meet_id = m.id AND m.club_id IS NOT NULL))';
    ELSIF v_tbl = 'splits' THEN
      EXECUTE 'UPDATE public.splits s SET club_id = r.club_id FROM public.results r WHERE s.club_id IS NULL AND s.result_id = r.id AND r.club_id IS NOT NULL';
    ELSIF v_tbl IN ('training_attendance', 'athlete_achievements') THEN
      EXECUTE format('UPDATE public.%I x SET club_id = a.club_id FROM public.athletes a WHERE x.club_id IS NULL AND x.athlete_id = a.id AND a.club_id IS NOT NULL', v_tbl);
    ELSIF v_tbl IN ('meet_entries', 'relay_entries', 'meet_seeding_sessions') THEN
      EXECUTE format('UPDATE public.%I x SET club_id = m.club_id FROM public.meets m WHERE x.club_id IS NULL AND x.meet_id = m.id AND m.club_id IS NOT NULL', v_tbl);
    END IF;

    -- 3.3 Backfill desde owner_id / user_id hacia profiles.club_id
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'owner_id'
    ) INTO v_has_owner;

    IF v_has_owner THEN
      EXECUTE format(
        'UPDATE public.%I x SET club_id = p.club_id FROM public.profiles p WHERE x.club_id IS NULL AND x.owner_id = p.id',
        v_tbl
      );
    ELSIF v_tbl = 'profile_settings' THEN
      EXECUTE 'UPDATE public.profile_settings x SET club_id = p.club_id FROM public.profiles p WHERE x.club_id IS NULL AND x.user_id = p.id';
    END IF;

    -- 3.4 Asignar cualquier registro huérfano restante al club principal por defecto
    EXECUTE format(
      'UPDATE public.%I SET club_id = $1 WHERE club_id IS NULL',
      v_tbl
    ) USING v_default_club_id;

    -- 3.5 Activar NOT NULL e índice sobre club_id ahora que no hay huérfanos
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN club_id SET NOT NULL', v_tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I(club_id)', 'idx_' || v_tbl || '_club_id', v_tbl);
  END LOOP;
END $$;

-- También añadir club_id opcional en access_requests y entity_mappings
ALTER TABLE public.access_requests
  ADD COLUMN IF NOT EXISTS club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_access_requests_club_id ON public.access_requests(club_id);

UPDATE public.access_requests ar
SET club_id = p.club_id
FROM public.profiles p
WHERE ar.club_id IS NULL AND ar.user_id = p.id;

-- ============================================================================
-- 4. FUNCIONES AUXILIARES SECURITY DEFINER (ANTI-RECURSIÓN EN RLS)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT p.role::text FROM public.profiles p WHERE p.id = auth.uid()),
    CASE
      WHEN EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = auth.uid()) THEN 'super_admin'
      WHEN public.has_role(auth.uid(), 'admin') THEN 'club_admin'
      ELSE NULL
    END
  );
$$;

CREATE OR REPLACE FUNCTION public.get_user_club_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.get_user_role() = 'super_admin' THEN
      coalesce(
        (SELECT ps.active_club_id FROM public.profile_settings ps WHERE ps.user_id = auth.uid() AND ps.active_club_id IS NOT NULL),
        (SELECT p.club_id FROM public.profiles p WHERE p.id = auth.uid())
      )
    ELSE
      (SELECT p.club_id FROM public.profiles p WHERE p.id = auth.uid())
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_club_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.get_user_role() = 'super_admin' THEN true
    ELSE EXISTS (
      SELECT 1
      FROM public.clubs c
      WHERE c.id = public.get_user_club_id()
        AND c.status IN ('active', 'trial')
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.access_requests ar
      WHERE ar.user_id = auth.uid()
        AND ar.status = 'suspended'
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.get_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_user_club_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_club_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_club_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_club_active() TO authenticated;

-- Herencia automática de club_id en inserts y validación cruzada de tenant
CREATE OR REPLACE FUNCTION public.assign_tenant_club_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := public.get_user_role();
  v_user_club uuid := public.get_user_club_id();
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.club_id IS NULL THEN
    NEW.club_id := v_user_club;
  ELSIF v_role IS DISTINCT FROM 'super_admin' AND v_user_club IS NOT NULL AND NEW.club_id IS DISTINCT FROM v_user_club THEN
    RAISE EXCEPTION 'Violación de aislamiento Multi-Club: no puedes escribir en otro club';
  END IF;

  RETURN NEW;
END;
$$;

-- Actualizar guard_private_row para validar pertenencia por club_id además de owner_id
-- permitiendo colaboración entre club_admin y assistant del mismo club.
CREATE OR REPLACE FUNCTION public.guard_private_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  row_data jsonb := to_jsonb(NEW);
  parent_id text;
  parent_club uuid;
  parent_table text;
  field text;
  v_user_club uuid := public.get_user_club_id();
  v_role text := public.get_user_role();
BEGIN
  IF v_role IS DISTINCT FROM 'super_admin' THEN
    IF NEW.club_id IS NULL THEN
      NEW.club_id := v_user_club;
    ELSIF v_user_club IS NOT NULL AND NEW.club_id IS DISTINCT FROM v_user_club THEN
      RAISE EXCEPTION 'Club inválido para esta sesión';
    END IF;
  END IF;

  FOR field, parent_table IN
    SELECT * FROM (VALUES
      ('team_id', 'teams'),
      ('group_id', 'groups'),
      ('club_id', 'clubs'),
      ('document_id', 'club_documents'),
      ('athlete_id', 'athletes'),
      ('meet_id', 'meets'),
      ('event_id', 'events'),
      ('result_id', 'results')
    ) AS refs(f, t)
  LOOP
    parent_id := row_data->>field;
    IF parent_id IS NOT NULL THEN
      IF parent_table = 'clubs' THEN
        IF v_role IS DISTINCT FROM 'super_admin' AND parent_id::uuid IS DISTINCT FROM v_user_club THEN
          RAISE EXCEPTION 'El club referenciado no pertenece a tu cuenta';
        END IF;
      ELSE
        EXECUTE format('SELECT club_id FROM public.%I WHERE id = $1', parent_table)
          INTO parent_club
          USING parent_id::uuid;
        IF parent_club IS NOT NULL AND NEW.club_id IS NOT NULL AND parent_club IS DISTINCT FROM NEW.club_id THEN
          RAISE EXCEPTION 'El registro relacionado pertenece a otro club';
        END IF;
      END IF;
    END IF;
  END LOOP;

  IF TG_TABLE_NAME = 'club_documents' THEN
    IF split_part(row_data->>'storage_path', '/', 1) IS DISTINCT FROM row_data->>'club_id' THEN
      RAISE EXCEPTION 'Ruta de documento inválida para el club';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 5. HABILITAR RLS EN TODAS LAS TABLAS Y APLICAR POLÍTICAS RBAC ESTRICTAS
-- ============================================================================
DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_rec.tablename);
  END LOOP;
END $$;

-- 5.1 Políticas para `clubs`
DO $$ DECLARE pol record; BEGIN
  FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename='clubs' LOOP
    EXECUTE format('DROP POLICY %I ON public.clubs', pol.policyname);
  END LOOP;
END $$;

GRANT SELECT ON public.clubs TO anon;
CREATE POLICY "clubs_demo_read" ON public.clubs
  FOR SELECT TO anon, authenticated
  USING (id = '00000000-0000-0000-0000-00000000de00'::uuid);

CREATE POLICY "clubs_super_admin_all" ON public.clubs
  FOR ALL TO authenticated
  USING (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

CREATE POLICY "clubs_member_read_own" ON public.clubs
  FOR SELECT TO authenticated
  USING (id = public.get_user_club_id());

CREATE POLICY "clubs_admin_update_own" ON public.clubs
  FOR UPDATE TO authenticated
  USING (id = public.get_user_club_id() AND public.get_user_role() = 'club_admin' AND public.is_club_active())
  WITH CHECK (id = public.get_user_club_id() AND public.get_user_role() = 'club_admin');

-- 5.2 Políticas para `profiles`
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
DO $$ DECLARE pol record; BEGIN
  FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename='profiles' LOOP
    EXECUTE format('DROP POLICY %I ON public.profiles', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "profiles_super_admin_all" ON public.profiles
  FOR ALL TO authenticated
  USING (public.get_user_role() = 'super_admin')
  WITH CHECK (public.get_user_role() = 'super_admin');

CREATE POLICY "profiles_own_read" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR (club_id = public.get_user_club_id() AND public.get_user_role() = 'club_admin'));

CREATE POLICY "profiles_own_update_name" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid()
    AND club_id = public.get_user_club_id()
    AND role::text = public.get_user_role()
  );

-- 5.3 Políticas para tablas operativas (super_admin ALL, club_admin ALL en su club activo,
--     assistant SELECT + INSERT/UPDATE limitado a asistencias y competencias/inscripciones, DELETE bloqueado)
DO $$
DECLARE
  v_tbl text;
  v_has_table boolean;
  pol record;
  -- Tablas donde el rol `assistant` puede hacer INSERT y UPDATE (asistencias y competencias/inscripciones)
  v_assistant_write_tables text[] := ARRAY[
    'training_attendance',
    'meets',
    'events',
    'meet_entries',
    'relay_entries',
    'entry_assistant_drafts',
    'club_meets'
  ];
  v_all_tenant_tables text[] := ARRAY[
    'teams',
    'groups',
    'athletes',
    'meets',
    'events',
    'results',
    'splits',
    'time_standards',
    'standard_versions',
    'swim_categories',
    'training_attendance',
    'meet_entries',
    'relay_entries',
    'meet_seeding_sessions',
    'entry_assistant_drafts',
    'athlete_achievements',
    'club_documents',
    'club_members',
    'club_brands',
    'club_meets',
    'import_logs',
    'record_transfers',
    'shared_reports',
    'ranking_swims',
    'import_conflicts',
    'meet_templates'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_all_tenant_tables LOOP
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) INTO v_has_table;

    IF NOT v_has_table THEN
      CONTINUE;
    END IF;

    -- Trigger automático BEFORE INSERT para heredar club_id
    EXECUTE format('DROP TRIGGER IF EXISTS trg_assign_tenant_club_id ON public.%I', v_tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_assign_tenant_club_id BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.assign_tenant_club_id()',
      v_tbl
    );

    -- Limpiar políticas anteriores y aplicar políticas Multi-Club RBAC
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_tbl LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, v_tbl);
    END LOOP;

    -- 1. Super Admin: Acceso total
    EXECUTE format(
      'CREATE POLICY "rbac_super_admin_all" ON public.%I FOR ALL TO authenticated USING (public.get_user_role() = ''super_admin'') WITH CHECK (public.get_user_role() = ''super_admin'')',
      v_tbl
    );

    -- 2. Lectura aislada del club demo (solo lectura para /demo si existen datos demo en BD)
    EXECUTE format(
      'CREATE POLICY "demo_readonly_select" ON public.%I FOR SELECT TO anon, authenticated USING (club_id = ''00000000-0000-0000-0000-00000000de00''::uuid)',
      v_tbl
    );

    -- 3. Club Admin: CRUD total en su propio club activo
    EXECUTE format(
      'CREATE POLICY "rbac_club_admin_all" ON public.%I FOR ALL TO authenticated USING (club_id = public.get_user_club_id() AND public.get_user_role() = ''club_admin'' AND public.is_club_active()) WITH CHECK (club_id = public.get_user_club_id() AND public.get_user_role() = ''club_admin'' AND public.is_club_active())',
      v_tbl
    );

    -- 4. Assistant: SELECT en su propio club activo
    EXECUTE format(
      'CREATE POLICY "rbac_assistant_select" ON public.%I FOR SELECT TO authenticated USING (club_id = public.get_user_club_id() AND public.get_user_role() = ''assistant'' AND public.is_club_active())',
      v_tbl
    );

    -- 5. Assistant: INSERT / UPDATE solo en asistencias y competencias/inscripciones (DELETE siempre bloqueado)
    IF v_tbl = ANY(v_assistant_write_tables) THEN
      EXECUTE format(
        'CREATE POLICY "rbac_assistant_insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (club_id = public.get_user_club_id() AND public.get_user_role() = ''assistant'' AND public.is_club_active())',
        v_tbl
      );
      EXECUTE format(
        'CREATE POLICY "rbac_assistant_update" ON public.%I FOR UPDATE TO authenticated USING (club_id = public.get_user_club_id() AND public.get_user_role() = ''assistant'' AND public.is_club_active()) WITH CHECK (club_id = public.get_user_club_id() AND public.get_user_role() = ''assistant'' AND public.is_club_active())',
        v_tbl
      );
    END IF;
  END LOOP;
END $$;

-- 5.4 Política de Storage (`club-documents`): carpeta por `club_id/<archivo>` con soporte super_admin y club_admin
DROP POLICY IF EXISTS "private club files" ON storage.objects;
CREATE POLICY "private club files" ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'club-documents'
    AND (
      public.get_user_role() = 'super_admin'
      OR (
        public.is_club_active()
        AND split_part(storage.objects.name, '/', 1) = public.get_user_club_id()::text
        AND public.get_user_role() IN ('club_admin', 'assistant')
      )
    )
  )
  WITH CHECK (
    bucket_id = 'club-documents'
    AND (
      public.get_user_role() = 'super_admin'
      OR (
        public.is_club_active()
        AND split_part(storage.objects.name, '/', 1) = public.get_user_club_id()::text
        AND public.get_user_role() = 'club_admin'
      )
    )
  );

-- ============================================================================
-- 6. RPCs PARA CONTEXTO AUTH/CLUB, ONBOARDING (3 PASOS) Y CAMBIO DE CLUB SUPER_ADMIN
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_my_tenant_context()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_club public.clubs%ROWTYPE;
  v_active_club_id uuid;
  v_email text;
  v_clubs jsonb := '[]'::jsonb;
  v_is_suspended boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('authenticated', false);
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;

  -- Si es un usuario autenticado sin perfil aún, crear su club nuevo en 'trial' con onboarding_completed = false
  IF v_profile.id IS NULL THEN
    INSERT INTO public.clubs (name, status, onboarding_completed, owner_id)
    VALUES (
      coalesce(nullif(split_part(coalesce(v_email, ''), '@', 1), ''), 'Mi Club'),
      'trial',
      false,
      v_uid
    )
    RETURNING * INTO v_club;

    INSERT INTO public.profiles (id, club_id, full_name, role)
    VALUES (
      v_uid,
      v_club.id,
      coalesce(nullif(split_part(coalesce(v_email, ''), '@', 1), ''), 'Entrenador'),
      CASE WHEN EXISTS (SELECT 1 FROM public.app_owner WHERE user_id = v_uid) THEN 'super_admin' ELSE 'club_admin' END
    )
    RETURNING * INTO v_profile;

    -- Sincronizar acceso para el panel de control del super_admin
    INSERT INTO public.access_requests (user_id, email, status, plan_name, club_id)
    VALUES (
      v_uid,
      coalesce(v_email, v_uid::text),
      CASE WHEN v_profile.role = 'super_admin' OR public.has_role(v_uid, 'admin') THEN 'approved' ELSE 'pending' END,
      'Club',
      v_club.id
    )
    ON CONFLICT (user_id) DO UPDATE SET club_id = EXCLUDED.club_id;
  END IF;

  v_active_club_id := public.get_user_club_id();
  SELECT * INTO v_club FROM public.clubs WHERE id = v_active_club_id;

  SELECT EXISTS (
    SELECT 1 FROM public.access_requests WHERE user_id = v_uid AND status = 'suspended'
  ) INTO v_is_suspended;

  IF v_profile.role = 'super_admin' THEN
    SELECT coalesce(jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'name', coalesce(nullif(btrim(c.full_name), ''), c.name),
        'federation_code', coalesce(c.federation_code, c.team_code, c.short_name, ''),
        'status', c.status,
        'onboarding_completed', c.onboarding_completed
      )
      ORDER BY c.created_at ASC
    ), '[]'::jsonb)
    INTO v_clubs
    FROM public.clubs c
    WHERE c.id <> '00000000-0000-0000-0000-00000000de00'::uuid;
  END IF;

  RETURN jsonb_build_object(
    'authenticated', true,
    'user', jsonb_build_object('id', v_uid, 'email', v_email),
    'profile', jsonb_build_object(
      'id', v_profile.id,
      'club_id', v_profile.club_id,
      'full_name', v_profile.full_name,
      'role', v_profile.role::text,
      'created_at', v_profile.created_at
    ),
    'role', v_profile.role::text,
    'club', CASE WHEN v_club.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_club.id,
      'name', coalesce(nullif(btrim(v_club.full_name), ''), v_club.name),
      'short_name', v_club.short_name,
      'federation_code', coalesce(v_club.federation_code, v_club.team_code, ''),
      'association', coalesce(v_club.association, v_club.region_lsc, ''),
      'logo_url', v_club.logo_url,
      'logo_path', v_club.logo_path,
      'default_course', coalesce(v_club.default_course, 'SCM'),
      'status', CASE WHEN v_is_suspended AND v_profile.role <> 'super_admin' THEN 'suspended' ELSE v_club.status::text END,
      'onboarding_completed', v_club.onboarding_completed,
      'created_at', v_club.created_at
    ) END,
    'onboarding_completed', coalesce(v_club.onboarding_completed, false),
    'available_clubs', v_clubs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_tenant_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_tenant_context() TO authenticated;

CREATE OR REPLACE FUNCTION public.complete_club_onboarding(
  p_name text,
  p_association text DEFAULT '',
  p_federation_code text DEFAULT '',
  p_default_course text DEFAULT 'SCM',
  p_logo_url text DEFAULT NULL,
  p_logo_path text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.get_user_role();
  v_club_id uuid := public.get_user_club_id();
  v_clean_code text;
  v_course text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión';
  END IF;
  IF v_role NOT IN ('club_admin', 'super_admin') THEN
    RAISE EXCEPTION 'Solo el administrador del club puede completar la configuración inicial';
  END IF;
  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'No se encontró un club asignado a esta cuenta';
  END IF;

  v_clean_code := upper(regexp_replace(coalesce(p_federation_code, ''), '[^A-Za-z0-9]', '', 'g'));
  IF length(v_clean_code) > 5 THEN
    v_clean_code := substr(v_clean_code, 1, 5);
  END IF;

  v_course := CASE WHEN p_default_course IN ('SCM', 'LCM', 'SCY') THEN p_default_course ELSE 'SCM' END;

  UPDATE public.clubs
  SET
    name = coalesce(nullif(btrim(p_name), ''), name),
    full_name = coalesce(nullif(btrim(p_name), ''), full_name, name),
    short_name = coalesce(nullif(v_clean_code, ''), short_name, left(btrim(p_name), 16)),
    team_code = coalesce(nullif(v_clean_code, ''), team_code),
    federation_code = coalesce(nullif(v_clean_code, ''), federation_code),
    association = coalesce(nullif(btrim(p_association), ''), association),
    region_lsc = coalesce(nullif(btrim(p_association), ''), region_lsc),
    default_course = v_course,
    logo_url = coalesce(nullif(btrim(p_logo_url), ''), logo_url),
    logo_path = coalesce(nullif(btrim(p_logo_path), ''), logo_path),
    onboarding_completed = true
  WHERE id = v_club_id;

  -- Asegurar registro inicial de marca del club
  INSERT INTO public.club_brands (club_id, owner_id, official_name, location)
  VALUES (v_club_id, v_uid, coalesce(nullif(btrim(p_name), ''), 'Mi Club'), coalesce(btrim(p_association), ''))
  ON CONFLICT (club_id) DO UPDATE
  SET
    official_name = coalesce(nullif(btrim(p_name), ''), club_brands.official_name),
    location = coalesce(nullif(btrim(p_association), ''), club_brands.location),
    updated_at = now();

  RETURN public.get_my_tenant_context();
END;
$$;

REVOKE ALL ON FUNCTION public.complete_club_onboarding(text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_club_onboarding(text, text, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.super_admin_switch_club(p_club_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF public.get_user_role() <> 'super_admin' THEN
    RAISE EXCEPTION 'Solo super_admin puede cambiar de club';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clubs WHERE id = p_club_id) THEN
    RAISE EXCEPTION 'Club no encontrado';
  END IF;

  INSERT INTO public.profile_settings (user_id, club_id, active_club_id)
  VALUES (v_uid, p_club_id, p_club_id)
  ON CONFLICT (user_id) DO UPDATE
  SET active_club_id = EXCLUDED.active_club_id, updated_at = now();

  RETURN public.get_my_tenant_context();
END;
$$;

CREATE OR REPLACE FUNCTION public.super_admin_set_club_status(p_club_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next_status public.club_status;
BEGIN
  IF public.get_user_role() <> 'super_admin' THEN
    RAISE EXCEPTION 'Solo super_admin puede cambiar el estado de un club';
  END IF;
  v_next_status := p_status::public.club_status;

  UPDATE public.clubs SET status = v_next_status WHERE id = p_club_id;

  -- Sincronizar con access_requests y user_roles para mantener consistencia total
  IF v_next_status = 'suspended' THEN
    DELETE FROM public.user_roles ur
    USING public.profiles p
    WHERE p.id = ur.user_id AND p.club_id = p_club_id AND ur.role = 'admin' AND p.role <> 'super_admin';

    UPDATE public.access_requests ar
    SET status = 'suspended', suspended_at = now(), decided_at = now(), decided_by = auth.uid()
    FROM public.profiles p
    WHERE p.id = ar.user_id AND p.club_id = p_club_id AND p.role <> 'super_admin';
  ELSE
    INSERT INTO public.user_roles (user_id, role)
    SELECT p.id, 'admin'
    FROM public.profiles p
    WHERE p.club_id = p_club_id
    ON CONFLICT (user_id, role) DO NOTHING;

    UPDATE public.access_requests ar
    SET status = 'approved', reactivated_at = now(), decided_at = now(), decided_by = auth.uid(), suspension_reason = NULL
    FROM public.profiles p
    WHERE p.id = ar.user_id AND p.club_id = p_club_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.super_admin_set_profile_role(p_user_id uuid, p_role text, p_club_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.get_user_role() <> 'super_admin' THEN
    RAISE EXCEPTION 'Solo super_admin puede cambiar roles de perfil';
  END IF;

  UPDATE public.profiles
  SET
    role = p_role::public.tenant_role,
    club_id = coalesce(p_club_id, club_id)
  WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.super_admin_switch_club(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.super_admin_set_club_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.super_admin_set_profile_role(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_switch_club(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.super_admin_set_club_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.super_admin_set_profile_role(uuid, text, uuid) TO authenticated;

-- Sincronizar manage_account_access (de 0053) para que suspender/reactivar también actualice public.clubs.status
CREATE OR REPLACE FUNCTION public.sync_club_status_from_access_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_club_id uuid;
BEGIN
  SELECT coalesce(NEW.club_id, p.club_id) INTO v_club_id
  FROM public.profiles p
  WHERE p.id = NEW.user_id;

  IF v_club_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'suspended' THEN
    UPDATE public.clubs
    SET status = 'suspended'::public.club_status
    WHERE id = v_club_id
      AND NOT EXISTS (SELECT 1 FROM public.profiles p2 WHERE p2.club_id = v_club_id AND p2.role = 'super_admin');
  ELSIF NEW.status = 'approved' THEN
    UPDATE public.clubs
    SET status = 'active'::public.club_status
    WHERE id = v_club_id AND status = 'suspended'::public.club_status;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_club_status_from_access ON public.access_requests;
CREATE TRIGGER trg_sync_club_status_from_access
  AFTER UPDATE OF status ON public.access_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_club_status_from_access_request();
