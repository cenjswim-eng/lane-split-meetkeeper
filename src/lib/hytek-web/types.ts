/**
 * Tipos para el Scraper / Crawler de Resultados Web de HY-TEK Meet Manager.
 * Compatible con torneos de FEVEDA, ADAEL y cualquier federación/asociación con Real-Time Results.
 */

export type SwimCourse = "LCM" | "SCM" | "SCY";
export type ResultStatus = "OK" | "DQ" | "NS" | "SCR" | "DFS" | "DNF" | "NT";
export type EventRound = "P" | "F" | "S";

export interface HyTekWebMeetInfo {
  name: string;
  startDate: string | null;
  endDate: string | null;
  location: string | null;
  course: SwimCourse;
  host: string | null;
}

export interface HyTekWebSplit {
  distance: number;
  cumulativeMs: number;
  lapMs: number | null;
  formatted: string;
  splitIndex: number;
}

export interface HyTekWebIndividualResult {
  place: number | null;
  isEqual: boolean;
  swimmerName: string;
  lastName: string;
  firstName: string;
  age: number | null;
  teamCode: string;
  seedTime: string | null;
  seedMs: number | null;
  finalTime: string | null;
  finalMs: number | null;
  status: ResultStatus;
  isDq: boolean;
  reactionTime: string | null;
  splits: HyTekWebSplit[];
}

export interface HyTekWebRelaySwimmer {
  order: number; // 1, 2, 3, 4
  name: string;
  lastName: string;
  firstName: string;
  age: number | null;
  reactionTime: string | null;
}

export interface HyTekWebRelayResult {
  place: number | null;
  isEqual: boolean;
  teamName: string;
  teamCode: string;
  relayLetter: string;
  seedTime: string | null;
  seedMs: number | null;
  finalTime: string | null;
  finalMs: number | null;
  status: ResultStatus;
  isDq: boolean;
  swimmers: HyTekWebRelaySwimmer[];
  splits: HyTekWebSplit[];
}

export interface HyTekWebEvent {
  eventNumber: string;
  title: string;
  gender: "M" | "F" | "X";
  minAge: number | null;
  maxAge: number | null;
  ageText: string | null;
  distance: number;
  stroke: number; // 1: Libre, 2: Dorso, 3: Pecho, 4: Mariposa, 5: Combinado, 6: Relevo Libre, 7: Relevo Medley
  strokeName: string;
  course: SwimCourse;
  round: EventRound;
  roundName: "Prelims" | "Finals" | "Timed Finals";
  isRelay: boolean;
  results: HyTekWebIndividualResult[];
  relayResults: HyTekWebRelayResult[];
  sourceUrl?: string;
  rawHeader?: string;
}

export interface HyTekWebSession {
  sessionNumber: number;
  name: string;
  date: string | null;
  time: string | null;
  eventLinks: {
    eventNumber: string;
    url: string;
    title: string;
    round: EventRound;
  }[];
}

export interface HyTekWebCrawlStats {
  totalEvents: number;
  individualSwims: number;
  relaySwims: number;
  totalSplits: number;
  totalAthletes: number;
  totalTeams: number;
}

export interface HyTekWebCrawlResult {
  meet: HyTekWebMeetInfo;
  sessions: HyTekWebSession[];
  events: HyTekWebEvent[];
  warnings: string[];
  stats: HyTekWebCrawlStats;
  sourceUrl: string;
  crawledAt: string;
}
