/**
 * [FASE 1] Tipos TypeScript sincronizados con el esquema SQL Hy-Tek Roster
 * (`hytek.teams` y `hytek.athletes`) y reglas de validación/deduplicación.
 */

export type RosterTeamType = 'CLUB' | 'SCHOOL' | 'UNATTACHED' | 'NATIONAL';
export type RosterAthleteGender = 'M' | 'F';
export type RosterAthleteStatus = 'ACTIVE' | 'INACTIVE' | 'GRADUATED';

export interface RosterTeam {
  id: string;
  team_code: string; // Máx 5 chars, mayúsculas (ej. 'JSWIM', 'UN')
  name: string; // Máx 30 chars (Nombre oficial HY3)
  short_name: string; // Máx 16 chars (Heat sheets y tableros)
  lsc_code: string; // Máx 4 chars (ej. 'LAR')
  country_code: string; // 3 chars ISO/FINA (ej. 'VEN')
  team_type: RosterTeamType;
  head_coach?: string | null;
  email?: string | null;
  phone?: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CreateRosterTeamInput {
  team_code: string;
  name: string;
  short_name?: string;
  lsc_code?: string;
  country_code?: string;
  team_type?: RosterTeamType;
  head_coach?: string | null;
  email?: string | null;
  phone?: string | null;
  is_active?: boolean;
}

export interface RosterAthlete {
  id: string;
  team_id: string | null; // NULL o equipo 'UN' = Independiente (Unattached)
  first_name: string; // Máx 20 chars
  last_name: string; // Máx 20 chars
  middle_initial?: string | null; // Máx 1 char
  preferred_name?: string | null; // Máx 20 chars
  gender: RosterAthleteGender;
  birth_date: string; // YYYY-MM-DD
  federation_id?: string | null; // Máx 14 chars único
  country_code: string; // 3 chars (default 'VEN')
  is_unattached: boolean;
  status: RosterAthleteStatus;
  created_at?: string;
  updated_at?: string;
}

export interface CreateRosterAthleteInput {
  team_id?: string | null;
  first_name: string;
  last_name: string;
  middle_initial?: string | null;
  preferred_name?: string | null;
  gender: RosterAthleteGender;
  birth_date: string;
  federation_id?: string | null;
  country_code?: string;
  is_unattached?: boolean;
  status?: RosterAthleteStatus;
}

export type DuplicateResolutionAction = 'update' | 'transfer' | 'cancel';

export interface DuplicateAthleteCheckResult {
  isDuplicate: boolean;
  matchType: 'exact_federation_id' | 'exact_name_dob' | 'fuzzy_name_dob' | 'none';
  similarity: number; // 0..1
  existingAthlete: RosterAthlete | null;
  suggestedActions: DuplicateResolutionAction[];
  reason?: string;
}

export interface RosterTransferInput {
  athleteId: string;
  targetTeamId: string | null;
  targetTeamCode?: string | null;
  markUnattached?: boolean;
}

export interface RosterCategoryInfo {
  currentAge: number | null;
  ageAtDec31: number | null;
  seasonYear: number;
  categoryLabel: string;
  ageGroupCode: string;
}
