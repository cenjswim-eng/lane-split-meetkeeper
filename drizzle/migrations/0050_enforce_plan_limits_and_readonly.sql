-- Plan data on clubs (same column names as the pending multi-club scripts, so they stay compatible).
ALTER TABLE public.clubs
  ADD COLUMN IF NOT EXISTS plan_type text NOT NULL DEFAULT 'club',
  ADD COLUMN IF NOT EXISTS subscription_status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS current_period_end timestamptz,
  ADD COLUMN IF NOT EXISTS max_athletes integer NOT NULL DEFAULT 200,
  ADD COLUMN IF NOT EXISTS max_coaches integer NOT NULL DEFAULT 5;

-- Existing clubs keep the values above; clubs created from now on start on the trial plan.
ALTER TABLE public.clubs
  ALTER COLUMN plan_type SET DEFAULT 'trial',
  ALTER COLUMN subscription_status SET DEFAULT 'trialing',
  ALTER COLUMN max_athletes SET DEFAULT 25,
  ALTER COLUMN max_coaches SET DEFAULT 2;

ALTER TABLE public.clubs DISABLE TRIGGER USER;
UPDATE public.clubs c
SET plan_type = 'fundador', max_athletes = 1000, max_coaches = 20
WHERE EXISTS (SELECT 1 FROM public.app_owner o WHERE o.user_id = c.owner_id);
ALTER TABLE public.clubs ENABLE TRIGGER USER;

ALTER TABLE public.clubs
  ADD CONSTRAINT clubs_plan_type_check CHECK (plan_type IN ('trial', 'entrenador', 'club', 'fundador')),
  ADD CONSTRAINT clubs_subscription_status_check CHECK (subscription_status IN ('active', 'trialing', 'past_due', 'suspended')),
  ADD CONSTRAINT clubs_max_athletes_check CHECK (max_athletes >= 0),
  ADD CONSTRAINT clubs_max_coaches_check CHECK (max_coaches >= 0);

-- An account is read-only when any of its clubs is suspended, past due or past its period end.
CREATE OR REPLACE FUNCTION public.account_plan_blocked(_owner uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clubs c
    WHERE c.owner_id = _owner
      AND (c.subscription_status IN ('suspended', 'past_due')
           OR (c.current_period_end IS NOT NULL AND c.current_period_end < now()))
  );
$$;
REVOKE ALL ON FUNCTION public.account_plan_blocked(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_plan_blocked(uuid) TO service_role;

-- Only the app owner decides plan, status, period and limits; accounts cannot set them on insert or update.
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
    RETURN NEW;
  END IF;
  IF NEW.plan_type IS DISTINCT FROM OLD.plan_type
     OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
     OR NEW.current_period_end IS DISTINCT FROM OLD.current_period_end
     OR NEW.max_athletes IS DISTINCT FROM OLD.max_athletes
     OR NEW.max_coaches IS DISTINCT FROM OLD.max_coaches THEN
    RAISE EXCEPTION 'Solo el dueño de la aplicación puede cambiar el plan, el estado o los límites del club.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_club_subscription_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_club_subscription_columns ON public.clubs;
CREATE TRIGGER trg_guard_club_subscription_columns
  BEFORE INSERT OR UPDATE ON public.clubs
  FOR EACH ROW EXECUTE FUNCTION public.guard_club_subscription_columns();

-- Athlete and coach limits, counted per account so an extra club never adds capacity.
CREATE OR REPLACE FUNCTION public.enforce_club_plan_quotas()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid := auth.uid();
  v_max_athletes integer;
  v_max_coaches integer;
  v_count integer;
BEGIN
  IF v_owner IS NULL OR public.is_app_owner() THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('plan-quota:' || v_owner::text, 0));

  IF public.account_plan_blocked(v_owner) THEN
    RAISE EXCEPTION 'Tu plan está suspendido o vencido: la cuenta está en modo de solo lectura.'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT max(c.max_athletes), max(c.max_coaches) INTO v_max_athletes, v_max_coaches
  FROM public.clubs c WHERE c.owner_id = v_owner;

  IF TG_TABLE_NAME = 'athletes' THEN
    IF TG_OP = 'INSERT' THEN
      SELECT count(*)::int INTO v_count FROM public.athletes a WHERE a.owner_id = v_owner;
      IF v_count >= coalesce(v_max_athletes, 25) THEN
        RAISE EXCEPTION 'Límite de atletas alcanzado (% de %). Actualiza tu plan para registrar más nadadores.',
          v_count, coalesce(v_max_athletes, 25)
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'club_members' THEN
    IF coalesce(NEW.active, true) AND NEW.member_role = 'entrenador'
       AND (TG_OP = 'INSERT' OR NOT (coalesce(OLD.active, true) AND OLD.member_role = 'entrenador')) THEN
      SELECT count(*)::int INTO v_count
      FROM public.club_members m
      WHERE m.owner_id = v_owner AND m.active AND m.member_role = 'entrenador' AND m.id <> NEW.id;
      IF v_count >= coalesce(v_max_coaches, 2) THEN
        RAISE EXCEPTION 'Límite de entrenadores alcanzado (% de %). Actualiza tu plan para agregar más entrenadores.',
          v_count, coalesce(v_max_coaches, 2)
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_club_plan_quotas() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_z_enforce_club_plan_quotas ON public.athletes;
CREATE TRIGGER trg_z_enforce_club_plan_quotas
  BEFORE INSERT OR UPDATE ON public.athletes
  FOR EACH ROW EXECUTE FUNCTION public.enforce_club_plan_quotas();

DROP TRIGGER IF EXISTS trg_z_enforce_club_plan_quotas ON public.club_members;
CREATE TRIGGER trg_z_enforce_club_plan_quotas
  BEFORE INSERT OR UPDATE ON public.club_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_club_plan_quotas();

-- Entries, relays and attendance cannot be written while the account's plan is suspended or expired.
CREATE OR REPLACE FUNCTION public.enforce_active_plan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_app_owner() THEN
    RETURN NEW;
  END IF;
  IF public.account_plan_blocked(auth.uid()) THEN
    RAISE EXCEPTION 'Tu plan está suspendido o vencido: la cuenta está en modo de solo lectura.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_active_plan() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_z_enforce_active_plan ON public.relay_entries;
CREATE TRIGGER trg_z_enforce_active_plan
  BEFORE INSERT OR UPDATE ON public.relay_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_plan();

DROP TRIGGER IF EXISTS trg_z_enforce_active_plan ON public.meet_entries;
CREATE TRIGGER trg_z_enforce_active_plan
  BEFORE INSERT OR UPDATE ON public.meet_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_plan();

DROP TRIGGER IF EXISTS trg_z_enforce_active_plan ON public.training_attendance;
CREATE TRIGGER trg_z_enforce_active_plan
  BEFORE INSERT OR UPDATE ON public.training_attendance
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_plan();