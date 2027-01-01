-- 0060_scale_indexes_and_payment_idempotency.sql
-- FASE 2 (Escalabilidad Multi-Club e Idempotencia de Pagos):
-- 1. Índices compuestos (club_id, ...) para las tablas de mayor crecimiento
-- 2. Idempotencia estricta en subscription_payments + admin_record_subscription_payment

-- ============================================================================
-- 1. ÍNDICES COMPUESTOS COMENZANDO POR club_id
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'results') THEN
    CREATE INDEX IF NOT EXISTS idx_results_club_meet
      ON public.results (club_id, meet_id);
    CREATE INDEX IF NOT EXISTS idx_results_club_athlete_event
      ON public.results (club_id, athlete_id, event_id);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'training_attendance') THEN
    CREATE INDEX IF NOT EXISTS idx_training_attendance_club_date_session
      ON public.training_attendance (club_id, training_date, session);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'athletes') THEN
    CREATE INDEX IF NOT EXISTS idx_athletes_club_last_name_id
      ON public.athletes (club_id, last_name, id);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'meet_entries') THEN
    CREATE INDEX IF NOT EXISTS idx_meet_entries_club_meet
      ON public.meet_entries (club_id, meet_id);
  END IF;
END $$;

-- ============================================================================
-- 2. IDEMPOTENCIA EN subscription_payments Y admin_record_subscription_payment
-- ============================================================================
ALTER TABLE public.subscription_payments
  ADD COLUMN IF NOT EXISTS idempotency_key text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_payments_club_idempotency_key
  ON public.subscription_payments (club_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND btrim(idempotency_key) <> '';

-- Limpiar duplicados históricos exactos de referencia antes de crear índice único
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'subscription_payments'
  ) THEN
    DELETE FROM public.subscription_payments a
    USING public.subscription_payments b
    WHERE a.club_id = b.club_id
      AND coalesce(btrim(a.reference), '') <> ''
      AND upper(btrim(a.reference)) = upper(btrim(b.reference))
      AND (a.created_at > b.created_at OR (a.created_at = b.created_at AND a.id > b.id));

    CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_payments_club_reference_unique
      ON public.subscription_payments (club_id, upper(btrim(reference)))
      WHERE coalesce(btrim(reference), '') <> '';
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.admin_record_subscription_payment(uuid, numeric, text, text, integer, text);
DROP FUNCTION IF EXISTS public.admin_record_subscription_payment(uuid, numeric, text, text, integer, text, text);

CREATE OR REPLACE FUNCTION public.admin_record_subscription_payment(
  p_club_id uuid,
  p_amount_usd numeric,
  p_payment_method text,
  p_reference text DEFAULT '',
  p_period_days integer DEFAULT 30,
  p_notes text DEFAULT '',
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_club public.clubs%ROWTYPE;
  v_existing public.subscription_payments%ROWTYPE;
  v_base_time timestamptz;
  v_new_end timestamptz;
  v_payment_id uuid;
  v_clean_ref text := coalesce(btrim(p_reference), '');
  v_clean_idem text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo superadmin puede registrar pagos';
  END IF;

  IF p_amount_usd IS NULL OR p_amount_usd < 0 THEN
    RAISE EXCEPTION 'Monto USD inválido';
  END IF;

  IF p_period_days IS NULL OR p_period_days <= 0 THEN
    RAISE EXCEPTION 'Los días del período deben ser mayores a 0';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_club_id::text || ':sub-payment', 0));

  SELECT * INTO v_club FROM public.clubs WHERE id = p_club_id FOR UPDATE;
  IF v_club.id IS NULL THEN
    RAISE EXCEPTION 'Club no encontrado';
  END IF;

  -- Idempotencia por llave de reintento o por referencia bancaria no vacía dentro del mismo club
  IF v_clean_idem IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.subscription_payments
    WHERE club_id = p_club_id AND idempotency_key = v_clean_idem
    LIMIT 1;
  END IF;

  IF v_existing.id IS NULL AND v_clean_ref <> '' THEN
    SELECT * INTO v_existing
    FROM public.subscription_payments
    WHERE club_id = p_club_id AND upper(btrim(reference)) = upper(v_clean_ref)
    LIMIT 1;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'payment_id', v_existing.id,
      'club_id', p_club_id,
      'subscription_status', coalesce(v_club.subscription_status, 'active'),
      'current_period_end', v_club.current_period_end,
      'idempotent_replay', true
    );
  END IF;

  v_base_time := CASE
    WHEN v_club.current_period_end IS NOT NULL AND v_club.current_period_end > now()
      THEN v_club.current_period_end
    ELSE now()
  END;
  v_new_end := v_base_time + make_interval(days => p_period_days);

  INSERT INTO public.subscription_payments (
    club_id, amount_usd, payment_method, reference, period_days, notes, recorded_by, idempotency_key
  )
  VALUES (
    p_club_id, p_amount_usd, btrim(p_payment_method), v_clean_ref, p_period_days, coalesce(btrim(p_notes), ''), auth.uid(), v_clean_idem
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
    'current_period_end', v_new_end,
    'idempotent_replay', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_subscription_payment(uuid, numeric, text, text, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_subscription_payment(uuid, numeric, text, text, integer, text, text) TO authenticated;
