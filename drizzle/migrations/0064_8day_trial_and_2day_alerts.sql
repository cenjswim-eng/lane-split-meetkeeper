-- ============================================================================
-- 0064_8day_trial_and_2day_alerts.sql
-- Configura 8 días de prueba gratuita automática para entrenadores/clubes nuevos
-- y garantiza que al vencer (now() > current_period_end) aplique modo solo lectura
-- hasta registrar el pago (con alerta automática 2 días antes vía Edge Function).
-- ============================================================================

-- 1. Default de 8 días de prueba gratuita para nuevos clubes
ALTER TABLE public.clubs
  ALTER COLUMN plan_type SET DEFAULT 'trial',
  ALTER COLUMN subscription_status SET DEFAULT 'trialing',
  ALTER COLUMN current_period_end SET DEFAULT (now() + interval '8 days');

-- 2. Trigger anti-tampering (mantiene protecciones de 0063) + asigna 8 días en INSERT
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

  IF TG_OP = 'INSERT' THEN
    NEW.plan_type := 'trial';
    NEW.subscription_status := 'trialing';
    NEW.current_period_end := now() + interval '8 days';
    NEW.max_athletes := 25;
    NEW.max_coaches := 2;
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

DROP TRIGGER IF EXISTS trg_guard_club_subscription_columns ON public.clubs;
CREATE TRIGGER trg_guard_club_subscription_columns
  BEFORE INSERT OR UPDATE ON public.clubs
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_club_subscription_columns();

-- 3. Auto-provisionamiento inicial de nuevos usuarios con 8 días de prueba gratuita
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
      'trial', 'trial', 'trialing', now() + interval '8 days',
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

    INSERT INTO public.access_requests (user_id, email, status, plan_name, club_id, subscription_expires_at)
    VALUES (
      v_uid,
      coalesce(v_email, v_uid::text),
      CASE WHEN v_profile.role::text IN ('superadmin', 'super_admin') OR public.has_role(v_uid, 'admin') THEN 'approved' ELSE 'pending' END,
      'Prueba Gratuita (8 días)',
      v_club.id,
      (now() + interval '8 days')::date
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

REVOKE ALL ON FUNCTION public.get_my_tenant_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_tenant_context() TO authenticated;

-- 4. Creación manual desde /admin con default de 8 días para plan trial
CREATE OR REPLACE FUNCTION public.admin_create_club_with_invite(
  p_name text,
  p_federation_code text,
  p_association text DEFAULT '',
  p_plan_type text DEFAULT 'trial',
  p_max_athletes integer DEFAULT 25,
  p_max_coaches integer DEFAULT 2,
  p_period_days integer DEFAULT 8,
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

REVOKE ALL ON FUNCTION public.admin_create_club_with_invite(text, text, text, text, integer, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_club_with_invite(text, text, text, text, integer, integer, integer, text) TO authenticated;
