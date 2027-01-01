-- 0062_legal_acceptances_and_forget_rpc.sql
-- FASE 1 y 2 DE BLINDAJE LEGAL Y DERECHO AL OLVIDO:
-- 1. Tabla inmutable public.legal_acceptances con RLS estricta (solo INSERT/SELECT propios, sin UPDATE/DELETE).
-- 2. RPC public.forget_athlete_permanently(uuid) para eliminación integral por revocación de consentimiento.

-- ============================================================================
-- 1. REGISTRO INMUTABLE DE ACEPTACIÓN LEGAL (terms / privacy / parental_consent)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.legal_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  club_id uuid NULL REFERENCES public.clubs(id) ON DELETE SET NULL,
  document_type text NOT NULL CHECK (document_type IN ('terms', 'privacy', 'parental_consent')),
  document_version text NOT NULL CHECK (char_length(btrim(document_version)) BETWEEN 1 AND 64),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  user_agent text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_legal_acceptances_user_doc
  ON public.legal_acceptances (user_id, document_type, document_version, accepted_at DESC);

CREATE INDEX IF NOT EXISTS idx_legal_acceptances_club_date
  ON public.legal_acceptances (club_id, accepted_at DESC);

ALTER TABLE public.legal_acceptances ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.legal_acceptances FROM PUBLIC, anon;
REVOKE UPDATE, DELETE ON public.legal_acceptances FROM authenticated;
GRANT SELECT, INSERT ON public.legal_acceptances TO authenticated;
GRANT ALL ON public.legal_acceptances TO service_role;

DROP POLICY IF EXISTS "legal_acceptances_select_own" ON public.legal_acceptances;
CREATE POLICY "legal_acceptances_select_own"
  ON public.legal_acceptances
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_superadmin());

DROP POLICY IF EXISTS "legal_acceptances_insert_own" ON public.legal_acceptances;
CREATE POLICY "legal_acceptances_insert_own"
  ON public.legal_acceptances
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (club_id IS NULL OR club_id IN (SELECT public.get_user_club_ids()))
  );

-- ============================================================================
-- 2. DERECHO AL OLVIDO: ELIMINACIÓN COMPLETA DE ATLETA POR REVOCACIÓN
-- ============================================================================
CREATE OR REPLACE FUNCTION public.forget_athlete_permanently(p_athlete_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_athlete public.athletes%ROWTYPE;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para eliminar registros.';
  END IF;

  SELECT * INTO v_athlete FROM public.athletes WHERE id = p_athlete_id;
  IF v_athlete.id IS NULL THEN
    RAISE EXCEPTION 'Ficha de atleta no encontrada.';
  END IF;

  IF NOT public.is_superadmin() THEN
    IF v_athlete.club_id IS NULL THEN
      IF v_athlete.owner_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'No tienes permiso para eliminar esta ficha.';
      END IF;
    ELSE
      IF NOT (v_athlete.club_id IN (SELECT public.get_user_club_ids())) THEN
        RAISE EXCEPTION 'El atleta no pertenece a tu club.';
      END IF;

      v_role := public.get_user_role(v_athlete.club_id);
      IF v_role NOT IN ('club_admin', 'superadmin', 'super_admin') THEN
        RAISE EXCEPTION 'Solo el administrador del club puede ejecutar la eliminación definitiva.';
      END IF;

      IF NOT public.is_club_active(v_athlete.club_id) THEN
        RAISE EXCEPTION 'El club debe estar activo para ejecutar esta acción.';
      END IF;
    END IF;
  END IF;

  -- Eliminar parciales de resultados del atleta y resultados asociados
  DELETE FROM public.splits
  WHERE result_id IN (SELECT id FROM public.results WHERE athlete_id = p_athlete_id);

  DELETE FROM public.results WHERE athlete_id = p_athlete_id;
  DELETE FROM public.meet_entries WHERE athlete_id = p_athlete_id;
  DELETE FROM public.training_attendance WHERE athlete_id = p_athlete_id;
  DELETE FROM public.athlete_achievements WHERE athlete_id = p_athlete_id;
  DELETE FROM public.record_transfers
  WHERE source_athlete_id = p_athlete_id OR target_athlete_id = p_athlete_id;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'athlete_club_history') THEN
    EXECUTE 'DELETE FROM public.athlete_club_history WHERE athlete_id = $1' USING p_athlete_id;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'import_conflicts') THEN
    EXECUTE 'DELETE FROM public.import_conflicts WHERE athlete_id = $1' USING p_athlete_id;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = 'relay_swimmers') THEN
    EXECUTE 'DELETE FROM hytek.relay_swimmers WHERE athlete_id = $1' USING p_athlete_id;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = 'meet_entries') THEN
    EXECUTE 'DELETE FROM hytek.meet_entries WHERE athlete_id = $1' USING p_athlete_id;
  END IF;

  -- Limpiar cualquier registro espejo en hytek.athletes si compartiera federación o UUID
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'hytek' AND table_name = 'athletes') THEN
    EXECUTE 'DELETE FROM hytek.athletes WHERE id = $1' USING p_athlete_id;
  END IF;

  -- Eliminar ficha maestra del atleta
  DELETE FROM public.athletes WHERE id = p_athlete_id;

  RETURN jsonb_build_object(
    'deleted', true,
    'athlete_id', p_athlete_id,
    'club_id', v_athlete.club_id,
    'executed_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.forget_athlete_permanently(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.forget_athlete_permanently(uuid) TO authenticated;
