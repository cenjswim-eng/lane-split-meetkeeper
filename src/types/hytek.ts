/**
 * [FASE 1] Tipos estrictos de torneos, pruebas, inscripciones y validación Hy-Tek (MM / TM)
 */

export type CourseType = 'L' | 'S' | 'Y'; // L=50m, S=25m, Y=25y
export type GenderType = 'M' | 'F' | 'X'; // X = Mixto
export type AthleteGender = 'M' | 'F';
export type StrokeCode = 'A' | 'B' | 'C' | 'D' | 'E'; // A=Libre, B=Espalda, C=Pecho, D=Mariposa, E=Combinado

export const STROKE_LABELS: Record<StrokeCode, string> = {
  A: 'Libre',
  B: 'Espalda',
  C: 'Pecho',
  D: 'Mariposa',
  E: 'Combinado',
};

export interface Meet {
  id: string;
  club_id: string;
  name: string;
  location: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  age_up_date: string; // YYYY-MM-DD
  course: CourseType;
  max_ind_entries: number;
  max_relay_entries: number;
  max_entries_per_session: number;
}

export interface MeetEvent {
  id: string;
  meet_id: string;
  event_number: number;
  session_number: number;
  gender: GenderType;
  min_age: number;
  max_age: number;
  distance: number;
  stroke: StrokeCode;
  is_relay: boolean;
  qualifying_time_ms: number | null;
}

export interface AthleteProfile {
  id: string;
  first_name: string;
  last_name: string;
  gender: AthleteGender;
  birth_date: string; // YYYY-MM-DD
  federation_id?: string | null;
}

export interface MeetEntry {
  id: string;
  meet_id: string;
  event_id: string;
  athlete_id: string;
  seed_time_ms: number | null; // null = NT
  seed_course: CourseType;
  is_custom_time: boolean;
  is_exhibition: boolean;
  is_bonus: boolean;
}

export interface RelaySwimmer {
  id?: string;
  relay_entry_id?: string;
  athlete_id: string;
  leg_order: number; // 1-4 Titulares, 5-8 Suplentes
}

export interface RelayEntry {
  id: string;
  meet_id: string;
  event_id: string;
  team_letter: string; // 'A', 'B', 'C'...
  seed_time_ms: number | null;
  seed_course: CourseType;
  swimmers: RelaySwimmer[];
}

export interface HistoricalBestTime {
  athlete_id: string;
  distance: number;
  stroke: StrokeCode;
  course: CourseType;
  time_ms: number;
  achieved_at: string;
}

export interface ValidationIssue {
  code:
    | 'AGE_OUT_OF_RANGE'
    | 'GENDER_MISMATCH'
    | 'MAX_IND_EXCEEDED'
    | 'MAX_RELAY_EXCEEDED'
    | 'MAX_SESSION_EXCEEDED'
    | 'QUALIFYING_TIME_NOT_MET'
    | 'RELAY_INCOMPLETE'
    | 'RELAY_DUPLICATE_SWIMMER'
    | 'DUPLICATE_ENTRY';
  severity: 'error' | 'warning';
  message: string;
}

export interface ValidationResult {
  isValid: boolean; // false solo si hay al menos un issue con severity === 'error'
  issues: ValidationIssue[];
}

// Alias de compatibilidad para componentes y módulos internos existentes
export type HytekCourse = CourseType;
export type HytekStroke = StrokeCode;
export type HytekEventGender = GenderType;
export type HytekAthleteGender = AthleteGender;
export type HytekRelayLetter = string;

export interface HytekMeet extends Omit<Meet, 'location'> {
  location: string | null;
  team_code?: string;
  team_name?: string;
}

export type HytekMeetEvent = MeetEvent;

export interface HytekAthleteProfile extends Omit<AthleteProfile, 'gender' | 'birth_date'> {
  gender: AthleteGender | null;
  birth_date: string | null;
  team_code?: string | null;
}

export interface HytekMeetEntry extends Omit<MeetEntry, 'is_custom_time'> {
  is_custom_time?: boolean;
}

export type HytekRelaySwimmer = RelaySwimmer;
export type HytekRelayEntry = RelayEntry;

export interface HytekHistoricalBestMark {
  athlete_id: string;
  distance: number;
  stroke: StrokeCode | number;
  course: CourseType | 'LCM' | 'SCM' | 'SCY';
  final_time_ms: number | null;
  is_dq?: boolean | null;
  is_relay?: boolean | null;
  meet_date?: string | null;
}
