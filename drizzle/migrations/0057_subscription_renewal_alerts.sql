-- 0057_subscription_renewal_alerts.sql
-- Control anti-spam de alertas de vencimiento + consulta SECURITY DEFINER + pg_cron/pg_net

-- ============================================================================
-- 1. CONTROL ANTI-SPAM EN public.clubs + LOG DE AUDITORÍA
-- ============================================================================
ALTER TABLE public.clubs
  ADD COLUMN IF NOT EXISTS last_renewal_alert_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS idx_clubs_renewal_alert_window
  ON public.clubs (subscription_status, current_period_end, last_renewal_alert_at)
  WHERE subscription_status IN ('active', 'trialing');

CREATE TABLE IF NOT EXISTS public.subscription_alerts_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  recipient_email text NOT NULL,
  alert_type text NOT NULL CHECK (alert_type IN ('club_admin_reminder', 'superadmin_digest')),
  days_remaining integer NOT NULL,
  period_end_snapshot timestamptz NOT NULL,
  resend_email_id text NULL,
  status text NOT NULL CHECK (status IN ('sent', 'failed')),
  error_message text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscription_alerts_log_club
  ON public.subscription_alerts_log (club_id, created_at DESC);

ALTER TABLE public.subscription_alerts_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "superadmin_all_subscription_alerts_log" ON public.subscription_alerts_log;
CREATE POLICY "superadmin_all_subscription_alerts_log"
  ON public.subscription_alerts_log
  FOR ALL TO authenticated
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

GRANT ALL ON public.subscription_alerts_log TO service_role;

-- ============================================================================
-- 2. FUNCIÓN DETECTOR DE CLUBES POR VENCER (VENTANA 5 DÍAS, COOLDOWN 10 DÍAS)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_clubs_expiring_for_renewal_alert(
  p_days_ahead integer DEFAULT 5,
  p_cooldown_days integer DEFAULT 10
)
RETURNS TABLE (
  club_id uuid,
  club_name text,
  federation_code text,
  plan_type text,
  subscription_status text,
  current_period_end timestamptz,
  days_remaining integer,
  last_renewal_alert_at timestamptz,
  admin_user_id uuid,
  admin_email text,
  admin_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT
    c.id AS club_id,
    coalesce(nullif(btrim(c.full_name), ''), c.name) AS club_name,
    coalesce(c.federation_code, c.team_code, '') AS federation_code,
    c.plan_type,
    c.subscription_status,
    c.current_period_end,
    greatest(0, ceil(extract(epoch FROM (c.current_period_end - now())) / 86400.0)::integer) AS days_remaining,
    c.last_renewal_alert_at,
    adm.user_id AS admin_user_id,
    coalesce(adm.email, nullif(btrim(c.invited_admin_email), '')) AS admin_email,
    coalesce(nullif(btrim(adm.full_name), ''), 'Entrenador Principal') AS admin_name
  FROM public.clubs c
  LEFT JOIN LATERAL (
    SELECT
      m.user_id,
      coalesce(nullif(btrim(u.email), ''), nullif(btrim(m.email), '')) AS email,
      nullif(btrim(concat_ws(' ', m.first_name, m.last_name)), '') AS full_name
    FROM (
      SELECT
        cm.user_id,
        cm.email,
        cm.first_name,
        cm.last_name,
        1 AS priority,
        cm.updated_at AS sort_at
      FROM public.club_members cm
      WHERE cm.club_id = c.id
        AND cm.user_id IS NOT NULL
        AND cm.active = true
        AND cm.app_role IN ('club_admin', 'super_admin', 'superadmin')
      UNION ALL
      SELECT
        p.id AS user_id,
        NULL AS email,
        p.full_name AS first_name,
        '' AS last_name,
        2 AS priority,
        p.created_at AS sort_at
      FROM public.profiles p
      WHERE p.club_id = c.id
        AND p.role::text IN ('club_admin', 'super_admin', 'superadmin')
    ) m
    LEFT JOIN auth.users u ON u.id = m.user_id
    ORDER BY m.priority ASC, m.sort_at ASC
    LIMIT 1
  ) adm ON true
  WHERE c.id <> '00000000-0000-0000-0000-00000000de00'::uuid
    AND c.subscription_status IN ('active', 'trialing')
    AND c.current_period_end IS NOT NULL
    AND c.current_period_end >= now()
    AND c.current_period_end <= now() + make_interval(days => p_days_ahead)
    AND (
      c.last_renewal_alert_at IS NULL
      OR c.last_renewal_alert_at <= now() - make_interval(days => p_cooldown_days)
    )
  ORDER BY c.current_period_end ASC;
$$;

REVOKE ALL ON FUNCTION public.get_clubs_expiring_for_renewal_alert(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_clubs_expiring_for_renewal_alert(integer, integer) TO service_role;

-- ============================================================================
-- 3. PROGRAMACIÓN AUTOMÁTICA CON pg_cron + pg_net (8:00 AM VET = 12:00 UTC)
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.unschedule('check-expiring-subscriptions-daily')
WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'check-expiring-subscriptions-daily'
);

SELECT cron.schedule(
  'check-expiring-subscriptions-daily',
  '0 12 * * *',
  $$
  SELECT net.http_post(
    url := 'https://mijelbyriioabfwddjfj.supabase.co/functions/v1/check-expiring-subscriptions',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', coalesce(
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'check_expiring_subscriptions_cron_secret' LIMIT 1),
        ''
      )
    ),
    body := jsonb_build_object('source', 'pg_cron', 'triggered_at', now())
  ) AS request_id;
  $$
);
