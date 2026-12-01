-- 0047_federative_hierarchy_and_dedup.sql
-- Jerarquía federativa estricta (Federación -> Estado -> Asociación -> Club -> Atleta -> Resultados),
-- historial de clubes sin duplicación de perfiles, cola de conflictos y control anti-duplicados.

-- =====================================================================
-- 1. JERARQUÍA FEDERATIVA: federations -> states -> associations
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.federations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL UNIQUE,
  country text NOT NULL DEFAULT 'VEN',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL,
  federation_id uuid NOT NULL REFERENCES public.federations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (federation_id, code)
);

CREATE TABLE IF NOT EXISTS public.associations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL,
  state_id uuid NOT NULL REFERENCES public.states(id) ON DELETE RESTRICT,
  federation_id uuid NOT NULL REFERENCES public.federations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (federation_id, code)
);

-- Garantizar que cualquier asociación herede federation_id de su estado si difiere
CREATE OR REPLACE FUNCTION public.enforce_association_hierarchy()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_fed uuid;
BEGIN
  SELECT federation_id INTO v_fed FROM public.states WHERE id = NEW.state_id;
  IF v_fed IS NOT NULL THEN
    NEW.federation_id := v_fed;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_association_hierarchy ON public.associations;
CREATE TRIGGER trg_enforce_association_hierarchy
BEFORE INSERT OR UPDATE ON public.associations
FOR EACH ROW EXECUTE FUNCTION public.enforce_association_hierarchy();

-- Seed inicial FEVEDA + Estados + Asociaciones oficiales
INSERT INTO public.federations (code, name, country)
VALUES ('FEVEDA', 'Federación Venezolana de Deportes Acuáticos', 'VEN')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

WITH fed AS (SELECT id FROM public.federations WHERE code = 'FEVEDA' LIMIT 1)
INSERT INTO public.states (federation_id, code, name)
SELECT fed.id, s.code, s.name
FROM fed
CROSS JOIN (VALUES
  ('LAR', 'Lara'),
  ('MIR', 'Miranda'),
  ('DC',  'Distrito Capital'),
  ('CAR', 'Carabobo'),
  ('ANZ', 'Anzoátegui'),
  ('ARA', 'Aragua'),
  ('BOL', 'Bolívar'),
  ('FAL', 'Falcón'),
  ('MER', 'Mérida'),
  ('POR', 'Portuguesa'),
  ('TAC', 'Táchira'),
  ('YAR', 'Yaracuy'),
  ('ZUL', 'Zulia'),
  ('NAC', 'Nacional')
) AS s(code, name)
ON CONFLICT (federation_id, code) DO NOTHING;

WITH fed AS (SELECT id FROM public.federations WHERE code = 'FEVEDA' LIMIT 1)
INSERT INTO public.associations (federation_id, state_id, code, name)
SELECT fed.id, st.id, a.code, a.name
FROM fed
JOIN (VALUES
  ('LAR', 'ADAEL',      'Asociación de Deportes Acuáticos del Estado Lara'),
  ('MIR', 'ADAEM',      'Asociación de Deportes Acuáticos del Estado Miranda'),
  ('DC',  'ADADC',      'Asociación de Deportes Acuáticos de Distrito Capital'),
  ('CAR', 'ADAC',       'Asociación de Deportes Acuáticos del Estado Carabobo'),
  ('ANZ', 'ADAANZ',     'Asociación de Deportes Acuáticos del Estado Anzoátegui'),
  ('ARA', 'ADAA',       'Asociación de Deportes Acuáticos del Estado Aragua'),
  ('BOL', 'ADABOLIVAR', 'Asociación de Deportes Acuáticos del Estado Bolívar'),
  ('FAL', 'ADAFA',      'Asociación de Deportes Acuáticos del Estado Falcón'),
  ('MER', 'ASODAMER',   'Asociación de Deportes Acuáticos del Estado Mérida'),
  ('POR', 'ADAPOR',     'Asociación de Deportes Acuáticos del Estado Portuguesa'),
  ('TAC', 'ADAT',       'Asociación de Deportes Acuáticos del Estado Táchira'),
  ('YAR', 'ADAY',       'Asociación de Deportes Acuáticos del Estado Yaracuy'),
  ('ZUL', 'ADAZU',      'Asociación de Deportes Acuáticos del Estado Zulia'),
  ('NAC', 'FEVEDA',     'Federación Venezolana de Deportes Acuáticos')
) AS a(state_code, code, name) ON true
JOIN public.states st ON st.federation_id = fed.id AND st.code = a.state_code
ON CONFLICT (federation_id, code) DO NOTHING;

-- RLS lectura pública y escritura autenticada para catálogos federativos
GRANT SELECT ON public.federations, public.states, public.associations TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.federations, public.states, public.associations TO authenticated;
GRANT ALL ON public.federations, public.states, public.associations TO service_role;

ALTER TABLE public.federations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.associations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "federations_read" ON public.federations;
CREATE POLICY "federations_read" ON public.federations FOR SELECT TO public USING (true);
DROP POLICY IF EXISTS "states_read" ON public.states;
CREATE POLICY "states_read" ON public.states FOR SELECT TO public USING (true);
DROP POLICY IF EXISTS "associations_read" ON public.associations;
CREATE POLICY "associations_read" ON public.associations FOR SELECT TO public USING (true);

-- =====================================================================
-- 2. EXTENSIÓN DE CLUBES (clubs): código + herencia estricta
-- =====================================================================

ALTER TABLE public.clubs
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS association_id uuid REFERENCES public.associations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS state_id uuid REFERENCES public.states(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS federation_id uuid REFERENCES public.federations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS affiliation_status text NOT NULL DEFAULT 'afiliado';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clubs_affiliation_status_check'
  ) THEN
    ALTER TABLE public.clubs
      ADD CONSTRAINT clubs_affiliation_status_check
      CHECK (affiliation_status IN ('afiliado', 'pendiente_de_asignacion'));
  END IF;
END $$;

UPDATE public.clubs
SET code = COALESCE(NULLIF(btrim(code), ''), NULLIF(btrim(team_code), ''))
WHERE code IS NULL AND team_code IS NOT NULL;

-- Trigger: un club siempre hereda state_id y federation_id de su association_id
CREATE OR REPLACE FUNCTION public.enforce_club_hierarchy()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_state uuid;
  v_fed uuid;
BEGIN
  IF NEW.code IS NULL AND NEW.team_code IS NOT NULL THEN
    NEW.code := upper(btrim(NEW.team_code));
  ELSIF NEW.team_code IS NULL AND NEW.code IS NOT NULL THEN
    NEW.team_code := upper(btrim(NEW.code));
  END IF;

  IF NEW.association_id IS NOT NULL THEN
    SELECT state_id, federation_id INTO v_state, v_fed
    FROM public.associations
    WHERE id = NEW.association_id;
    IF v_state IS NOT NULL THEN NEW.state_id := v_state; END IF;
    IF v_fed IS NOT NULL THEN NEW.federation_id := v_fed; END IF;
    IF NEW.affiliation_status IS NULL OR NEW.affiliation_status = 'pendiente_de_asignacion' THEN
      NEW.affiliation_status := 'afiliado';
    END IF;
  ELSIF NEW.federation_id IS NULL THEN
    SELECT id INTO v_fed FROM public.federations WHERE code = 'FEVEDA' LIMIT 1;
    NEW.federation_id := v_fed;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_club_hierarchy ON public.clubs;
CREATE TRIGGER trg_enforce_club_hierarchy
BEFORE INSERT OR UPDATE ON public.clubs
FOR EACH ROW EXECUTE FUNCTION public.enforce_club_hierarchy();

CREATE INDEX IF NOT EXISTS idx_clubs_hierarchy ON public.clubs(federation_id, state_id, association_id);
CREATE INDEX IF NOT EXISTS idx_clubs_code ON public.clubs(upper(code));

-- =====================================================================
-- 3. EXTENSIÓN DE ATLETAS (athletes) + HISTORIAL DE CLUBES
-- =====================================================================

ALTER TABLE public.athletes
  ADD COLUMN IF NOT EXISTS federation_id_number text,
  ADD COLUMN IF NOT EXISTS federation_id_ref uuid REFERENCES public.federations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS current_club_id uuid REFERENCES public.clubs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS club_history jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'athletes' AND column_name = 'normalized_full_name'
  ) THEN
    ALTER TABLE public.athletes
      ADD COLUMN normalized_full_name text GENERATED ALWAYS AS (
        upper(btrim(regexp_replace(
          translate(coalesce(first_name, '') || ' ' || coalesce(last_name, ''),
                    'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'),
          '[^a-zA-Z0-9 ]+', ' ', 'g'
        )))
      ) STORED;
  END IF;
END $$;

UPDATE public.athletes
SET federation_id_number = upper(btrim(federation_id))
WHERE federation_id_number IS NULL AND federation_id IS NOT NULL AND btrim(federation_id) <> '';

UPDATE public.athletes
SET current_club_id = club_id
WHERE current_club_id IS NULL AND club_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_athletes_fed_id_number_unique
  ON public.athletes (owner_id, federation_id_ref, upper(btrim(federation_id_number)))
  WHERE federation_id_number IS NOT NULL AND btrim(federation_id_number) <> '' AND federation_id_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_athletes_norm_full_birth
  ON public.athletes (normalized_full_name, birth_date);

-- Tabla de historial de cambios de club sin duplicar perfiles
CREATE TABLE IF NOT EXISTS public.athlete_club_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid,
  athlete_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  club_code text,
  from_date date NOT NULL DEFAULT CURRENT_DATE,
  to_date date,
  reason text NOT NULL DEFAULT 'importacion',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_athlete_club_history_athlete
  ON public.athlete_club_history(athlete_id, from_date DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.athlete_club_history TO authenticated;
GRANT ALL ON public.athlete_club_history TO service_role;
ALTER TABLE public.athlete_club_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "athlete_club_history_owner" ON public.athlete_club_history;
CREATE POLICY "athlete_club_history_owner" ON public.athlete_club_history
  FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- =====================================================================
-- 4. EXTENSIÓN DE RESULTADOS (results) Y ANTI-DUPLICADOS COMPUESTO
-- =====================================================================

ALTER TABLE public.results
  ADD COLUMN IF NOT EXISTS club_id_at_meet uuid REFERENCES public.clubs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS meet_name text,
  ADD COLUMN IF NOT EXISTS meet_date date,
  ADD COLUMN IF NOT EXISTS event_code text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_results_federative_dedup
  ON public.results (athlete_id, meet_date, event_code, course, round)
  WHERE meet_date IS NOT NULL AND event_code IS NOT NULL AND course IS NOT NULL AND round IS NOT NULL;

-- =====================================================================
-- 5. COLA DE CONFLICTOS DE IMPORTACIÓN (import_conflicts)
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.import_conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid,
  conflict_type text NOT NULL CHECK (conflict_type IN ('birth_date_mismatch', 'pending_club_assignment', 'identity_ambiguity')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved_keep_existing', 'resolved_use_incoming', 'resolved_club_assigned', 'dismissed')),
  athlete_id uuid REFERENCES public.athletes(id) ON DELETE CASCADE,
  club_id uuid REFERENCES public.clubs(id) ON DELETE CASCADE,
  existing_value text,
  incoming_value text,
  message text NOT NULL,
  incoming_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_conflicts_pending
  ON public.import_conflicts(owner_id, status, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.import_conflicts TO authenticated;
GRANT ALL ON public.import_conflicts TO service_role;
ALTER TABLE public.import_conflicts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "import_conflicts_owner" ON public.import_conflicts;
CREATE POLICY "import_conflicts_owner" ON public.import_conflicts
  FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- =====================================================================
-- 6. RPC PARA RESOLVER CONFLICTOS MANUALMENTE
-- =====================================================================

CREATE OR REPLACE FUNCTION public.resolve_import_conflict(
  p_conflict_id uuid,
  p_action text,
  p_association_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_conf public.import_conflicts;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para resolver conflictos.';
  END IF;

  SELECT * INTO v_conf
  FROM public.import_conflicts
  WHERE id = p_conflict_id AND (owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conflicto no encontrado o sin permisos.';
  END IF;

  IF v_conf.conflict_type = 'birth_date_mismatch' THEN
    IF p_action = 'use_incoming' AND v_conf.athlete_id IS NOT NULL AND v_conf.incoming_value IS NOT NULL THEN
      UPDATE public.athletes
      SET birth_date = v_conf.incoming_value::date
      WHERE id = v_conf.athlete_id;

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
      WHERE id = v_conf.club_id;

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

-- =====================================================================
-- 7. VISTA JERÁRQUICA DE REPORTES (Federación -> Estado -> Asociación -> Club -> Atleta)
-- =====================================================================

CREATE OR REPLACE VIEW public.v_hierarchical_results AS
SELECT
  r.id AS result_id,
  r.owner_id,
  r.final_time_ms,
  r.seed_time_ms,
  r.status,
  r.round,
  r.course,
  r.place,
  coalesce(r.meet_name, m.name) AS meet_name,
  coalesce(r.meet_date, m.start_date) AS meet_date,
  coalesce(r.event_code, e.distance::text || '_' || e.stroke::text) AS event_code,
  e.distance,
  e.stroke,
  a.id AS athlete_id,
  a.first_name,
  a.last_name,
  a.normalized_full_name,
  a.birth_date,
  a.gender,
  a.federation_id_number,
  c.id AS club_id,
  coalesce(c.code, c.team_code) AS club_code,
  c.name AS club_name,
  c.affiliation_status,
  assoc.id AS association_id,
  assoc.code AS association_code,
  assoc.name AS association_name,
  st.id AS state_id,
  st.code AS state_code,
  st.name AS state_name,
  fed.id AS federation_id,
  fed.code AS federation_code,
  fed.name AS federation_name
FROM public.results r
JOIN public.athletes a ON a.id = r.athlete_id
LEFT JOIN public.meets m ON m.id = r.meet_id
LEFT JOIN public.events e ON e.id = r.event_id
LEFT JOIN public.clubs c ON c.id = coalesce(r.club_id_at_meet, a.current_club_id, a.club_id)
LEFT JOIN public.associations assoc ON assoc.id = c.association_id
LEFT JOIN public.states st ON st.id = c.state_id
LEFT JOIN public.federations fed ON fed.id = c.federation_id;

GRANT SELECT ON public.v_hierarchical_results TO authenticated;
