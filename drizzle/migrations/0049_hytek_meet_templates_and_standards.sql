-- Migración 0049: Plantillas Maestras, Estándares de Tiempo y Metadatos de Sesiones Hy-Tek
-- Tablas cubiertas: meet_templates (templates), time_standards, meet_seeding_sessions (sessions), events, meets

CREATE TABLE IF NOT EXISTS public.meet_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL,
  description text,
  category_label text,
  course text NOT NULL DEFAULT 'SCM' CHECK (course IN ('LCM', 'SCM', 'SCY')),
  lanes_count integer NOT NULL DEFAULT 8 CHECK (lanes_count IN (6, 8, 10)),
  scoring_rules jsonb NOT NULL DEFAULT '{"individual":[9,7,6,5,4,3,2,1],"relay":[18,14,12,10,8,6,4,2]}'::jsonb,
  sessions jsonb NOT NULL DEFAULT '[]'::jsonb,
  events jsonb NOT NULL DEFAULT '[]'::jsonb,
  time_standards jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_preset boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS meet_templates_owner_idx ON public.meet_templates (owner_id, updated_at DESC);

ALTER TABLE public.meet_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS meet_templates_select_own ON public.meet_templates;
CREATE POLICY meet_templates_select_own ON public.meet_templates
  FOR SELECT USING (owner_id = auth.uid() OR is_preset = true);

DROP POLICY IF EXISTS meet_templates_insert_own ON public.meet_templates;
CREATE POLICY meet_templates_insert_own ON public.meet_templates
  FOR INSERT WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS meet_templates_update_own ON public.meet_templates;
CREATE POLICY meet_templates_update_own ON public.meet_templates
  FOR UPDATE USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS meet_templates_delete_own ON public.meet_templates;
CREATE POLICY meet_templates_delete_own ON public.meet_templates
  FOR DELETE USING (owner_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.time_standards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  meet_id uuid REFERENCES public.meets(id) ON DELETE CASCADE,
  template_id uuid REFERENCES public.meet_templates(id) ON DELETE CASCADE,
  name text NOT NULL,
  standard_code text,
  distance integer NOT NULL CHECK (distance > 0),
  stroke integer NOT NULL CHECK (stroke BETWEEN 1 AND 7),
  course text NOT NULL CHECK (course IN ('LCM', 'SCM', 'SCY')),
  gender text CHECK (gender IN ('M', 'F', 'X')),
  min_age integer,
  max_age integer,
  min_time_ms integer CHECK (min_time_ms IS NULL OR min_time_ms > 0),
  max_time_ms integer CHECK (max_time_ms IS NULL OR max_time_ms > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS time_standards_lookup_idx
  ON public.time_standards (owner_id, meet_id, distance, stroke, course, gender);

ALTER TABLE public.time_standards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS time_standards_all_own ON public.time_standards;
CREATE POLICY time_standards_all_own ON public.time_standards
  FOR ALL USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

-- Extender sesiones con título, fecha, hora de inicio e intervalo entre series para cálculo de timeline
ALTER TABLE public.meet_seeding_sessions
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS session_date date,
  ADD COLUMN IF NOT EXISTS start_time text NOT NULL DEFAULT '09:00',
  ADD COLUMN IF NOT EXISTS interval_seconds integer NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS estimated_duration_seconds integer NOT NULL DEFAULT 0;

-- Extender pruebas con marcas mínimas / máximas directas
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS min_time_ms integer,
  ADD COLUMN IF NOT EXISTS max_time_ms integer;
