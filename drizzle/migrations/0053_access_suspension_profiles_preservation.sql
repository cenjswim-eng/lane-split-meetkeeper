-- 0053_access_suspension_profiles_preservation.sql
-- Control mensual de accesos, suspensión con preservación garantizada de datos
-- históricos por perfil, historial de auditoría y sincronización de cuentas creadas.

ALTER TABLE public.access_requests
  ADD COLUMN IF NOT EXISTS plan_name text NOT NULL DEFAULT 'Club',
  ADD COLUMN IF NOT EXISTS subscription_expires_at date NULL,
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS reactivated_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS suspension_reason text NULL,
  ADD COLUMN IF NOT EXISTS owner_notes text NULL;

CREATE TABLE IF NOT EXISTS public.access_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  access_request_id uuid REFERENCES public.access_requests(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  email text NOT NULL,
  action text NOT NULL CHECK (action IN ('approved','rejected','suspended','reactivated','renewed','synced','updated')),
  reason text,
  plan_name text,
  expires_at date,
  preserved_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  performed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_access_audit_log_user ON public.access_audit_log(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_audit_log_req ON public.access_audit_log(access_request_id, created_at DESC);

GRANT SELECT ON public.access_audit_log TO authenticated;
GRANT ALL ON public.access_audit_log TO service_role;
ALTER TABLE public.access_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "owner reads access audit log" ON public.access_audit_log;
CREATE POLICY "owner reads access audit log"
  ON public.access_audit_log
  FOR SELECT
  TO authenticated
  USING (public.is_app_owner());

-- Conteo en tiempo real de los registros privados que pertenecen a un perfil (owner_id),
-- demostrando que suspender no elimina ni altera atletas, clubes, competencias ni marcas.
CREATE OR REPLACE FUNCTION public.owner_account_data_snapshot(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'athletes', (SELECT count(*)::int FROM public.athletes WHERE owner_id = p_user_id),
    'clubs', (SELECT count(*)::int FROM public.clubs WHERE owner_id = p_user_id),
    'meets', (SELECT count(*)::int FROM public.meets WHERE owner_id = p_user_id),
    'results', (SELECT count(*)::int FROM public.results WHERE owner_id = p_user_id),
    'documents', (SELECT count(*)::int FROM public.club_documents WHERE owner_id = p_user_id),
    'standards', (SELECT count(*)::int FROM public.time_standards WHERE owner_id = p_user_id)
  );
$$;

REVOKE ALL ON FUNCTION public.owner_account_data_snapshot(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_account_data_snapshot(uuid) TO authenticated;

-- Sincroniza cualquier cuenta existente en auth.users / user_roles / profile_settings hacia access_requests
-- para que todos los perfiles creados puedan ser suspendidos o renovados desde Control de Accesos.
CREATE OR REPLACE FUNCTION public.owner_sync_profiles_to_access_requests()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted int := 0;
BEGIN
  IF NOT public.is_app_owner() THEN
    RAISE EXCEPTION 'Solo el dueño puede sincronizar perfiles';
  END IF;

  INSERT INTO public.access_requests (user_id, email, status, created_at, decided_at, decided_by)
  SELECT
    u.id,
    coalesce(u.email, 'sin-correo-' || u.id::text),
    CASE
      WHEN EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = u.id) THEN 'approved'
      WHEN public.has_role(u.id, 'admin') THEN 'approved'
      ELSE 'pending'
    END,
    coalesce(u.created_at, now()),
    CASE WHEN public.has_role(u.id, 'admin') THEN now() ELSE NULL END,
    CASE WHEN public.has_role(u.id, 'admin') THEN auth.uid() ELSE NULL END
  FROM auth.users u
  WHERE coalesce(u.email, '') <> ''
    AND NOT EXISTS (SELECT 1 FROM public.access_requests ar WHERE ar.user_id = u.id)
  ON CONFLICT (user_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.owner_sync_profiles_to_access_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_sync_profiles_to_access_requests() TO authenticated;

-- Lista enriquecida de todos los perfiles bajo control del dueño con sus datos conservados
CREATE OR REPLACE FUNCTION public.owner_list_managed_accounts()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  email text,
  status text,
  created_at timestamptz,
  decided_at timestamptz,
  plan_name text,
  subscription_expires_at date,
  suspended_at timestamptz,
  reactivated_at timestamptz,
  suspension_reason text,
  owner_notes text,
  display_name text,
  club_name text,
  club_code text,
  has_admin_role boolean,
  is_owner boolean,
  athletes_count int,
  clubs_count int,
  meets_count int,
  results_count int,
  documents_count int
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_app_owner() THEN
    RAISE EXCEPTION 'Solo el dueño puede consultar los perfiles gestionados';
  END IF;

  RETURN QUERY
  SELECT
    ar.id,
    ar.user_id,
    ar.email,
    ar.status,
    ar.created_at,
    ar.decided_at,
    coalesce(ar.plan_name, 'Club') AS plan_name,
    ar.subscription_expires_at,
    ar.suspended_at,
    ar.reactivated_at,
    ar.suspension_reason,
    ar.owner_notes,
    coalesce(nullif(btrim(ps.display_name), ''), '') AS display_name,
    coalesce(nullif(btrim(c.full_name), ''), nullif(btrim(c.name), ''), '') AS club_name,
    coalesce(nullif(btrim(c.team_code), ''), nullif(btrim(c.short_name), ''), '') AS club_code,
    public.has_role(ar.user_id, 'admin') AS has_admin_role,
    EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = ar.user_id) AS is_owner,
    (SELECT count(*)::int FROM public.athletes a WHERE a.owner_id = ar.user_id) AS athletes_count,
    (SELECT count(*)::int FROM public.clubs cl WHERE cl.owner_id = ar.user_id) AS clubs_count,
    (SELECT count(*)::int FROM public.meets m WHERE m.owner_id = ar.user_id) AS meets_count,
    (SELECT count(*)::int FROM public.results r WHERE r.owner_id = ar.user_id) AS results_count,
    (SELECT count(*)::int FROM public.club_documents d WHERE d.owner_id = ar.user_id) AS documents_count
  FROM public.access_requests ar
  LEFT JOIN public.profile_settings ps ON ps.user_id = ar.user_id
  LEFT JOIN LATERAL (
    SELECT cl.name, cl.full_name, cl.short_name, cl.team_code
    FROM public.clubs cl
    WHERE cl.owner_id = ar.user_id
    ORDER BY cl.created_at ASC
    LIMIT 1
  ) c ON true
  ORDER BY
    CASE ar.status
      WHEN 'pending' THEN 0
      WHEN 'approved' THEN 1
      WHEN 'suspended' THEN 2
      ELSE 3
    END,
    ar.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.owner_list_managed_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_list_managed_accounts() TO authenticated;

-- Gestión completa de estado de acceso + suscripción mensual + historial (preservando 100% de datos)
CREATE OR REPLACE FUNCTION public.manage_account_access(
  p_id uuid,
  p_action text,
  p_reason text DEFAULT NULL,
  p_plan_name text DEFAULT NULL,
  p_expires_at date DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.access_requests%ROWTYPE;
  v_snapshot jsonb;
  v_next_status text;
  v_audit_action text;
  v_next_expires date;
BEGIN
  IF NOT public.is_app_owner() THEN
    RAISE EXCEPTION 'Solo el dueño puede administrar el acceso de las cuentas';
  END IF;

  SELECT * INTO v_row FROM public.access_requests WHERE id = p_id FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Cuenta o solicitud no encontrada';
  END IF;

  IF p_action IN ('suspend', 'reject') AND EXISTS (SELECT 1 FROM public.app_owner WHERE user_id = v_row.user_id) THEN
    RAISE EXCEPTION 'No puedes suspender o rechazar al dueño principal';
  END IF;

  v_snapshot := public.owner_account_data_snapshot(v_row.user_id);

  IF p_action = 'suspend' THEN
    -- Quitar rol operativo sin borrar NINGÚN registro propiedad de v_row.user_id
    DELETE FROM public.user_roles WHERE user_id = v_row.user_id AND role = 'admin';
    v_next_status := 'suspended';
    v_audit_action := 'suspended';
    UPDATE public.access_requests
    SET
      status = 'suspended',
      decided_at = now(),
      decided_by = auth.uid(),
      suspended_at = now(),
      suspension_reason = coalesce(nullif(btrim(p_reason), ''), suspension_reason, 'Suscripción mensual pausada'),
      plan_name = coalesce(nullif(btrim(p_plan_name), ''), plan_name),
      subscription_expires_at = coalesce(p_expires_at, subscription_expires_at),
      owner_notes = coalesce(p_notes, owner_notes)
    WHERE id = p_id;

  ELSIF p_action IN ('reactivate', 'renew', 'approve') THEN
    -- Restaurar rol operativo: todas sus filas con owner_id = v_row.user_id reaparecen intactas
    INSERT INTO public.user_roles (user_id, role)
    VALUES (v_row.user_id, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING;

    v_next_status := 'approved';
    v_audit_action := CASE
      WHEN p_action = 'approve' THEN 'approved'
      WHEN v_row.status = 'suspended' THEN 'reactivated'
      ELSE 'renewed'
    END;

    v_next_expires := coalesce(
      p_expires_at,
      CASE
        WHEN p_action = 'renew' THEN
          (CASE
            WHEN v_row.subscription_expires_at IS NOT NULL AND v_row.subscription_expires_at >= CURRENT_DATE
              THEN v_row.subscription_expires_at
            ELSE CURRENT_DATE
          END + INTERVAL '1 month')::date
        ELSE v_row.subscription_expires_at
      END
    );

    UPDATE public.access_requests
    SET
      status = 'approved',
      decided_at = now(),
      decided_by = auth.uid(),
      reactivated_at = CASE WHEN v_row.status = 'suspended' THEN now() ELSE reactivated_at END,
      suspension_reason = NULL,
      plan_name = coalesce(nullif(btrim(p_plan_name), ''), plan_name),
      subscription_expires_at = v_next_expires,
      owner_notes = coalesce(p_notes, owner_notes)
    WHERE id = p_id;

  ELSIF p_action = 'reject' THEN
    DELETE FROM public.user_roles WHERE user_id = v_row.user_id AND role = 'admin';
    v_next_status := 'rejected';
    v_audit_action := 'rejected';
    UPDATE public.access_requests
    SET
      status = 'rejected',
      decided_at = now(),
      decided_by = auth.uid(),
      suspension_reason = nullif(btrim(p_reason), '')
    WHERE id = p_id;

  ELSIF p_action = 'update_meta' THEN
    v_next_status := v_row.status;
    v_audit_action := 'updated';
    UPDATE public.access_requests
    SET
      plan_name = coalesce(nullif(btrim(p_plan_name), ''), plan_name),
      subscription_expires_at = p_expires_at,
      owner_notes = coalesce(p_notes, owner_notes)
    WHERE id = p_id;

  ELSE
    RAISE EXCEPTION 'Acción no reconocida: %', p_action;
  END IF;

  INSERT INTO public.access_audit_log (
    access_request_id, user_id, email, action, reason, plan_name, expires_at, preserved_snapshot, performed_by
  )
  SELECT
    ar.id, ar.user_id, ar.email, v_audit_action,
    coalesce(nullif(btrim(p_reason), ''), ar.suspension_reason),
    ar.plan_name, ar.subscription_expires_at, v_snapshot, auth.uid()
  FROM public.access_requests ar
  WHERE ar.id = p_id;

  RETURN jsonb_build_object(
    'ok', true,
    'status', v_next_status,
    'action', v_audit_action,
    'preserved_snapshot', v_snapshot
  );
END;
$$;

REVOKE ALL ON FUNCTION public.manage_account_access(uuid, text, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_account_access(uuid, text, text, text, date, text) TO authenticated;

-- Mantener set_app_access_suspended retrocompatible delegando a manage_account_access
CREATE OR REPLACE FUNCTION public.set_app_access_suspended(p_id uuid, p_suspend boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_suspend THEN
    PERFORM public.manage_account_access(p_id, 'suspend', 'Suscripción mensual vencida / pausada');
  ELSE
    PERFORM public.manage_account_access(p_id, 'reactivate', NULL);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_app_access_suspended(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_app_access_suspended(uuid, boolean) TO authenticated;

-- Suspende en lote cuentas aprobadas cuya vigencia mensual ya venció
CREATE OR REPLACE FUNCTION public.suspend_expired_accounts()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec record;
  v_count int := 0;
BEGIN
  IF NOT public.is_app_owner() THEN
    RAISE EXCEPTION 'Solo el dueño puede suspender cuentas vencidas';
  END IF;

  FOR v_rec IN
    SELECT ar.id
    FROM public.access_requests ar
    WHERE ar.status = 'approved'
      AND ar.subscription_expires_at IS NOT NULL
      AND ar.subscription_expires_at < CURRENT_DATE
      AND NOT EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = ar.user_id)
  LOOP
    PERFORM public.manage_account_access(
      v_rec.id,
      'suspend',
      'Vencimiento de período mensual'
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.suspend_expired_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suspend_expired_accounts() TO authenticated;

-- Consulta segura del estado propio (incluso cuando la cuenta está suspendida y has_role = false)
CREATE OR REPLACE FUNCTION public.get_my_access_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req public.access_requests%ROWTYPE;
  v_email text;
  v_is_admin boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('authenticated', false, 'status', 'unauthenticated');
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  SELECT * INTO v_req FROM public.access_requests WHERE user_id = v_uid;
  v_is_admin := public.has_role(v_uid, 'admin');

  RETURN jsonb_build_object(
    'authenticated', true,
    'user_id', v_uid,
    'email', coalesce(v_req.email, v_email),
    'status', coalesce(v_req.status, CASE WHEN v_is_admin THEN 'approved' ELSE 'none' END),
    'has_admin_role', v_is_admin,
    'plan_name', coalesce(v_req.plan_name, 'Club'),
    'subscription_expires_at', v_req.subscription_expires_at,
    'suspended_at', v_req.suspended_at,
    'reactivated_at', v_req.reactivated_at,
    'suspension_reason', v_req.suspension_reason,
    'preserved_counts', public.owner_account_data_snapshot(v_uid)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_access_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_access_status() TO authenticated;
