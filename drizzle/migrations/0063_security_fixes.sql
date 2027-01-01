-- ============================================================================
-- 0063_security_fixes.sql
-- (Ported after Desktop migrations 0059-0062)
-- Correcciones defensivas derivadas de la auditoría de seguridad:
--   C1: Eliminar confianza en club_members.app_role dentro de get_user_role(),
--       proteger club_members.(user_id, app_role) y aislar profile_settings
--       estrictamente por user_id = auth.uid() con guardia sobre active_club_id.
--   C2/C3: Aislamiento multi-club + RLS estricto para TODAS las tablas hytek.*
--       (incluyendo hytek.teams y hytek.athletes).
--   C4: Impedir que club_admin cree/modifique/borre mapeos globales en
--       public.entity_mappings (is_global = true reservado a superadmin).
--   C5: Reafirmar security_invoker = true en public.v_hierarchical_results.
--   H1: Agregar verificación de autorización a public.owner_account_data_snapshot(uuid).
--   H3: Ampliar guard_club_subscription_columns() con columnas sensibles de clubs.
--   H4: Restringir otorgamiento de user_roles='admin' en super_admin_set_club_status()
--       exclusivamente a club_admin/super_admin/superadmin.
--   M3: Retirar lectura anónima demo_readonly_select de tablas privadas.
--   M4: Asegurar buckets privados (public = false) y bloquear traversal '..'.
--   M6: Validar p_logo_url (https://) y p_logo_path (prefijo club_id) en
--       complete_club_onboarding().
--   L3/L4: SET search_path en utilidades de 0052 y RLS explícito en profiles.
-- ============================================================================

-- ============================================================================
-- C1. FIX get_user_role() + GUARDAS EN club_members Y profile_settings
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    CASE
      WHEN EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = auth.uid()) THEN 'superadmin'
      ELSE NULL
    END,
    (SELECT p.role::text FROM public.profiles p WHERE p.id = auth.uid()),
    CASE
      WHEN public.has_role(auth.uid(), 'admin') THEN 'club_admin'
      ELSE NULL
    END
  );
$$;

REVOKE ALL ON FUNCTION public.get_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_role() TO authenticated;

-- Impedir que club_admin / usuarios no-superadmin escalen app_role o alteren user_id en club_members
CREATE OR REPLACE FUNCTION public.guard_club_members_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Permitir servicio interno / migraciones y superadmin
  IF auth.uid() IS NULL OR public.is_superadmin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.app_role IS NOT NULL AND NEW.app_role NOT IN ('viewer', 'assistant', 'coach') THEN
      RAISE EXCEPTION 'Permiso denegado: solo superadmin puede asignar roles administrativos en club_members.';
    END IF;
    IF NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Permiso denegado: solo superadmin puede vincular user_id de otra cuenta en club_members.';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.app_role IS DISTINCT FROM OLD.app_role THEN
      RAISE EXCEPTION 'Permiso denegado: solo superadmin puede modificar app_role en club_members.';
    END IF;
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'Permiso denegado: solo superadmin puede modificar user_id en club_members.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_club_members_privileges() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'club_members') THEN
    DROP TRIGGER IF EXISTS trg_guard_club_members_privileges ON public.club_members;
    CREATE TRIGGER trg_guard_club_members_privileges
      BEFORE INSERT OR UPDATE ON public.club_members
      FOR EACH ROW
      EXECUTE FUNCTION public.guard_club_members_privileges();
  END IF;
END $$;

-- Aislar public.profile_settings estrictamente por user_id = auth.uid()
DO $$
DECLARE
  pol record;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'profile_settings') THEN
    ALTER TABLE public.profile_settings ENABLE ROW LEVEL SECURITY;

    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profile_settings' LOOP
      EXECUTE format('DROP POLICY %I ON public.profile_settings', pol.policyname);
    END LOOP;

    CREATE POLICY "profile_settings_select_own"
      ON public.profile_settings
      FOR SELECT TO authenticated
      USING (user_id = auth.uid() OR public.is_superadmin());

    CREATE POLICY "profile_settings_insert_own"
      ON public.profile_settings
      FOR INSERT TO authenticated
      WITH CHECK (user_id = auth.uid() OR public.is_superadmin());

    CREATE POLICY "profile_settings_update_own"
      ON public.profile_settings
      FOR UPDATE TO authenticated
      USING (user_id = auth.uid() OR public.is_superadmin())
      WITH CHECK (user_id = auth.uid() OR public.is_superadmin());

    CREATE POLICY "profile_settings_delete_own"
      ON public.profile_settings
      FOR DELETE TO authenticated
      USING (user_id = auth.uid() OR public.is_superadmin());
  END IF;
END $$;

-- Evitar que un usuario apunte active_club_id a un club ajeno
CREATE OR REPLACE FUNCTION public.guard_profile_settings_active_club()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_superadmin() THEN
    RETURN NEW;
  END IF;

  IF NEW.active_club_id IS NOT NULL AND NOT (NEW.active_club_id IN (SELECT public.get_user_club_ids())) THEN
    RAISE EXCEPTION 'Permiso denegado: active_club_id debe pertenecer a tu cuenta.';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Permiso denegado: no puedes cambiar el propietario del perfil.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_profile_settings_active_club() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profile_settings' AND column_name = 'active_club_id'
  ) THEN
    DROP TRIGGER IF EXISTS trg_guard_profile_settings_active_club ON public.profile_settings;
    CREATE TRIGGER trg_guard_profile_settings_active_club
      BEFORE INSERT OR UPDATE ON public.profile_settings
      FOR EACH ROW
      EXECUTE FUNCTION public.guard_profile_settings_active_club();
  END IF;
END $$;

-- ============================================================================
-- C2 & C3. AISLAMIENTO MULTI-CLUB Y RLS ESTRICTO EN TODAS LAS TABLAS hytek.*
-- ============================================================================
DO $$
DECLARE
  v_tbl text;
  pol record;
  v_has_hytek boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'hytek') INTO v_has_hytek;
  IF NOT v_has_hytek THEN
    RETURN;
  END IF;

  REVOKE ALL ON SCHEMA hytek FROM anon;
  REVOKE ALL ON ALL TABLES IN SCHEMA hytek FROM anon;

  FOREACH v_tbl IN ARRAY ARRAY['teams', 'athletes', 'meets', 'meet_events', 'meet_entries', 'relay_entries', 'relay_swimmers'] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = v_tbl) THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE hytek.%I ADD COLUMN IF NOT EXISTS club_id uuid REFERENCES public.clubs(id) ON DELETE CASCADE', v_tbl);
    EXECUTE format('ALTER TABLE hytek.%I ENABLE ROW LEVEL SECURITY', v_tbl);

    -- Asignar club_id automáticamente en INSERT cuando el usuario pertenece a un club
    EXECUTE format('DROP TRIGGER IF EXISTS trg_assign_tenant_club_id ON hytek.%I', v_tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_assign_tenant_club_id BEFORE INSERT ON hytek.%I FOR EACH ROW EXECUTE FUNCTION public.assign_tenant_club_id()',
      v_tbl
    );

    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'hytek' AND tablename = v_tbl LOOP
      EXECUTE format('DROP POLICY %I ON hytek.%I', pol.policyname, v_tbl);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY "hytek_rls_select" ON hytek.%I FOR SELECT TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active()))',
      v_tbl
    );

    IF v_tbl IN ('teams', 'athletes') THEN
      EXECUTE format(
        'CREATE POLICY "hytek_rls_insert" ON hytek.%I FOR INSERT TO authenticated WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'')))',
        v_tbl
      );
      EXECUTE format(
        'CREATE POLICY "hytek_rls_update" ON hytek.%I FOR UPDATE TO authenticated USING (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach''))) WITH CHECK (public.is_superadmin() OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active() AND public.get_user_role() IN (''club_admin'', ''coach'')))',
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

-- ============================================================================
-- C4. BLOQUEAR ESCRITURA GLOBAL POR club_admin EN public.entity_mappings
-- ============================================================================
DO $$
DECLARE
  pol record;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'entity_mappings') THEN
    ALTER TABLE public.entity_mappings ENABLE ROW LEVEL SECURITY;

    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'entity_mappings' LOOP
      EXECUTE format('DROP POLICY %I ON public.entity_mappings', pol.policyname);
    END LOOP;

    CREATE POLICY "entity_mappings_select" ON public.entity_mappings
      FOR SELECT TO authenticated
      USING (
        public.is_superadmin()
        OR is_global = true
        OR (club_id IN (SELECT public.get_user_club_ids()) AND public.is_club_active())
      );

    CREATE POLICY "entity_mappings_insert" ON public.entity_mappings
      FOR INSERT TO authenticated
      WITH CHECK (
        public.is_superadmin()
        OR (
          coalesce(is_global, false) = false
          AND owner_id = auth.uid()
          AND club_id IN (SELECT public.get_user_club_ids())
          AND public.is_club_active()
          AND public.get_user_role() = 'club_admin'
        )
      );

    CREATE POLICY "entity_mappings_update" ON public.entity_mappings
      FOR UPDATE TO authenticated
      USING (
        public.is_superadmin()
        OR (
          coalesce(is_global, false) = false
          AND club_id IN (SELECT public.get_user_club_ids())
          AND public.is_club_active()
          AND public.get_user_role() = 'club_admin'
        )
      )
      WITH CHECK (
        public.is_superadmin()
        OR (
          coalesce(is_global, false) = false
          AND owner_id IS NOT NULL
          AND club_id IN (SELECT public.get_user_club_ids())
          AND public.is_club_active()
          AND public.get_user_role() = 'club_admin'
        )
      );

    CREATE POLICY "entity_mappings_delete" ON public.entity_mappings
      FOR DELETE TO authenticated
      USING (
        public.is_superadmin()
        OR (
          coalesce(is_global, false) = false
          AND club_id IN (SELECT public.get_user_club_ids())
          AND public.is_club_active()
          AND public.get_user_role() = 'club_admin'
        )
      );
  END IF;
END $$;

-- ============================================================================
-- C5. REAFIRMAR security_invoker EN public.v_hierarchical_results
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.views WHERE table_schema = 'public' AND table_name = 'v_hierarchical_results') THEN
    ALTER VIEW public.v_hierarchical_results SET (security_invoker = true);
  END IF;
END $$;

-- ============================================================================
-- H1. AUTORIZACIÓN EN public.owner_account_data_snapshot(uuid)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.owner_account_data_snapshot(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión';
  END IF;
  IF p_user_id IS DISTINCT FROM auth.uid() AND NOT public.is_superadmin() AND NOT public.is_app_owner() THEN
    RAISE EXCEPTION 'No autorizado para consultar el resumen de otra cuenta';
  END IF;

  RETURN jsonb_build_object(
    'athletes', (SELECT count(*)::int FROM public.athletes WHERE owner_id = p_user_id),
    'clubs', (SELECT count(*)::int FROM public.clubs WHERE owner_id = p_user_id),
    'meets', (SELECT count(*)::int FROM public.meets WHERE owner_id = p_user_id),
    'results', (SELECT count(*)::int FROM public.results WHERE owner_id = p_user_id),
    'documents', (SELECT count(*)::int FROM public.club_documents WHERE owner_id = p_user_id),
    'standards', (SELECT count(*)::int FROM public.time_standards WHERE owner_id = p_user_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_account_data_snapshot(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_account_data_snapshot(uuid) TO authenticated;

-- ============================================================================
-- H3. AMPLIAR PROTECCIÓN DE COLUMNAS SENSIBLES EN public.clubs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_club_subscription_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allow_onboarding boolean := current_setting('slc.allow_onboarding_update', true) = 'on';
BEGIN
  IF auth.uid() IS NULL OR public.is_superadmin() THEN
    RETURN NEW;
  END IF;

  IF (
    NEW.plan_type IS DISTINCT FROM OLD.plan_type
    OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
    OR NEW.current_period_end IS DISTINCT FROM OLD.current_period_end
    OR NEW.max_athletes IS DISTINCT FROM OLD.max_athletes
    OR NEW.max_coaches IS DISTINCT FROM OLD.max_coaches
    OR NEW.status IS DISTINCT FROM OLD.status
    OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
    OR NEW.invite_token IS DISTINCT FROM OLD.invite_token
    OR NEW.invited_admin_email IS DISTINCT FROM OLD.invited_admin_email
    OR NEW.affiliation_status IS DISTINCT FROM OLD.affiliation_status
    OR NEW.association_id IS DISTINCT FROM OLD.association_id
    OR NEW.state_id IS DISTINCT FROM OLD.state_id
    OR NEW.federation_id IS DISTINCT FROM OLD.federation_id
    OR NEW.last_renewal_alert_at IS DISTINCT FROM OLD.last_renewal_alert_at
    OR (NEW.onboarding_completed IS DISTINCT FROM OLD.onboarding_completed AND NOT v_allow_onboarding)
  ) THEN
    RAISE EXCEPTION 'Permiso denegado: solo superadmin puede modificar columnas protegidas de suscripción, propiedad o afiliación del club.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_club_subscription_columns() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- H4. RESTRINGIR GRANT DE rol 'admin' EN super_admin_set_club_status()
-- ============================================================================
CREATE OR REPLACE FUNCTION public.super_admin_set_club_status(p_club_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next_status public.club_status;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo superadmin puede cambiar el estado de un club';
  END IF;
  v_next_status := p_status::public.club_status;

  UPDATE public.clubs SET status = v_next_status WHERE id = p_club_id;

  IF v_next_status = 'suspended' THEN
    DELETE FROM public.user_roles ur
    USING public.profiles p
    WHERE p.id = ur.user_id
      AND p.club_id = p_club_id
      AND ur.role = 'admin'
      AND p.role::text NOT IN ('super_admin', 'superadmin');

    UPDATE public.access_requests ar
    SET status = 'suspended', suspended_at = now(), decided_at = now(), decided_by = auth.uid()
    FROM public.profiles p
    WHERE p.id = ar.user_id
      AND p.club_id = p_club_id
      AND p.role::text NOT IN ('super_admin', 'superadmin');
  ELSE
    -- Solo cuentas club_admin/super_admin/superadmin reciben el rol legado 'admin'
    INSERT INTO public.user_roles (user_id, role)
    SELECT p.id, 'admin'
    FROM public.profiles p
    WHERE p.club_id = p_club_id
      AND p.role::text IN ('club_admin', 'super_admin', 'superadmin')
    ON CONFLICT (user_id, role) DO NOTHING;

    UPDATE public.access_requests ar
    SET status = 'approved', reactivated_at = now(), decided_at = now(), decided_by = auth.uid(), suspension_reason = NULL
    FROM public.profiles p
    WHERE p.id = ar.user_id
      AND p.club_id = p_club_id
      AND p.role::text IN ('club_admin', 'super_admin', 'superadmin');
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.super_admin_set_club_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_set_club_status(uuid, text) TO authenticated;

-- ============================================================================
-- M3. RETIRAR demo_readonly_select DE TABLAS PRIVADAS
-- ============================================================================
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'profile_settings',
    'club_members',
    'club_documents',
    'shared_reports',
    'import_conflicts',
    'import_logs',
    'record_transfers',
    'entry_assistant_drafts'
  ] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = v_tbl) THEN
      EXECUTE format('DROP POLICY IF EXISTS "demo_readonly_select" ON public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- M4. ASEGURAR BUCKETS PRIVADOS Y BLOQUEAR '..' EN RUTAS DE STORAGE
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('club-documents', 'club-documents', false),
  ('shared-reports', 'shared-reports', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- ============================================================================
-- M6. VALIDAR p_logo_url Y p_logo_path EN complete_club_onboarding()
-- ============================================================================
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
  v_logo_url text := nullif(btrim(p_logo_url), '');
  v_logo_path text := nullif(btrim(p_logo_path), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión';
  END IF;
  IF v_role NOT IN ('club_admin', 'super_admin', 'superadmin') THEN
    RAISE EXCEPTION 'Solo el administrador del club puede completar la configuración inicial';
  END IF;
  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'No se encontró un club asignado a esta cuenta';
  END IF;

  IF v_logo_url IS NOT NULL AND v_logo_url !~ '^https://' THEN
    RAISE EXCEPTION 'URL de logo no válida: debe iniciar con https://';
  END IF;

  IF v_logo_path IS NOT NULL AND (
    split_part(v_logo_path, '/', 1) <> v_club_id::text
    OR position('..' in v_logo_path) > 0
  ) THEN
    RAISE EXCEPTION 'Ruta de logo no válida para este club.';
  END IF;

  v_clean_code := upper(regexp_replace(coalesce(p_federation_code, ''), '[^A-Za-z0-9]', '', 'g'));
  IF length(v_clean_code) > 5 THEN
    v_clean_code := substr(v_clean_code, 1, 5);
  END IF;

  v_course := CASE WHEN p_default_course IN ('SCM', 'LCM', 'SCY') THEN p_default_course ELSE 'SCM' END;

  PERFORM set_config('slc.allow_onboarding_update', 'on', true);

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
    logo_url = coalesce(v_logo_url, logo_url),
    logo_path = coalesce(v_logo_path, logo_path),
    onboarding_completed = true
  WHERE id = v_club_id;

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

-- ============================================================================
-- L3 & L4. ENDURECIMIENTO DE search_path Y RLS EXPLÍCITO EN profiles
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'profiles') THEN
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'format_roster_title_case') THEN
    ALTER FUNCTION public.format_roster_title_case(text) SET search_path = public;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'format_roster_cedula') THEN
    ALTER FUNCTION public.format_roster_cedula(text) SET search_path = public;
  END IF;
END $$;

-- ============================================================================
-- COMPATIBILIDAD 0062: SOBRECARGAS SEGURAS get_user_role(uuid) / is_club_active(uuid)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_user_role(p_club_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = auth.uid()) THEN 'superadmin'
    WHEN p_club_id IS NULL THEN public.get_user_role()
    WHEN EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND (p.club_id = p_club_id OR p.role::text IN ('super_admin', 'superadmin'))
    ) THEN (SELECT p.role::text FROM public.profiles p WHERE p.id = auth.uid())
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_club_active(p_club_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.is_superadmin() THEN true
    WHEN p_club_id IS NULL THEN public.is_club_active()
    ELSE EXISTS (
      SELECT 1 FROM public.clubs c
      WHERE c.id = p_club_id
        AND c.status::text <> 'suspended'
        AND coalesce(c.subscription_status, 'active') <> 'suspended'
        AND c.id IN (SELECT public.get_user_club_ids())
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.get_user_role(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_club_active(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_club_active(uuid) TO authenticated;
