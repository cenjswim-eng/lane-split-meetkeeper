DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typname = 'club_status') THEN
    CREATE TYPE public.club_status AS ENUM ('active', 'trial', 'suspended');
  END IF;
END $$;

ALTER TABLE public.athletes
  ADD COLUMN IF NOT EXISTS parental_consent_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS parental_consent_at timestamptz;

ALTER TABLE public.clubs
  ADD COLUMN IF NOT EXISTS association text,
  ADD COLUMN IF NOT EXISTS federation_code text,
  ADD COLUMN IF NOT EXISTS default_course text NOT NULL DEFAULT 'SCM',
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS status public.club_status NOT NULL DEFAULT 'active';

ALTER TABLE public.meets ADD COLUMN IF NOT EXISTS club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL;
ALTER TABLE public.meet_entries ADD COLUMN IF NOT EXISTS club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_meets_club_id ON public.meets (club_id);
CREATE INDEX IF NOT EXISTS idx_events_club_id ON public.events (club_id);
CREATE INDEX IF NOT EXISTS idx_meet_entries_club_id ON public.meet_entries (club_id);
CREATE INDEX IF NOT EXISTS idx_teams_club_id ON public.teams (club_id);

ALTER TABLE public.access_requests
  ADD COLUMN IF NOT EXISTS plan_name text,
  ADD COLUMN IF NOT EXISTS subscription_expires_at date;

-- The club status is an owner decision too, like the plan.
CREATE OR REPLACE FUNCTION public.guard_club_subscription_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_app_owner() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.plan_type := 'trial';
    NEW.subscription_status := 'trialing';
    NEW.current_period_end := NULL;
    NEW.max_athletes := 25;
    NEW.max_coaches := 2;
    NEW.status := 'active';
    RETURN NEW;
  END IF;
  IF NEW.plan_type IS DISTINCT FROM OLD.plan_type
     OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
     OR NEW.current_period_end IS DISTINCT FROM OLD.current_period_end
     OR NEW.max_athletes IS DISTINCT FROM OLD.max_athletes
     OR NEW.max_coaches IS DISTINCT FROM OLD.max_coaches
     OR NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Solo el dueño de la aplicación puede cambiar el plan, el estado o los límites del club.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_club_subscription_columns() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.legal_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL,
  document_type text NOT NULL CHECK (document_type IN ('terms', 'privacy', 'parental_consent')),
  document_version text NOT NULL CHECK (char_length(btrim(document_version)) BETWEEN 1 AND 64),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  user_agent text NOT NULL DEFAULT ''
);
GRANT SELECT, INSERT ON public.legal_acceptances TO authenticated;
GRANT ALL ON public.legal_acceptances TO service_role;
ALTER TABLE public.legal_acceptances ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_legal_acceptances_user_doc ON public.legal_acceptances (user_id, document_type, document_version, accepted_at DESC);
CREATE INDEX IF NOT EXISTS idx_legal_acceptances_club_date ON public.legal_acceptances (club_id, accepted_at DESC);

DROP POLICY IF EXISTS legal_acceptances_select_own ON public.legal_acceptances;
CREATE POLICY legal_acceptances_select_own ON public.legal_acceptances
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_app_owner());

DROP POLICY IF EXISTS legal_acceptances_insert_own ON public.legal_acceptances;
CREATE POLICY legal_acceptances_insert_own ON public.legal_acceptances
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (club_id IS NULL OR EXISTS (SELECT 1 FROM public.clubs c WHERE c.id = club_id AND c.owner_id = auth.uid()))
  );