/**
 * [FASE 1] Tipos estrictos de torneos, pruebas e inscripciones Hy-Tek (MM / TM)
 */

export type HytekCourse = 'L' | 'S' | 'Y'; // L=50m (LCM), S=25m (SCM), Y=25yd (SCY)
export type HytekStroke = 'A' | 'B' | 'C' | 'D' | 'E'; // A=Libre, B=Espalda, C=Pecho, D=Mariposa, E=Combinado
export type HytekEventGender = 'M' | 'F' | 'X';
export type HytekAthleteGender = 'M' | 'F';
export type HytekRelayLetter = 'A' | 'B' | 'C' | 'D';

export interface HytekMeet {
  id: string;
  club_id: string;
  name: string;
  location: string | null;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  age_up_date: string; // YYYY-MM-DD
  course: HytekCourse;
  max_ind_entries: number;
  max_relay_entries: number;
  max_entries_per_session: number;
  team_code?: string;
  team_name?: string;
}

export interface HytekMeetEvent {
  id: string;
  meet_id: string;
  event_number: number;
  session_number: number;
  gender: HytekEventGender;
  min_age: number;
  max_age: number;
  distance: number;
  stroke: HytekStroke;
  is_relay: boolean;
  qualifying_time_ms: number | null;
}

export interface HytekAthleteProfile {
  id: string;
  first_name: string;
  last_name: string;
  gender: HytekAthleteGender | null;
  birth_date: string | null;
  federation_id?: string | null;
  team_code?: string | null;
}

export interface HytekMeetEntry {
  id: string;
  meet_id: string;
  event_id: string;
  athlete_id: string;
  seed_time_ms: number | null; // NULL = NT
  seed_course: HytekCourse;
  is_custom_time?: boolean;
  is_exhibition: boolean;
  is_bonus: boolean;
}

export interface HytekRelaySwimmer {
  id?: string;
  relay_entry_id: string;
  athlete_id: string;
  leg_order: number; // 1..4 titulares, 5..8 suplentes
}

export interface HytekRelayEntry {
  id: string;
  meet_id: string;
  event_id: string;
  team_letter: HytekRelayLetter;
  seed_time_ms: number | null;
  seed_course: HytekCourse;
  swimmers?: HytekRelaySwimmer[];
}

export interface HytekHistoricalBestMark {
  athlete_id: string;
  distance: number;
  stroke: HytekStroke | number;
  course: HytekCourse | 'LCM' | 'SCM' | 'SCY';
  final_time_ms: number | null;
  is_dq?: boolean | null;
  is_relay?: boolean | null;
  meet_date?: string | null;
}
