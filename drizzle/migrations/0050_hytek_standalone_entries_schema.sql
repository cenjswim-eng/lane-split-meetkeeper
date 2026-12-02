-- 0050_hytek_standalone_entries_schema.sql
-- Migración SQL separada en esquema dedicado `hytek` con las 5 tablas exactas
-- (meets, meet_events, meet_entries, relay_entries, relay_swimmers) sin colisionar
-- con las tablas operativas actuales en `public`.

CREATE SCHEMA IF NOT EXISTS hytek;

-- 1. Configuración del Torneo (Meet Setup)
CREATE TABLE IF NOT EXISTS hytek.meets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id UUID NOT NULL,
  name TEXT NOT NULL,
  location TEXT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  age_up_date DATE NOT NULL, -- Fecha de cálculo de edad (ej. 2026-12-31)
  course CHAR(1) NOT NULL CHECK (course IN ('L', 'S', 'Y')), -- L=50m, S=25m, Y=25y
  max_ind_entries INT DEFAULT 5,
  max_relay_entries INT DEFAULT 2,
  max_entries_per_session INT DEFAULT 3,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Programa de Pruebas (Events)
CREATE TABLE IF NOT EXISTS hytek.meet_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meet_id UUID REFERENCES hytek.meets(id) ON DELETE CASCADE,
  event_number INT NOT NULL,
  session_number INT DEFAULT 1,
  gender CHAR(1) NOT NULL CHECK (gender IN ('M', 'F', 'X')), -- X = Mixto
  min_age INT DEFAULT 0,
  max_age INT DEFAULT 99,
  distance INT NOT NULL, -- 50, 100, 200, 400, 800, 1500
  stroke CHAR(1) NOT NULL CHECK (stroke IN ('A', 'B', 'C', 'D', 'E')), -- A=Libre, B=Espalda, C=Pecho, D=Mariposa, E=Combinado
  is_relay BOOLEAN DEFAULT FALSE,
  qualifying_time_ms INT NULL -- Marca mínima en milisegundos (opcional)
);

-- 3. Inscripciones Individuales (Individual Entries)
CREATE TABLE IF NOT EXISTS hytek.meet_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meet_id UUID REFERENCES hytek.meets(id) ON DELETE CASCADE,
  event_id UUID REFERENCES hytek.meet_events(id) ON DELETE CASCADE,
  athlete_id UUID NOT NULL,
  seed_time_ms INT NULL, -- NULL = NT (No Time)
  seed_course CHAR(1) CHECK (seed_course IN ('L', 'S', 'Y')),
  is_exhibition BOOLEAN DEFAULT FALSE,
  is_bonus BOOLEAN DEFAULT FALSE,
  UNIQUE(event_id, athlete_id)
);

-- 4. Inscripciones de Relevos (Relay Entries)
CREATE TABLE IF NOT EXISTS hytek.relay_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meet_id UUID REFERENCES hytek.meets(id) ON DELETE CASCADE,
  event_id UUID REFERENCES hytek.meet_events(id) ON DELETE CASCADE,
  team_letter CHAR(1) NOT NULL DEFAULT 'A', -- A, B, C...
  seed_time_ms INT NULL,
  seed_course CHAR(1) CHECK (seed_course IN ('L', 'S', 'Y')),
  UNIQUE(event_id, team_letter)
);

-- 5. Integrantes del Relevo (Relay Swimmers - 1 a 4 titulares, 5 a 8 suplentes)
CREATE TABLE IF NOT EXISTS hytek.relay_swimmers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  relay_entry_id UUID REFERENCES hytek.relay_entries(id) ON DELETE CASCADE,
  athlete_id UUID NOT NULL,
  leg_order INT NOT NULL CHECK (leg_order BETWEEN 1 AND 8),
  UNIQUE(relay_entry_id, leg_order)
);

-- Índices de consulta rápida
CREATE INDEX IF NOT EXISTS idx_hytek_meets_club_id ON hytek.meets (club_id);
CREATE INDEX IF NOT EXISTS idx_hytek_meet_events_meet_id ON hytek.meet_events (meet_id, session_number, event_number);
CREATE INDEX IF NOT EXISTS idx_hytek_meet_entries_meet_athlete ON hytek.meet_entries (meet_id, athlete_id);
CREATE INDEX IF NOT EXISTS idx_hytek_relay_entries_meet_event ON hytek.relay_entries (meet_id, event_id);
CREATE INDEX IF NOT EXISTS idx_hytek_relay_swimmers_athlete ON hytek.relay_swimmers (athlete_id);

-- Seguridad RLS en Supabase
ALTER TABLE hytek.meets ENABLE ROW LEVEL SECURITY;
ALTER TABLE hytek.meet_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE hytek.meet_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE hytek.relay_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE hytek.relay_swimmers ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['meets', 'meet_events', 'meet_entries', 'relay_entries', 'relay_swimmers']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON hytek.%I', 'hytek_' || t || '_authenticated', t);
    EXECUTE format(
      'CREATE POLICY %I ON hytek.%I FOR ALL USING (auth.role() = ''authenticated'') WITH CHECK (auth.role() = ''authenticated'')',
      'hytek_' || t || '_authenticated',
      t
    );
  END LOOP;
END $$;
