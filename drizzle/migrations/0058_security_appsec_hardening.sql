-- 0058_security_appsec_hardening.sql
-- Capa 1 de Auditoría AppSec:
-- 1. Vistas con security_invoker = true (evita bypass de RLS en v_hierarchical_results)
-- 2. Inmutabilidad estricta del club Demo (00000000-0000-0000-0000-00000000de00) ante escrituras
-- 3. Catálogos federativos (federations, states, associations) restringidos en escritura a superadmin
-- 4. Storage buckets privados ('club-documents', 'shared-reports') y políticas por get_user_club_ids()
-- 5. Actualización de resolve_import_conflict y ranking_board al aislamiento Multi-Club + SET search_path = public

-- ============================================================================
-- 1. VISTA v_hierarchical_results EN MODO security_invoker (RESPETA RLS)
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.views
    WHERE table_schema = 'public' AND table_name = 'v_hierarchical_results'
  ) THEN
    EXECUTE 'ALTER VIEW public.v_hierarchical_results SET (security_invoker = true)';
  END IF;
END $$;

-- ============================================================================
-- 2. INMUTABILIDAD ESTRICTA DEL CLUB DEMO (CERO ESCRITURAS DESDE /demo O CLIENTES)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_demo_club_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_demo_id constant uuid := '00000000-0000-0000-0000-00000000de00'::uuid;
  v_target_club uuid;
BEGIN
  -- Permitir únicamente migraciones/service_role (auth.uid() IS NULL) o superadmin explícito
  IF auth.uid() IS NULL OR public.is_superadmin() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_TABLE_NAME = 'clubs' THEN
    v_target_club := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  ELSE
    v_target_club := CASE WHEN TG_OP = 'DELETE' THEN OLD.club_id ELSE NEW.club_id END;
  END IF;

  IF v_target_club = v_demo_id THEN
    RAISE EXCEPTION 'El entorno Demo es de solo lectura y no admite escrituras en base de datos.';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_demo_club_immutable() FROM PUBLIC, anon;

DO $$
DECLARE
  v_tbl text;
  v_demo_tables text[] := ARRAY[
    'clubs',
    'athletes',
    'meets',
    'events',
    'results',
    'splits',
    'training_attendance',
    'meet_entries',
    'relay_entries',
    'club_members',
    'club_documents',
    'club_brands'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_demo_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) THEN
      CONTINUE;
    END IF;

    EXECUTE format('DROP TRIGGER IF EXISTS trg_guard_demo_club_immutable ON public.%I', v_tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_guard_demo_club_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_demo_club_immutable()',
      v_tbl
    );

    -- Políticas RESTRICTIVE adicionales en escritura sobre demo_club_id
    EXECUTE format('DROP POLICY IF EXISTS "demo_block_insert" ON public.%I', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS "demo_block_update" ON public.%I', v_tbl);
    EXECUTE format('DROP POLICY IF EXISTS "demo_block_delete" ON public.%I', v_tbl);

    IF v_tbl = 'clubs' THEN
      EXECUTE 'CREATE POLICY "demo_block_insert" ON public.clubs AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (id <> ''00000000-0000-0000-0000-00000000de00''::uuid OR public.is_superadmin())';
      EXECUTE 'CREATE POLICY "demo_block_update" ON public.clubs AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (id <> ''00000000-0000-0000-0000-00000000de00''::uuid OR public.is_superadmin()) WITH CHECK (id <> ''00000000-0000-0000-0000-00000000de00''::uuid OR public.is_superadmin())';
      EXECUTE 'CREATE POLICY "demo_block_delete" ON public.clubs AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (id <> ''00000000-0000-0000-0000-00000000de00''::uuid OR public.is_superadmin())';
    ELSE
      EXECUTE format(
        'CREATE POLICY "demo_block_insert" ON public.%I AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (club_id <> ''00000000-0000-0000-0000-00000000de00''::uuid OR public.is_superadmin())',
        v_tbl
      );
      EXECUTE format(
        'CREATE POLICY "demo_block_update" ON public.%I AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (club_id <> ''00000000-0000-0000-0000-00000000de00''::uuid OR public.is_superadmin()) WITH CHECK (club_id <> ''00000000-0000-0000-0000-00000000de00''::uuid OR public.is_superadmin())',
        v_tbl
      );
      EXECUTE format(
        'CREATE POLICY "demo_block_delete" ON public.%I AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (club_id <> ''00000000-0000-0000-0000-00000000de00''::uuid OR public.is_superadmin())',
        v_tbl
      );
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 3. CATÁLOGOS FEDERATIVOS: LECTURA PÚBLICA, ESCRITURA SOLO SUPERADMIN
-- ============================================================================
DO $$
DECLARE
  v_cat text;
BEGIN
  FOREACH v_cat IN ARRAY ARRAY['federations', 'states', 'associations'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_cat
    ) THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_cat);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM anon', v_cat);

    EXECUTE format('DROP POLICY IF EXISTS "catalog_superadmin_insert" ON public.%I', v_cat);
    EXECUTE format('DROP POLICY IF EXISTS "catalog_superadmin_update" ON public.%I', v_cat);
    EXECUTE format('DROP POLICY IF EXISTS "catalog_superadmin_delete" ON public.%I', v_cat);

    EXECUTE format(
      'CREATE POLICY "catalog_superadmin_insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_superadmin())',
      v_cat
    );
    EXECUTE format(
      'CREATE POLICY "catalog_superadmin_update" ON public.%I FOR UPDATE TO authenticated USING (public.is_superadmin()) WITH CHECK (public.is_superadmin())',
      v_cat
    );
    EXECUTE format(
      'CREATE POLICY "catalog_superadmin_delete" ON public.%I FOR DELETE TO authenticated USING (public.is_superadmin())',
      v_cat
    );
  END LOOP;
END $$;

-- ============================================================================
-- 4. SUPABASE STORAGE: BUCKETS PRIVADOS + AISLAMIENTO POR get_user_club_ids()
-- ============================================================================
UPDATE storage.buckets
SET public = false
WHERE id IN ('club-documents', 'shared-reports')
  AND public = true;

DROP POLICY IF EXISTS "private club files" ON storage.objects;
DROP POLICY IF EXISTS "private club files select" ON storage.objects;
DROP POLICY IF EXISTS "private club files write" ON storage.objects;
DROP POLICY IF EXISTS "private club files update" ON storage.objects;
DROP POLICY IF EXISTS "private club files delete" ON storage.objects;

CREATE POLICY "private club files select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'club-documents'
    AND (
      public.is_superadmin()
      OR (
        public.is_club_active()
        AND split_part(storage.objects.name, '/', 1) IN (
          SELECT cid::text FROM public.get_user_club_ids() AS cid
        )
        AND public.get_user_role() IN ('club_admin', 'coach', 'assistant', 'viewer')
      )
    )
  );

CREATE POLICY "private club files write" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'club-documents'
    AND (
      public.is_superadmin()
      OR (
        public.is_club_active()
        AND split_part(storage.objects.name, '/', 1) IN (
          SELECT cid::text FROM public.get_user_club_ids() AS cid
        )
        AND public.get_user_role() = 'club_admin'
      )
    )
  );

CREATE POLICY "private club files update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'club-documents'
    AND (
      public.is_superadmin()
      OR (
        public.is_club_active()
        AND split_part(storage.objects.name, '/', 1) IN (
          SELECT cid::text FROM public.get_user_club_ids() AS cid
        )
        AND public.get_user_role() = 'club_admin'
      )
    )
  )
  WITH CHECK (
    bucket_id = 'club-documents'
    AND (
      public.is_superadmin()
      OR (
        public.is_club_active()
        AND split_part(storage.objects.name, '/', 1) IN (
          SELECT cid::text FROM public.get_user_club_ids() AS cid
        )
        AND public.get_user_role() = 'club_admin'
      )
    )
  );

CREATE POLICY "private club files delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'club-documents'
    AND (
      public.is_superadmin()
      OR (
        public.is_club_active()
        AND split_part(storage.objects.name, '/', 1) IN (
          SELECT cid::text FROM public.get_user_club_ids() AS cid
        )
        AND public.get_user_role() = 'club_admin'
      )
    )
  );

-- Shared reports: carpeta `<owner_id>/<club_id>/<id>.pdf` protegida por club_id + rol
DROP POLICY IF EXISTS "owner report file insert" ON storage.objects;
DROP POLICY IF EXISTS "owner report file read" ON storage.objects;
DROP POLICY IF EXISTS "owner report file delete" ON storage.objects;

CREATE POLICY "owner report file insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'shared-reports'
    AND (
      public.is_superadmin()
      OR (
        public.is_club_active()
        AND (storage.foldername(objects.name))[1] = auth.uid()::text
        AND (storage.foldername(objects.name))[2] IN (
          SELECT cid::text FROM public.get_user_club_ids() AS cid
        )
        AND public.get_user_role() = 'club_admin'
      )
    )
  );

CREATE POLICY "owner report file read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'shared-reports'
    AND (
      public.is_superadmin()
      OR (
        public.is_club_active()
        AND (storage.foldername(objects.name))[2] IN (
          SELECT cid::text FROM public.get_user_club_ids() AS cid
        )
      )
    )
  );

CREATE POLICY "owner report file delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'shared-reports'
    AND (
      public.is_superadmin()
      OR (
        public.is_club_active()
        AND (storage.foldername(objects.name))[2] IN (
          SELECT cid::text FROM public.get_user_club_ids() AS cid
        )
        AND public.get_user_role() = 'club_admin'
      )
    )
  );

-- ============================================================================
-- 5. ACTUALIZAR resolve_import_conflict() AL AISLAMIENTO MULTI-CLUB
-- ============================================================================
CREATE OR REPLACE FUNCTION public.resolve_import_conflict(
  p_conflict_id uuid,
  p_action text,
  p_association_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_conf public.import_conflicts;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para resolver conflictos.';
  END IF;

  SELECT * INTO v_conf
  FROM public.import_conflicts
  WHERE id = p_conflict_id
    AND (
      public.is_superadmin()
      OR (
        club_id IN (SELECT public.get_user_club_ids())
        AND public.get_user_role() = 'club_admin'
        AND public.is_club_active()
      )
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conflicto no encontrado o sin permisos para este club.';
  END IF;

  IF v_conf.conflict_type = 'birth_date_mismatch' THEN
    IF p_action = 'use_incoming' AND v_conf.athlete_id IS NOT NULL AND v_conf.incoming_value IS NOT NULL THEN
      UPDATE public.athletes
      SET birth_date = v_conf.incoming_value::date
      WHERE id = v_conf.athlete_id
        AND (club_id IN (SELECT public.get_user_club_ids()) OR public.is_superadmin());

      UPDATE public.import_conflicts
      SET status = 'resolved_use_incoming', resolved_at = now()
      WHERE id = p_conflict_id;
    ELSE
      UPDATE public.import_conflicts
      SET status = 'resolved_keep_existing', resolved_at = now()
      WHERE id = p_conflict_id;
    END IF;
  ELSIF v_conf.conflict_type = 'pending_club_assignment' THEN
    IF v_conf.club_id IS NOT NULL AND p_association_id IS NOT NULL THEN
      UPDATE public.clubs
      SET association_id = p_association_id, affiliation_status = 'afiliado'
      WHERE id = v_conf.club_id
        AND (id IN (SELECT public.get_user_club_ids()) OR public.is_superadmin());

      UPDATE public.import_conflicts
      SET status = 'resolved_club_assigned', resolved_at = now()
      WHERE id = p_conflict_id;
    ELSE
      UPDATE public.import_conflicts
      SET status = 'dismissed', resolved_at = now()
      WHERE id = p_conflict_id;
    END IF;
  ELSE
    UPDATE public.import_conflicts
    SET status = 'dismissed', resolved_at = now()
    WHERE id = p_conflict_id;
  END IF;

  RETURN jsonb_build_object('conflict_id', p_conflict_id, 'action', p_action, 'resolved', true);
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_import_conflict(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_import_conflict(uuid, text, uuid) TO authenticated;
