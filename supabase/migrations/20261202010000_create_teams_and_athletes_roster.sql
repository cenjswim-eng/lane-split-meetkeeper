-- [FASE 1] Migración SQL para Equipos (Teams) y Plantillas de Atletas (Roster)
-- Compatible con límites de caracteres Hy-Tek Meet Manager / Team Manager (C1 / D1)
-- Usa el esquema dedicado `hytek` para evitar conflictos con `public.teams` y `public.athletes`.

CREATE SCHEMA IF NOT EXISTS hytek;

-- 1. Clubes / Equipos (Registro C1)
CREATE TABLE IF NOT EXISTS hytek.teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_code VARCHAR(5) NOT NULL CHECK (team_code = UPPER(team_code) AND team_code ~ '^[A-Z0-9]{1,5}$'),
  name VARCHAR(30) NOT NULL, -- Nombre oficial HY3
  short_name VARCHAR(16) NOT NULL, -- Nombre para heat sheets y tableros
  lsc_code VARCHAR(4) NOT NULL DEFAULT 'LAR', -- Código de Asociación/Estado
  country_code CHAR(3) NOT NULL DEFAULT 'VEN' CHECK (country_code ~ '^[A-Z]{3}$'),
  team_type TEXT NOT NULL DEFAULT 'CLUB' CHECK (team_type IN ('CLUB', 'SCHOOL', 'UNATTACHED', 'NATIONAL')),
  head_coach TEXT,
  email TEXT,
  phone TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (team_code, lsc_code)
);

-- 2. Atletas del Roster (Registro D1)
CREATE TABLE IF NOT EXISTS hytek.athletes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID REFERENCES hytek.teams(id) ON DELETE SET NULL, -- NULL o equipo UN = Independiente
  first_name VARCHAR(20) NOT NULL,
  last_name VARCHAR(20) NOT NULL,
  middle_initial CHAR(1),
  preferred_name VARCHAR(20),
  gender CHAR(1) NOT NULL CHECK (gender IN ('M', 'F')),
  birth_date DATE NOT NULL,
  federation_id VARCHAR(14) UNIQUE, -- Cédula o Código FEVEDA/USA-S
  country_code CHAR(3) NOT NULL DEFAULT 'VEN' CHECK (country_code ~ '^[A-Z]{3}$'),
  is_unattached BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'GRADUATED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índices para búsqueda rápida, deduplicación y transferencia
CREATE INDEX IF NOT EXISTS idx_hytek_teams_code ON hytek.teams (team_code);
CREATE INDEX IF NOT EXISTS idx_hytek_athletes_team_id ON hytek.athletes (team_id);
CREATE INDEX IF NOT EXISTS idx_hytek_athletes_name_dob ON hytek.athletes (LOWER(last_name), LOWER(first_name), birth_date);
CREATE INDEX IF NOT EXISTS idx_hytek_athletes_federation_id ON hytek.athletes (federation_id) WHERE federation_id IS NOT NULL;

-- Row Level Security (Supabase)
ALTER TABLE hytek.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE hytek.athletes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hytek_teams_authenticated ON hytek.teams;
CREATE POLICY hytek_teams_authenticated ON hytek.teams
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS hytek_athletes_authenticated ON hytek.athletes;
CREATE POLICY hytek_athletes_authenticated ON hytek.athletes
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
