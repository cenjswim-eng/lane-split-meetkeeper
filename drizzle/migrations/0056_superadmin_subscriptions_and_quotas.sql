-- 0056_superadmin_subscriptions_and_quotas.sql
-- Fase 4: Campos comerciales en clubs, tabla subscription_payments,
-- blindaje RLS + trigger de columnas para superadmin y RPCs del panel /admin.

-- ============================================================================
-- 1. HELPER DE SUPERADMIN COMPATIBLE ('superadmin', 'super_admin', app_owner)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role::text IN ('superadmin', 'super_admin')
    );
$$;

REVOKE ALL ON FUNCTION public.is_superadmin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_superadmin() TO authenticated;

-- ============================================================================
-- 2. CAMPOS COMERCIALES Y DE CUOTAS EN public.clubs
-- ============================================================================
ALTER TABLE public.clubs
  ADD COLUMN IF NOT EXISTS plan_type text NOT NULL DEFAULT 'trial',
  ADD COLUMN IF NOT EXISTS subscription_status text NOT NULL DEFAULT 'trialing',
  ADD COLUMN IF NOT EXISTS current_period_end timestamptz NULL DEFAULT (now() + interval '14 days'),
  ADD COLUMN IF NOT EXISTS max_athletes integer NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS max_coaches integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS invite_token uuid NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS invited_admin_email text NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clubs_plan_type_check') THEN
    ALTER TABLE public.clubs
      ADD CONSTRAINT clubs_plan_type_check
      CHECK (plan_type IN ('trial', 'entrenador', 'club', 'fundador'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clubs_subscription_status_check') THEN
    ALTER TABLE public.clubs
      ADD CONSTRAINT clubs_subscription_status_check
      CHECK (subscription_status IN ('active', 'trialing', 'past_due', 'suspended'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clubs_max_athletes_check') THEN
    ALTER TABLE public.clubs
      ADD CONSTRAINT clubs_max_athletes_check CHECK (max_athletes >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clubs_max_coaches_check') THEN
    ALTER TABLE public.clubs
      ADD CONSTRAINT clubs_max_coaches_check CHECK (max_coaches >= 0);
  END IF;
END $$;

UPDATE public.clubs c
SET
  plan_type = CASE
    WHEN EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = c.owner_id) THEN 'fundador'
    WHEN c.status = 'active' THEN 'club'
    ELSE 'trial'
  END,
  subscription_status = CASE
    WHEN c.status = 'suspended' THEN 'suspended'
    WHEN c.status = 'active' THEN 'active'
    ELSE 'trialing'
  END,
  current_period_end = coalesce(
    (
      SELECT (ar.subscription_expires_at::timestamp + interval '23 hours 59 minutes') AT TIME ZONE 'UTC'
      FROM public.access_requests ar
      WHERE ar.club_id = c.id AND ar.subscription_expires_at IS NOT NULL
      ORDER BY ar.subscription_expires_at DESC
      LIMIT 1
    ),
    CASE
      WHEN EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = c.owner_id) THEN now() + interval '10 years'
      WHEN c.status = 'active' THEN now() + interval '30 days'
      ELSE now() + interval '14 days'
    END
  ),
  max_athletes = CASE
    WHEN EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = c.owner_id) THEN 1000
    WHEN c.status = 'active' THEN 200
    ELSE 25
  END,
  max_coaches = CASE
    WHEN EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = c.owner_id) THEN 20
    WHEN c.status = 'active' THEN 5
    ELSE 2
  END;

CREATE INDEX IF NOT EXISTS idx_clubs_subscription_status_period
  ON public.clubs (subscription_status, current_period_end);

-- ============================================================================
-- 3. PROTECCIÓN DE COLUMNAS DE SUSCRIPCIÓN EN public.clubs (ANTI-TAMPERING)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_club_subscription_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
  ) THEN
    RAISE EXCEPTION 'Permiso denegado: solo superadmin puede modificar el plan, estado o límites de suscripción del club.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_club_subscription_columns ON public.clubs;
CREATE TRIGGER trg_guard_club_subscription_columns
  BEFORE UPDATE ON public.clubs
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_club_subscription_columns();

-- ============================================================================
-- 4. TABLA DE PAGOS MANUALES DE SUSCRIPCIÓN (subscription_payments) + RLS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  amount_usd numeric(10, 2) NOT NULL CHECK (amount_usd >= 0),
  payment_method text NOT NULL CHECK (length(btrim(payment_method)) > 0),
  reference text NOT NULL DEFAULT '',
  period_days integer NOT NULL CHECK (period_days > 0),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid()
);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_club_date
  ON public.subscription_payments (club_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_created_at
  ON public.subscription_payments (created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_payments TO authenticated;
GRANT ALL ON public.subscription_payments TO service_role;

ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "superadmin_select_subscription_payments" ON public.subscription_payments;
DROP POLICY IF EXISTS "superadmin_insert_subscription_payments" ON public.subscription_payments;
DROP POLICY IF EXISTS "superadmin_update_subscription_payments" ON public.subscription_payments;
DROP POLICY IF EXISTS "superadmin_delete_subscription_payments" ON public.subscription_payments;

CREATE POLICY "superadmin_select_subscription_payments" ON public.subscription_payments
  FOR SELECT TO authenticated
  USING (public.is_superadmin());

CREATE POLICY "superadmin_insert_subscription_payments" ON public.subscription_payments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_superadmin());

CREATE POLICY "superadmin_update_subscription_payments" ON public.subscription_payments
  FOR UPDATE TO authenticated
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

CREATE POLICY "superadmin_delete_subscription_payments" ON public.subscription_payments
  FOR DELETE TO authenticated
  USING (public.is_superadmin());

-- ============================================================================
-- 5. ACTUALIZAR get_my_tenant_context() CON CUOTAS Y SUSCRIPCIÓN DEL CLUB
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
  v_athletes_count int := 0;
  v_coaches_count int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('authenticated', false);
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;

  IF v_profile.id IS NULL THEN
    INSERT INTO public.clubs (
      name, status, plan_type, subscription_status, current_period_end,
      max_athletes, max_coaches, onboarding_completed, owner_id
    )
    VALUES (
      coalesce(nullif(split_part(coalesce(v_email, ''), '@', 1), ''), 'Mi Club'),
      'trial', 'trial', 'trialing', now() + interval '14 days',
      25, 2, false, v_uid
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

    INSERT INTO public.access_requests (user_id, email, status, plan_name, club_id)
    VALUES (
      v_uid,
      coalesce(v_email, v_uid::text),
      CASE WHEN v_profile.role::text IN ('superadmin', 'super_admin') OR public.has_role(v_uid, 'admin') THEN 'approved' ELSE 'pending' END,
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

  IF v_club.id IS NOT NULL THEN
    SELECT count(*)::int INTO v_athletes_count FROM public.athletes a WHERE a.club_id = v_club.id;
    SELECT count(*)::int INTO v_coaches_count
    FROM public.profiles p
    WHERE p.club_id = v_club.id AND p.role::text IN ('club_admin', 'coach', 'assistant');
  END IF;

  IF v_profile.role::text IN ('superadmin', 'super_admin') THEN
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
      'status', CASE WHEN v_is_suspended AND v_profile.role::text NOT IN ('superadmin', 'super_admin') THEN 'suspended' ELSE v_club.status::text END,
      'onboarding_completed', v_club.onboarding_completed,
      'plan_type', coalesce(v_club.plan_type, 'trial'),
      'subscription_status', CASE WHEN v_is_suspended AND v_profile.role::text NOT IN ('superadmin', 'super_admin') THEN 'suspended' ELSE coalesce(v_club.subscription_status, 'trialing') END,
      'current_period_end', v_club.current_period_end,
      'max_athletes', coalesce(v_club.max_athletes, 25),
      'max_coaches', coalesce(v_club.max_coaches, 2),
      'athletes_count', v_athletes_count,
      'coaches_count', v_coaches_count,
      'created_at', v_club.created_at
    ) END,
    'onboarding_completed', coalesce(v_club.onboarding_completed, false),
    'available_clubs', v_clubs
  );
END;
$$;

-- ============================================================================
-- 6. RPCs TRANSACCIONALES PARA EL PANEL /admin (SOLO superadmin)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_get_dashboard_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clubs jsonb;
  v_payments jsonb;
  v_total_athletes int;
  v_monthly_revenue numeric(12, 2);
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Acceso restringido a superadmin';
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'name', coalesce(nullif(btrim(c.full_name), ''), c.name),
      'federation_code', coalesce(c.federation_code, c.team_code, ''),
      'association', coalesce(c.association, c.region_lsc, ''),
      'plan_type', c.plan_type,
      'subscription_status', c.subscription_status,
      'current_period_end', c.current_period_end,
      'max_athletes', c.max_athletes,
      'max_coaches', c.max_coaches,
      'invited_admin_email', c.invited_admin_email,
      'invite_token', c.invite_token,
      'created_at', c.created_at,
      'athletes_count', (SELECT count(*)::int FROM public.athletes a WHERE a.club_id = c.id),
      'coaches_count', (
        SELECT count(*)::int FROM public.profiles p
        WHERE p.club_id = c.id AND p.role::text IN ('club_admin', 'coach', 'assistant')
      ),
      'admin_email', coalesce(
        (
          SELECT u.email FROM public.profiles p
          JOIN auth.users u ON u.id = p.id
          WHERE p.club_id = c.id AND p.role::text IN ('club_admin', 'super_admin', 'superadmin')
          ORDER BY p.created_at ASC LIMIT 1
        ),
        (SELECT u2.email FROM auth.users u2 WHERE u2.id = c.owner_id LIMIT 1),
        c.invited_admin_email
      )
    )
    ORDER BY c.created_at DESC
  ), '[]'::jsonb)
  INTO v_clubs
  FROM public.clubs c
  WHERE c.id <> '00000000-0000-0000-0000-00000000de00'::uuid;

  SELECT count(*)::int INTO v_total_athletes
  FROM public.athletes a
  WHERE a.club_id <> '00000000-0000-0000-0000-00000000de00'::uuid;

  SELECT coalesce(sum(sp.amount_usd), 0)::numeric(12, 2)
  INTO v_monthly_revenue
  FROM public.subscription_payments sp
  WHERE date_trunc('month', sp.created_at) = date_trunc('month', now());

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', sp.id,
      'club_id', sp.club_id,
      'club_name', coalesce(nullif(btrim(c.full_name), ''), c.name),
      'amount_usd', sp.amount_usd,
      'payment_method', sp.payment_method,
      'reference', sp.reference,
      'period_days', sp.period_days,
      'notes', sp.notes,
      'created_at', sp.created_at
    )
    ORDER BY sp.created_at DESC
  ), '[]'::jsonb)
  INTO v_payments
  FROM (SELECT * FROM public.subscription_payments ORDER BY created_at DESC LIMIT 50) sp
  JOIN public.clubs c ON c.id = sp.club_id;

  RETURN jsonb_build_object(
    'clubs', v_clubs,
    'recent_payments', v_payments,
    'total_athletes', coalesce(v_total_athletes, 0),
    'monthly_revenue_usd', coalesce(v_monthly_revenue, 0)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_record_subscription_payment(
  p_club_id uuid,
  p_amount_usd numeric,
  p_payment_method text,
  p_reference text DEFAULT '',
  p_period_days integer DEFAULT 30,
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_club public.clubs%ROWTYPE;
  v_base_time timestamptz;
  v_new_end timestamptz;
  v_payment_id uuid;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo superadmin puede registrar pagos';
  END IF;

  SELECT * INTO v_club FROM public.clubs WHERE id = p_club_id FOR UPDATE;
  IF v_club.id IS NULL THEN
    RAISE EXCEPTION 'Club no encontrado';
  END IF;

  v_base_time := CASE
    WHEN v_club.current_period_end IS NOT NULL AND v_club.current_period_end > now()
      THEN v_club.current_period_end
    ELSE now()
  END;
  v_new_end := v_base_time + make_interval(days => p_period_days);

  INSERT INTO public.subscription_payments (
    club_id, amount_usd, payment_method, reference, period_days, notes, recorded_by
  )
  VALUES (
    p_club_id, p_amount_usd, btrim(p_payment_method), coalesce(btrim(p_reference), ''), p_period_days, coalesce(btrim(p_notes), ''), auth.uid()
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.clubs
  SET
    subscription_status = 'active',
    status = 'active'::public.club_status,
    current_period_end = v_new_end,
    plan_type = CASE WHEN plan_type = 'trial' THEN 'club' ELSE plan_type END
  WHERE id = p_club_id;

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'club_id', p_club_id,
    'subscription_status', 'active',
    'current_period_end', v_new_end
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_club_plan(
  p_club_id uuid,
  p_plan_type text,
  p_max_athletes integer,
  p_max_coaches integer,
  p_subscription_status text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo superadmin puede editar el plan del club';
  END IF;

  UPDATE public.clubs
  SET
    plan_type = p_plan_type,
    max_athletes = p_max_athletes,
    max_coaches = p_max_coaches,
    subscription_status = coalesce(p_subscription_status, subscription_status),
    status = CASE coalesce(p_subscription_status, subscription_status)
      WHEN 'suspended' THEN 'suspended'::public.club_status
      WHEN 'trialing' THEN 'trial'::public.club_status
      ELSE 'active'::public.club_status
    END
  WHERE id = p_club_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_club_subscription_status(
  p_club_id uuid,
  p_subscription_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo superadmin puede suspender o reactivar un club';
  END IF;

  UPDATE public.clubs
  SET
    subscription_status = p_subscription_status,
    status = CASE p_subscription_status
      WHEN 'suspended' THEN 'suspended'::public.club_status
      WHEN 'trialing' THEN 'trial'::public.club_status
      ELSE 'active'::public.club_status
    END
  WHERE id = p_club_id;

  PERFORM public.super_admin_set_club_status(
    p_club_id,
    CASE WHEN p_subscription_status = 'suspended' THEN 'suspended' ELSE 'active' END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_create_club_with_invite(
  p_name text,
  p_federation_code text,
  p_association text DEFAULT '',
  p_plan_type text DEFAULT 'trial',
  p_max_athletes integer DEFAULT 25,
  p_max_coaches integer DEFAULT 2,
  p_period_days integer DEFAULT 14,
  p_admin_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_club public.clubs%ROWTYPE;
  v_clean_code text;
  v_sub_status text;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo superadmin puede crear nuevos clubes';
  END IF;

  v_clean_code := upper(regexp_replace(coalesce(p_federation_code, ''), '[^A-Za-z0-9]', '', 'g'));
  IF length(v_clean_code) > 5 THEN v_clean_code := substr(v_clean_code, 1, 5); END IF;
  v_sub_status := CASE WHEN p_plan_type = 'trial' THEN 'trialing' ELSE 'active' END;

  INSERT INTO public.clubs (
    name, full_name, short_name, team_code, federation_code, association, region_lsc,
    status, plan_type, subscription_status, current_period_end,
    max_athletes, max_coaches, onboarding_completed,
    invited_admin_email, invite_token
  )
  VALUES (
    btrim(p_name), btrim(p_name), coalesce(nullif(v_clean_code, ''), left(btrim(p_name), 16)),
    nullif(v_clean_code, ''), nullif(v_clean_code, ''), coalesce(btrim(p_association), ''), coalesce(btrim(p_association), ''),
    CASE WHEN v_sub_status = 'trialing' THEN 'trial'::public.club_status ELSE 'active'::public.club_status END,
    p_plan_type, v_sub_status, now() + make_interval(days => p_period_days),
    p_max_athletes, p_max_coaches, false,
    nullif(lower(btrim(coalesce(p_admin_email, ''))), ''), gen_random_uuid()
  )
  RETURNING * INTO v_club;

  RETURN jsonb_build_object(
    'id', v_club.id,
    'name', v_club.name,
    'federation_code', v_club.federation_code,
    'plan_type', v_club.plan_type,
    'subscription_status', v_club.subscription_status,
    'current_period_end', v_club.current_period_end,
    'invite_token', v_club.invite_token,
    'invited_admin_email', v_club.invited_admin_email
  );
END;
$$;

-- Alinear RPCs administrativas de 0054 para aceptar tanto 'superadmin' como 'super_admin' y app_owner
CREATE OR REPLACE FUNCTION public.super_admin_switch_club(p_club_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo superadmin puede cambiar de club';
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
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo superadmin puede cambiar el estado de un club';
  END IF;
  v_next_status := p_status::public.club_status;

  UPDATE public.clubs SET status = v_next_status WHERE id = p_club_id;

  IF v_next_status = 'suspended' THEN
    DELETE FROM public.user_roles ur
    USING public.profiles p
    WHERE p.id = ur.user_id AND p.club_id = p_club_id AND ur.role = 'admin' AND p.role::text NOT IN ('super_admin', 'superadmin');

    UPDATE public.access_requests ar
    SET status = 'suspended', suspended_at = now(), decided_at = now(), decided_by = auth.uid()
    FROM public.profiles p
    WHERE p.id = ar.user_id AND p.club_id = p_club_id AND p.role::text NOT IN ('super_admin', 'superadmin');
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
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo superadmin puede cambiar roles de perfil';
  END IF;

  UPDATE public.profiles
  SET
    role = p_role::public.tenant_role,
    club_id = coalesce(p_club_id, club_id)
  WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_dashboard_overview() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_record_subscription_payment(uuid, numeric, text, text, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_club_plan(uuid, text, integer, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_club_subscription_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_create_club_with_invite(text, text, text, text, integer, integer, integer, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_dashboard_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_subscription_payment(uuid, numeric, text, text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_club_plan(uuid, text, integer, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_club_subscription_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_club_with_invite(text, text, text, text, integer, integer, integer, text) TO authenticated;
