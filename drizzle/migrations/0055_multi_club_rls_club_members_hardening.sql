-- 0055_multi_club_rls_club_members_hardening.sql
-- Completa Fase 1 Multi-Club & RLS:
-- 1. Auditoría y refuerzo de club_id NOT NULL + FK a public.clubs(id) en public.* y hytek.*
-- 2. Vínculo auth.users <-> clubs en public.club_members + función get_user_club_ids() (SECURITY DEFINER)
-- 3. RLS activo en TODAS las tablas con políticas explícitas SELECT/INSERT/UPDATE/DELETE
-- 4. Excepción global para superadmin (y super_admin / app_owner)

-- ============================================================================
-- 1. EXTENSIÓN SEGURA DE ROLES Y MEMBRESÍAS EN club_members
-- ============================================================================
ALTER TYPE public.tenant_role ADD VALUE IF NOT EXISTS 'superadmin';
ALTER TYPE public.tenant_role ADD VALUE IF NOT EXISTS 'coach';
ALTER TYPE public.tenant_role ADD VALUE IF NOT EXISTS 'viewer';

-- Agregar columnas de acceso multi-club a club_members sin alterar el directorio de nadadores existente
ALTER TABLE public.club_members
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS app_role text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'club_members_app_role_check'
  ) THEN
    ALTER TABLE public.club_members
      ADD CONSTRAINT club_members_app_role_check
      CHECK (
        app_role IS NULL
        OR app_role IN ('superadmin', 'super_admin', 'club_admin', 'coach', 'assistant', 'viewer')
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_club_members_club_user_unique
  ON public.club_members (club_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_club_members_user_active
  ON public.club_members (user_id, club_id)
  WHERE user_id IS NOT NULL AND active = true;

-- Backfill seguro desde public.profiles -> public.club_members (sin tocar filas del directorio)
INSERT INTO public.club_members (
  club_id,
  user_id,
  first_name,
  last_name,
  member_role,
  app_role,
  email,
  active
)
SELECT
  p.club_id,
  p.id,
  coalesce(nullif(split_part(btrim(p.full_name), ' ', 1), ''), 'Usuario'),
  coalesce(nullif(btrim(regexp_replace(p.full_name, '^\S+\s*', '')), ''), ''),
  CASE WHEN p.role::text IN ('superadmin', 'super_admin', 'club_admin') THEN 'directivo' ELSE 'entrenador' END,
  p.role::text,
  u.email,
  true
FROM public.profiles p
JOIN auth.users u ON u.id = p.id
WHERE p.club_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.club_members cm
    WHERE cm.club_id = p.club_id AND cm.user_id = p.id
  );

-- Sincronización automática profiles -> club_members
CREATE OR REPLACE FUNCTION public.sync_profile_to_club_member()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT email INTO v_email FROM auth.users WHERE id = NEW.id;

  INSERT INTO public.club_members (
    club_id, user_id, first_name, last_name, member_role, app_role, email, active
  )
  VALUES (
    NEW.club_id,
    NEW.id,
    coalesce(nullif(split_part(btrim(NEW.full_name), ' ', 1), ''), 'Usuario'),
    coalesce(nullif(btrim(regexp_replace(NEW.full_name, '^\S+\s*', '')), ''), ''),
    CASE WHEN NEW.role::text IN ('superadmin', 'super_admin', 'club_admin') THEN 'directivo' ELSE 'entrenador' END,
    NEW.role::text,
    v_email,
    true
  )
  ON CONFLICT (club_id, user_id) WHERE user_id IS NOT NULL DO UPDATE
  SET
    app_role = EXCLUDED.app_role,
    email = coalesce(EXCLUDED.email, public.club_members.email),
    active = true,
    updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_profile_to_club_member ON public.profiles;
CREATE TRIGGER trg_sync_profile_to_club_member
  AFTER INSERT OR UPDATE OF club_id, role, full_name ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_profile_to_club_member();

-- ============================================================================
-- 2. FUNCIONES AUXILIARES SECURITY DEFINER (get_user_club_ids, is_superadmin)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM public.app_owner o WHERE o.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role::text IN ('superadmin', 'super_admin')
    )
    OR EXISTS (
      SELECT 1 FROM public.club_members cm
      WHERE cm.user_id = auth.uid()
        AND cm.active = true
        AND cm.app_role IN ('superadmin', 'super_admin')
    );
$$;

CREATE OR REPLACE FUNCTION public.get_user_club_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT club_id
  FROM (
    SELECT cm.club_id
    FROM public.club_members cm
    WHERE cm.user_id = auth.uid()
      AND cm.active = true
    UNION
    SELECT p.club_id
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.club_id IS NOT NULL
  ) AS user_clubs
  WHERE club_id IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT cm.app_role FROM public.club_members cm
     WHERE cm.user_id = auth.uid() AND cm.active = true AND cm.club_id = public.get_user_club_id()
     LIMIT 1),
    (SELECT p.role::text FROM public.profiles p WHERE p.id = auth.uid()),
    CASE
      WHEN EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = auth.uid()) THEN 'superadmin'
      WHEN public.has_role(auth.uid(), 'admin') THEN 'club_admin'
      ELSE NULL
    END
  );
$$;

REVOKE ALL ON FUNCTION public.is_superadmin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_user_club_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_superadmin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_club_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_role() TO authenticated;

-- ============================================================================
-- 3. AUDITORÍA DE club_id NOT NULL + FK A clubs(id) EN TODAS LAS TABLAS DE NEGOCIO
-- ============================================================================
DO $$
DECLARE
  v_default_club_id uuid;
  v_tbl text;
  v_has_table boolean;
  v_has_fk boolean;
  v_public_business_tables text[] := ARRAY[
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
    'athlete_club_history',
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

  FOREACH v_tbl IN ARRAY v_public_business_tables LOOP
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) INTO v_has_table;

    IF NOT v_has_table THEN
      CONTINUE;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'club_id'
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD COLUMN club_id uuid REFERENCES public.clubs(id) ON DELETE CASCADE',
        v_tbl
      );
    ELSE
      SELECT EXISTS (
        SELECT 1
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.conrelid = format('public.%I', v_tbl)::regclass
          AND c.contype = 'f'
          AND c.confrelid = 'public.clubs'::regclass
          AND a.attname = 'club_id'
      ) INTO v_has_fk;

      IF NOT v_has_fk THEN
        EXECUTE format(
          'UPDATE public.%I x SET club_id = $1 WHERE x.club_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.clubs c WHERE c.id = x.club_id)',
          v_tbl
        ) USING v_default_club_id;
        EXECUTE format(
          'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (club_id) REFERENCES public.clubs(id) ON DELETE CASCADE',
          v_tbl, v_tbl || '_club_id_fkey'
        );
      END IF;
    END IF;

    EXECUTE format('UPDATE public.%I SET club_id = $1 WHERE club_id IS NULL', v_tbl) USING v_default_club_id;
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN club_id SET NOT NULL', v_tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I(club_id)', 'idx_' || v_tbl || '_club_id', v_tbl);
  END LOOP;

  -- Completar también el esquema hytek.* si existe
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = 'meets') THEN
    UPDATE hytek.meets m
    SET club_id = v_default_club_id
    WHERE NOT EXISTS (SELECT 1 FROM public.clubs c WHERE c.id = m.club_id);

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conrelid = 'hytek.meets'::regclass AND conname = 'hytek_meets_club_id_fkey'
    ) THEN
      ALTER TABLE hytek.meets
        ADD CONSTRAINT hytek_meets_club_id_fkey FOREIGN KEY (club_id) REFERENCES public.clubs(id) ON DELETE CASCADE;
    END IF;

    FOREACH v_tbl IN ARRAY ARRAY['meet_events', 'meet_entries', 'relay_entries', 'relay_swimmers'] LOOP
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = v_tbl) THEN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns WHERE table_schema = 'hytek' AND table_name = v_tbl AND column_name = 'club_id'
        ) THEN
          EXECUTE format('ALTER TABLE hytek.%I ADD COLUMN club_id uuid REFERENCES public.clubs(id) ON DELETE CASCADE', v_tbl);
        END IF;

        IF v_tbl = 'relay_swimmers' THEN
          UPDATE hytek.relay_swimmers rs SET club_id = re.club_id
          FROM hytek.relay_entries re WHERE rs.club_id IS NULL AND rs.relay_entry_id = re.id;
        ELSE
          EXECUTE format(
            'UPDATE hytek.%I x SET club_id = m.club_id FROM hytek.meets m WHERE x.club_id IS NULL AND x.meet_id = m.id',
            v_tbl
          );
        END IF;

        EXECUTE format('UPDATE hytek.%I SET club_id = $1 WHERE club_id IS NULL', v_tbl) USING v_default_club_id;
        EXECUTE format('ALTER TABLE hytek.%I ALTER COLUMN club_id SET NOT NULL', v_tbl);
        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON hytek.%I(club_id)', 'idx_hytek_' || v_tbl || '_club_id', v_tbl);
      END IF;
    END LOOP;
  END IF;
END $$;

-- ============================================================================
-- 4. ACTIVAR RLS EN TODAS LAS TABLAS Y CREAR POLÍTICAS SELECT/INSERT/UPDATE/DELETE
-- ============================================================================
DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE schemaname IN ('public', 'hytek')
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', v_rec.schemaname, v_rec.tablename);
  END LOOP;
END $$;

-- 4.1 Tabla `clubs`: acceso por pertenencia (get_user_club_ids) + excepción superadmin
DO $$ DECLARE pol record; BEGIN
  FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'clubs' LOOP
    EXECUTE format('DROP POLICY %I ON public.clubs', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "clubs_demo_read" ON public.clubs
  FOR SELECT TO anon, authenticated
  USING (id = '00000000-0000-0000-0000-00000000de00'::uuid);

CREATE POLICY "clubs_select_member_or_superadmin" ON public.clubs
  FOR SELECT TO authenticated
  USING (id IN (SELECT public.get_user_club_ids()) OR public.is_superadmin());

CREATE POLICY "clubs_insert_superadmin_only" ON public.clubs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_superadmin());

CREATE POLICY "clubs_update_admin_or_superadmin" ON public.clubs
  FOR UPDATE TO authenticated
  USING (
    public.is_superadmin()
    OR (
      id IN (SELECT public.get_user_club_ids())
      AND public.get_user_role() = 'club_admin'
      AND public.is_club_active()
    )
  )
  WITH CHECK (
    public.is_superadmin()
    OR (
      id IN (SELECT public.get_user_club_ids())
      AND public.get_user_role() = 'club_admin'
    )
  );

CREATE POLICY "clubs_delete_superadmin_only" ON public.clubs
  FOR DELETE TO authenticated
  USING (public.is_superadmin());

-- 4.2 Tablas de negocio con club_id NOT NULL en `public`
DO $$
DECLARE
  v_tbl text;
  v_has_table boolean;
  pol record;
  v_tables_with_club_id text[] := ARRAY[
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
    'athlete_club_history',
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
  v_coach_assistant_write_tables text[] := ARRAY[
    'training_attendance',
    'meets',
    'events',
    'meet_entries',
    'relay_entries',
    'entry_assistant_drafts',
    'club_meets'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables_with_club_id LOOP
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) INTO v_has_table;

    IF NOT v_has_table THEN
      CONTINUE;
    END IF;

    EXECUTE format('DROP TRIGGER IF EXISTS trg_assign_tenant_club_id ON public.%I', v_tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_assign_tenant_club_id BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.assign_tenant_club_id()',
      v_tbl
    );

    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = v_tbl LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, v_tbl);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY "demo_readonly_select" ON public.%I FOR SELECT TO anon, authenticated USING (club_id = ''00000000-0000-0000-0000-00000000de00''::uuid)',
      v_tbl
    );

    EXECUTE format(
      'CREATE POLICY "rls_club_select" ON public.%I FOR SELECT TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active()))',
      v_tbl
    );

    IF v_tbl = ANY(v_coach_assistant_write_tables) THEN
      EXECUTE format(
        'CREATE POLICY "rls_club_insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'', ''assistant'')))',
        v_tbl
      );
      EXECUTE format(
        'CREATE POLICY "rls_club_update" ON public.%I FOR UPDATE TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'', ''assistant''))) WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'', ''assistant'')))',
        v_tbl
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY "rls_club_insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = ''club_admin''))',
        v_tbl
      );
      EXECUTE format(
        'CREATE POLICY "rls_club_update" ON public.%I FOR UPDATE TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = ''club_admin'')) WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = ''club_admin''))',
        v_tbl
      );
    END IF;

    EXECUTE format(
      'CREATE POLICY "rls_club_delete" ON public.%I FOR DELETE TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = ''club_admin''))',
      v_tbl
    );
  END LOOP;
END $$;

-- 4.3 Políticas explícitas para esquema `hytek.*`
DO $$
DECLARE
  v_tbl text;
  pol record;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['meets', 'meet_events', 'meet_entries', 'relay_entries', 'relay_swimmers'] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = v_tbl) THEN
      CONTINUE;
    END IF;

    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'hytek' AND tablename = v_tbl LOOP
      EXECUTE format('DROP POLICY %I ON hytek.%I', pol.policyname, v_tbl);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY "hytek_rls_select" ON hytek.%I FOR SELECT TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active()))',
      v_tbl
    );
    EXECUTE format(
      'CREATE POLICY "hytek_rls_insert" ON hytek.%I FOR INSERT TO authenticated WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'', ''assistant'')))',
      v_tbl
    );
    EXECUTE format(
      'CREATE POLICY "hytek_rls_update" ON hytek.%I FOR UPDATE TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'', ''assistant''))) WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'', ''assistant'')))',
      v_tbl
    );
    EXECUTE format(
      'CREATE POLICY "hytek_rls_delete" ON hytek.%I FOR DELETE TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = ''club_admin''))',
      v_tbl
    );
  END LOOP;
END $$;

-- 4.4 Tabla `entity_mappings` (soporta registros globales is_global = true o por club_id)
DO $$ DECLARE pol record; BEGIN
  FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'entity_mappings' LOOP
    EXECUTE format('DROP POLICY %I ON public.entity_mappings', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "entity_mappings_select" ON public.entity_mappings
  FOR SELECT TO authenticated
  USING (
    public.is_superadmin()
    OR is_global = true
    OR club_id IN (SELECT public.get_user_club_ids())
  );

CREATE POLICY "entity_mappings_insert" ON public.entity_mappings
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_superadmin()
    OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = 'club_admin')
  );

CREATE POLICY "entity_mappings_update" ON public.entity_mappings
  FOR UPDATE TO authenticated
  USING (
    public.is_superadmin()
    OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = 'club_admin')
  )
  WITH CHECK (
    public.is_superadmin()
    OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = 'club_admin')
  );

CREATE POLICY "entity_mappings_delete" ON public.entity_mappings
  FOR DELETE TO authenticated
  USING (
    public.is_superadmin()
    OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() = 'club_admin')
  );
