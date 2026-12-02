-- [FASE 1] Migración del módulo de Inscripciones Hy-Tek Meet Manager / Team Manager
-- Crea esquema dedicado `hytek` con meets, meet_events, meet_entries, relay_entries y relay_swimmers,
-- índices de rendimiento, restricciones CHECK / UNIQUE y políticas RLS.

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
  max_ind_entries INT NOT NULL DEFAULT 5 CHECK (max_ind_entries >= 0),
  max_relay_entries INT NOT NULL DEFAULT 2 CHECK (max_relay_entries >= 0),
  max_entries_per_session INT NOT NULL DEFAULT 3 CHECK (max_entries_per_session >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

-- 2. Programa de Pruebas (Events)
CREATE TABLE IF NOT EXISTS hytek.meet_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meet_id UUID NOT NULL REFERENCES hytek.meets(id) ON DELETE CASCADE,
  event_number INT NOT NULL CHECK (event_number > 0),
  session_number INT NOT NULL DEFAULT 1 CHECK (session_number > 0),
  gender CHAR(1) NOT NULL CHECK (gender IN ('M', 'F', 'X')), -- X = Mixto
  min_age INT NOT NULL DEFAULT 0 CHECK (min_age >= 0),
  max_age INT NOT NULL DEFAULT 99 CHECK (max_age >= min_age),
  distance INT NOT NULL CHECK (distance > 0), -- 25, 50, 100, 200, 400, 800, 1500
  stroke CHAR(1) NOT NULL CHECK (stroke IN ('A', 'B', 'C', 'D', 'E')), -- A=Libre, B=Espalda, C=Pecho, D=Mariposa, E=Combinado
  is_relay BOOLEAN NOT NULL DEFAULT FALSE,
  qualifying_time_ms INT NULL CHECK (qualifying_time_ms IS NULL OR qualifying_time_ms > 0),
  UNIQUE (meet_id, event_number)
);

-- 3. Inscripciones Individuales (Individual Entries)
CREATE TABLE IF NOT EXISTS hytek.meet_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meet_id UUID NOT NULL REFERENCES hytek.meets(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES hytek.meet_events(id) ON DELETE CASCADE,
  athlete_id UUID NOT NULL,
  seed_time_ms INT NULL CHECK (seed_time_ms IS NULL OR seed_time_ms > 0), -- NULL = NT
  seed_course CHAR(1) CHECK (seed_course IN ('L', 'S', 'Y')),
  is_exhibition BOOLEAN NOT NULL DEFAULT FALSE,
  is_bonus BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, athlete_id)
);

-- 4. Inscripciones de Relevos (Relay Entries)
CREATE TABLE IF NOT EXISTS hytek.relay_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meet_id UUID NOT NULL REFERENCES hytek.meets(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES hytek.meet_events(id) ON DELETE CASCADE,
  team_letter CHAR(1) NOT NULL DEFAULT 'A' CHECK (team_letter IN ('A', 'B', 'C', 'D')),
  seed_time_ms INT NULL CHECK (seed_time_ms IS NULL OR seed_time_ms > 0),
  seed_course CHAR(1) CHECK (seed_course IN ('L', 'S', 'Y')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, team_letter)
);

-- 5. Integrantes del Relevo (Relay Swimmers - 1 a 4 titulares, 5 a 8 suplentes)
CREATE TABLE IF NOT EXISTS hytek.relay_swimmers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  relay_entry_id UUID NOT NULL REFERENCES hytek.relay_entries(id) ON DELETE CASCADE,
  athlete_id UUID NOT NULL,
  leg_order INT NOT NULL CHECK (leg_order BETWEEN 1 AND 8),
  UNIQUE (relay_entry_id, leg_order),
  UNIQUE (relay_entry_id, athlete_id)
);

-- Índices para validación y consultas rápidas
CREATE INDEX IF NOT EXISTS idx_hytek_meets_club ON hytek.meets (club_id, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_hytek_events_meet_session ON hytek.meet_events (meet_id, session_number, event_number);
CREATE INDEX IF NOT EXISTS idx_hytek_entries_meet_athlete ON hytek.meet_entries (meet_id, athlete_id);
CREATE INDEX IF NOT EXISTS idx_hytek_entries_event ON hytek.meet_entries (event_id);
CREATE INDEX IF NOT EXISTS idx_hytek_relays_meet_event ON hytek.relay_entries (meet_id, event_id);
CREATE INDEX IF NOT EXISTS idx_hytek_relay_swimmers_athlete ON hytek.relay_swimmers (athlete_id);

-- Row Level Security (Supabase)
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
