import type {
  AthleteProfile,
  CourseType,
  HistoricalBestTime,
  Meet,
  MeetEntry,
  MeetEvent,
  RelayEntry,
  ValidationIssue,
  ValidationResult,
} from '../../types/hytek.ts';
import { formatTimeMs } from './timeUtils.ts';

/**
 * 1. Calcula la edad exacta del atleta al Age-Up Date del torneo.
 */
export function calculateAgeUp(birthDate: string, ageUpDate: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ay, am, ad] = ageUpDate.split('-').map(Number);

  let age = ay - by;
  if (am < bm || (am === bm && ad < bd)) {
    age--;
  }
  return age;
}

/**
 * 2. Resuelve automáticamente el Seed Time del atleta para una prueba.
 * Prioriza el mejor tiempo histórico en la misma piscina del torneo.
 * Si no existe marca, retorna null (NT).
 */
export function resolveAutoSeedTime(
  athleteId: string,
  event: MeetEvent,
  meetCourse: CourseType,
  historicalTimes: HistoricalBestTime[],
  manualOverrideMs?: number | null
): { seed_time_ms: number | null; seed_course: CourseType; is_custom_time: boolean } {
  if (manualOverrideMs !== undefined) {
    return {
      seed_time_ms: manualOverrideMs,
      seed_course: meetCourse,
      is_custom_time: true,
    };
  }

  const matchingTimes = historicalTimes.filter(
    (t) =>
      t.athlete_id === athleteId &&
      t.distance === event.distance &&
      t.stroke === event.stroke &&
      t.course === meetCourse &&
      t.time_ms > 0
  );

  if (matchingTimes.length === 0) {
    return {
      seed_time_ms: null, // NT
      seed_course: meetCourse,
      is_custom_time: false,
    };
  }

  const best = matchingTimes.reduce((min, curr) =>
    curr.time_ms < min.time_ms ? curr : min
  );

  return {
    seed_time_ms: best.time_ms,
    seed_course: best.course,
    is_custom_time: false,
  };
}

/**
 * 3. Valida una inscripción INDIVIDUAL antes de guardarla.
 */
export function validateIndividualEntry(params: {
  meet: Meet;
  event: MeetEvent;
  athlete: AthleteProfile;
  seedTimeMs: number | null;
  existingEntries: MeetEntry[];
  existingRelays: RelayEntry[];
  allEvents: MeetEvent[];
  isUpdatingExisting?: boolean;
}): ValidationResult {
  const {
    meet,
    event,
    athlete,
    seedTimeMs,
    existingEntries,
    existingRelays,
    allEvents,
    isUpdatingExisting = false,
  } = params;

  const issues: ValidationIssue[] = [];
  const eventMap = new Map(allEvents.map((e) => [e.id, e]));

  const alreadyEntered = existingEntries.some(
    (e) => e.athlete_id === athlete.id && e.event_id === event.id
  );
  if (alreadyEntered && !isUpdatingExisting) {
    issues.push({
      code: 'DUPLICATE_ENTRY',
      severity: 'error',
      message: `${athlete.first_name} ${athlete.last_name} ya está inscrito en la prueba #${event.event_number}.`,
    });
  }

  const ageAtMeet = calculateAgeUp(athlete.birth_date, meet.age_up_date);
  if (ageAtMeet < event.min_age || ageAtMeet > event.max_age) {
    issues.push({
      code: 'AGE_OUT_OF_RANGE',
      severity: 'error',
      message: `Edad no elegible: tiene ${ageAtMeet} años al ${meet.age_up_date} (rango permitido: ${event.min_age}-${event.max_age}).`,
    });
  }

  if (event.gender !== 'X' && event.gender !== athlete.gender) {
    issues.push({
      code: 'GENDER_MISMATCH',
      severity: 'error',
      message: `Género incompatible: atleta (${athlete.gender}) en prueba (${event.gender}).`,
    });
  }

  const athleteIndEntries = existingEntries.filter(
    (e) => e.athlete_id === athlete.id && e.event_id !== event.id
  );
  if (athleteIndEntries.length + 1 > meet.max_ind_entries) {
    issues.push({
      code: 'MAX_IND_EXCEEDED',
      severity: 'error',
      message: `Límite excedido: máximo ${meet.max_ind_entries} pruebas individuales (actualmente tiene ${athleteIndEntries.length}).`,
    });
  }

  const indInSession = athleteIndEntries.filter(
    (e) => eventMap.get(e.event_id)?.session_number === event.session_number
  ).length;

  const relaysInSession = existingRelays.filter((r) => {
    const relayEvent = eventMap.get(r.event_id);
    if (!relayEvent || relayEvent.session_number !== event.session_number) return false;
    return r.swimmers.some((s) => s.athlete_id === athlete.id && s.leg_order <= 4);
  }).length;

  if (indInSession + relaysInSession + 1 > meet.max_entries_per_session) {
    issues.push({
      code: 'MAX_SESSION_EXCEEDED',
      severity: 'error',
      message: `Límite por sesión excedido: máximo ${meet.max_entries_per_session} pruebas en la sesión ${event.session_number}.`,
    });
  }

  if (event.qualifying_time_ms !== null) {
    if (seedTimeMs === null || seedTimeMs > event.qualifying_time_ms) {
      issues.push({
        code: 'QUALIFYING_TIME_NOT_MET',
        severity: 'warning',
        message: `No cumple marca mínima (${formatTimeMs(event.qualifying_time_ms)}). Tiempo actual: ${formatTimeMs(seedTimeMs)}.`,
      });
    }
  }

  return {
    isValid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}

/**
 * 4. Valida la conformación de un RELEVO (4 titulares + hasta 4 suplentes).
 */
export function validateRelayEntry(params: {
  meet: Meet;
  event: MeetEvent;
  relaySwimmerIds: { athlete_id: string; leg_order: number }[];
  athletesMap: Map<string, AthleteProfile>;
  existingRelays: RelayEntry[];
  currentRelayId?: string;
}): ValidationResult {
  const { meet, event, relaySwimmerIds, athletesMap, existingRelays, currentRelayId } = params;
  const issues: ValidationIssue[] = [];

  const titulares = relaySwimmerIds.filter((s) => s.leg_order >= 1 && s.leg_order <= 4);
  if (titulares.length < 4) {
    issues.push({
      code: 'RELAY_INCOMPLETE',
      severity: 'error',
      message: `El relevo requiere 4 nadadores titulares (actualmente tiene ${titulares.length}).`,
    });
  }

  const seenAthletes = new Set<string>();
  for (const leg of relaySwimmerIds) {
    if (seenAthletes.has(leg.athlete_id)) {
      issues.push({
        code: 'RELAY_DUPLICATE_SWIMMER',
        severity: 'error',
        message: `Un mismo nadador no puede ocupar dos posiciones en el mismo relevo.`,
      });
      continue;
    }
    seenAthletes.add(leg.athlete_id);

    const athlete = athletesMap.get(leg.athlete_id);
    if (!athlete) continue;

    const age = calculateAgeUp(athlete.birth_date, meet.age_up_date);
    if (age < event.min_age || age > event.max_age) {
      issues.push({
        code: 'AGE_OUT_OF_RANGE',
        severity: 'error',
        message: `${athlete.first_name} ${athlete.last_name} (${age} años) fuera del rango ${event.min_age}-${event.max_age}.`,
      });
    }

    if (event.gender !== 'X' && event.gender !== athlete.gender) {
      issues.push({
        code: 'GENDER_MISMATCH',
        severity: 'error',
        message: `${athlete.first_name} ${athlete.last_name} (${athlete.gender}) no coincide con relevo (${event.gender}).`,
      });
    }

    if (leg.leg_order <= 4) {
      const relayCount = existingRelays.filter(
        (r) =>
          r.id !== currentRelayId &&
          r.swimmers.some((s) => s.athlete_id === athlete.id && s.leg_order <= 4)
      ).length;

      if (relayCount + 1 > meet.max_relay_entries) {
        issues.push({
          code: 'MAX_RELAY_EXCEEDED',
          severity: 'error',
          message: `${athlete.first_name} ${athlete.last_name} supera el límite de ${meet.max_relay_entries} relevos.`,
        });
      }
    }
  }

  return {
    isValid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}

/**
 * Compatibilidad extendida para UI Dual y helpers existentes
 */

export type HyTekCourseChar = 'L' | 'S' | 'Y';
export type HyTekStrokeChar = 'A' | 'B' | 'C' | 'D' | 'E';
export type HyTekEventGender = 'M' | 'F' | 'X';

export interface ValidatorMeetConfig {
  id: string;
  name: string;
  start_date: string;
  age_up_date: string;
  course: HyTekCourseChar | 'LCM' | 'SCM' | 'SCY';
  max_ind_entries?: number | null;
  max_relay_entries?: number | null;
  max_entries_per_session?: number | null;
}

export interface ValidatorEvent {
  id: string;
  event_number: number | string;
  session_number?: number | null;
  gender: HyTekEventGender;
  min_age?: number | null;
  max_age?: number | null;
  distance: number;
  stroke: HyTekStrokeChar | number; // 'A'..'E' o 1..7
  is_relay?: boolean | null;
  qualifying_time_ms?: number | null;
}

export interface ValidatorAthlete {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  gender: 'M' | 'F' | string | null;
  birth_date: string | null;
}

export interface ValidatorExistingEntry {
  id?: string;
  athlete_id: string;
  event_id: string;
  seed_time_ms?: number | null;
  is_exhibition?: boolean | null;
  is_bonus?: boolean | null;
}

export interface ValidatorExistingRelayMember {
  relay_entry_id: string;
  event_id: string;
  athlete_id: string;
  leg_order: number;
}

export interface ValidatorHistoricalResult {
  athlete_id: string;
  distance: number;
  stroke: HyTekStrokeChar | number;
  course: HyTekCourseChar | 'LCM' | 'SCM' | 'SCY';
  final_time_ms: number | null;
  is_dq?: boolean | null;
  is_relay?: boolean | null;
  meet_date?: string | null;
}

export type QualifyingStatus = 'MET' | 'NOT_MET' | 'NT' | 'NO_STANDARD';

export interface EntryValidationResult {
  valid: boolean;
  blockers: string[];
  warnings: string[];
  ageAtCutoff: number | null;
  resolvedSeedTimeMs: number | null;
  resolvedSeedCourse: HyTekCourseChar;
  seedSource: 'auto' | 'manual' | 'NT';
  qualifyingStatus: QualifyingStatus;
  counts: {
    individualTotal: number;
    maxIndividual: number;
    sessionTotal: number;
    maxPerSession: number;
    relayTotal: number;
    maxRelays: number;
  };
}

export interface RelayValidationResult {
  valid: boolean;
  blockers: string[];
  warnings: string[];
  swimmerResults: {
    athleteId: string;
    legOrder: number;
    role: 'titular' | 'suplente';
    ageAtCutoff: number | null;
    eligible: boolean;
    reason?: string;
  }[];
}

/** Normaliza piscina a carácter Hy-Tek ('L', 'S', 'Y') */
export function normalizeCourseChar(course: string | null | undefined): HyTekCourseChar {
  const c = (course ?? '').trim().toUpperCase();
  if (c === 'S' || c === 'SCM' || c === '25M') return 'S';
  if (c === 'Y' || c === 'SCY' || c === '25Y') return 'Y';
  return 'L';
}

/** Normaliza estilo numérico (1..5, 6=Free Relay->A, 7=Medley Relay->E) o letra a 'A'..'E' */
export function normalizeStrokeChar(stroke: HyTekStrokeChar | number | string): HyTekStrokeChar {
  if (typeof stroke === 'number') {
    if (stroke === 1 || stroke === 6) return 'A';
    if (stroke === 2) return 'B';
    if (stroke === 3) return 'C';
    if (stroke === 4) return 'D';
    return 'E';
  }
  const s = stroke.trim().toUpperCase();
  if (s === 'A' || s === '1' || s === '6') return 'A';
  if (s === 'B' || s === '2') return 'B';
  if (s === 'C' || s === '3') return 'C';
  if (s === 'D' || s === '4') return 'D';
  return 'E';
}

/**
 * 1. Edad exacta al `age_up_date` del torneo (parsing puro YYYY-MM-DD sin desfases de zona horaria).
 */
export function calculateExactAgeAtDate(
  birthDate: string | null | undefined,
  ageUpDate: string | null | undefined
): number | null {
  if (!birthDate || !ageUpDate) return null;
  const dobMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(birthDate.trim());
  const cutMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(ageUpDate.trim());
  if (!dobMatch || !cutMatch) return null;

  const birthYear = Number(dobMatch[1]);
  const birthMonth = Number(dobMatch[2]);
  const birthDay = Number(dobMatch[3]);
  const cutYear = Number(cutMatch[1]);
  const cutMonth = Number(cutMatch[2]);
  const cutDay = Number(cutMatch[3]);

  if (
    birthMonth < 1 ||
    birthMonth > 12 ||
    birthDay < 1 ||
    birthDay > 31 ||
    cutMonth < 1 ||
    cutMonth > 12 ||
    cutDay < 1 ||
    cutDay > 31
  ) {
    return null;
  }

  let age = cutYear - birthYear;
  if (cutMonth < birthMonth || (cutMonth === birthMonth && cutDay < birthDay)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

/**
 * Parsea un tiempo manual escrito por entrenador ("1:02.45", "62.45", "NT", "") a milisegundos o null (NT).
 */
export function parseSeedTimeInput(raw: string | number | null | undefined): {
  valid: boolean;
  ms: number | null;
} {
  if (raw === null || raw === undefined) return { valid: true, ms: null };
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return { valid: true, ms: null };
    return { valid: true, ms: Math.round(raw) };
  }
  const clean = raw.trim().toUpperCase();
  if (!clean || clean === 'NT' || clean === '0' || clean === '0.00') {
    return { valid: true, ms: null };
  }
  const mmss = /^(\d+):([0-5]\d)\.(\d{1,2})$/.exec(clean);
  if (mmss) {
    const mins = Number(mmss[1]);
    const secs = Number(mmss[2]);
    const centis = Number(mmss[3].padEnd(2, '0'));
    const total = mins * 60_000 + secs * 1000 + centis * 10;
    return total > 0 ? { valid: true, ms: total } : { valid: false, ms: null };
  }
  const secOnly = /^(\d+)\.(\d{1,2})$/.exec(clean);
  if (secOnly) {
    const secs = Number(secOnly[1]);
    const centis = Number(secOnly[2].padEnd(2, '0'));
    const total = secs * 1000 + centis * 10;
    return total > 0 ? { valid: true, ms: total } : { valid: false, ms: null };
  }
  return { valid: false, ms: null };
}

export function formatSeedTimeDisplay(ms: number | null | undefined): string {
  if (ms == null || ms <= 0) return 'NT';
  const totalCentis = Math.round(ms / 10);
  const centis = totalCentis % 100;
  const totalSecs = Math.floor(totalCentis / 100);
  const secs = totalSecs % 60;
  const mins = Math.floor(totalSecs / 60);
  if (mins > 0) {
    return `${mins}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
  }
  return `${secs}.${String(centis).padStart(2, '0')}`;
}

/**
 * 4. Auto-Seed Time: busca el mejor tiempo histórico válido del atleta para esa prueba y piscina.
 */
export function findBestHistoricalSeedTime(
  results: readonly ValidatorHistoricalResult[],
  athleteId: string,
  distance: number,
  stroke: HyTekStrokeChar | number,
  targetCourse: HyTekCourseChar | 'LCM' | 'SCM' | 'SCY',
  meetStartDate?: string | null
): number | null {
  const normStroke = normalizeStrokeChar(stroke);
  const normCourse = normalizeCourseChar(targetCourse);

  let bestMs: number | null = null;
  for (const r of results) {
    if (r.athlete_id !== athleteId) continue;
    if (r.is_dq || r.is_relay) continue;
    if (r.distance !== distance) continue;
    if (normalizeStrokeChar(r.stroke) !== normStroke) continue;
    if (normalizeCourseChar(r.course) !== normCourse) continue;
    if (r.final_time_ms == null || !Number.isFinite(r.final_time_ms) || r.final_time_ms <= 0) continue;
    if (meetStartDate && r.meet_date && r.meet_date >= meetStartDate) continue;

    if (bestMs === null || r.final_time_ms < bestMs) {
      bestMs = r.final_time_ms;
    }
  }
  return bestMs;
}

export function checkQualifyingStandard(
  seedTimeMs: number | null,
  qualifyingTimeMs: number | null | undefined
): QualifyingStatus {
  if (qualifyingTimeMs == null || qualifyingTimeMs <= 0) return 'NO_STANDARD';
  if (seedTimeMs == null || seedTimeMs <= 0) return 'NT';
  return seedTimeMs <= qualifyingTimeMs ? 'MET' : 'NOT_MET';
}

export function getAthleteEntryCounts(
  athleteId: string,
  eventsById: Map<string, ValidatorEvent>,
  existingEntries: readonly ValidatorExistingEntry[],
  existingRelayMembers: readonly ValidatorExistingRelayMember[] = [],
  targetSessionNumber?: number
) {
  const indEntries = existingEntries.filter((e) => e.athlete_id === athleteId);
  const relayEventIds = new Set(
    existingRelayMembers
      .filter((m) => m.athlete_id === athleteId && m.leg_order >= 1 && m.leg_order <= 4)
      .map((m) => m.event_id)
  );

  const sessionCount =
    targetSessionNumber == null
      ? 0
      : indEntries.filter((e) => (eventsById.get(e.event_id)?.session_number ?? 1) === targetSessionNumber).length +
        [...relayEventIds].filter((evId) => (eventsById.get(evId)?.session_number ?? 1) === targetSessionNumber).length;

  return {
    individualTotal: indEntries.length,
    relayTotal: relayEventIds.size,
    sessionTotal: sessionCount,
  };
}

/**
 * Validación integral Hy-Tek antes de guardar una inscripción individual.
 */
export function validateEntryBeforeSave(params: {
  meet: ValidatorMeetConfig;
  event: ValidatorEvent;
  athlete: ValidatorAthlete;
  allEvents: readonly ValidatorEvent[];
  existingEntries: readonly ValidatorExistingEntry[];
  existingRelayMembers?: readonly ValidatorExistingRelayMember[];
  historicalResults?: readonly ValidatorHistoricalResult[];
  manualSeedTimeMs?: number | null;
  useAutoSeed?: boolean;
  ignoreExistingSameEvent?: boolean;
}): EntryValidationResult {
  const {
    meet,
    event,
    athlete,
    allEvents,
    existingEntries,
    existingRelayMembers = [],
    historicalResults = [],
    manualSeedTimeMs,
    useAutoSeed = true,
    ignoreExistingSameEvent = false,
  } = params;

  const blockers: string[] = [];
  const warnings: string[] = [];
  const eventsById = new Map(allEvents.map((e) => [e.id, e]));
  const meetCourse = normalizeCourseChar(meet.course);
  const athleteLabel = [athlete.first_name, athlete.last_name].filter(Boolean).join(' ').trim() || athlete.id;

  // 1. Edad exacta al age_up_date
  const ageAtCutoff = calculateExactAgeAtDate(athlete.birth_date, meet.age_up_date);
  const minAge = event.min_age ?? 0;
  const maxAge = event.max_age ?? 99;
  if (ageAtCutoff == null) {
    blockers.push(`${athleteLabel}: falta o es inválida la fecha de nacimiento para verificar edad al ${meet.age_up_date}.`);
  } else if (ageAtCutoff < minAge || ageAtCutoff > maxAge) {
    blockers.push(
      `${athleteLabel}: tiene ${ageAtCutoff} años al ${meet.age_up_date}, fuera del rango ${minAge}-${maxAge} de la prueba #${event.event_number}.`
    );
  }

  // 2. Género
  const athGender = (athlete.gender ?? '').trim().toUpperCase();
  const evGender = (event.gender ?? 'X').trim().toUpperCase();
  if (!['M', 'F'].includes(athGender)) {
    blockers.push(`${athleteLabel}: género no especificado (requerido M o F).`);
  } else if (evGender !== 'X' && athGender !== evGender) {
    blockers.push(
      `${athleteLabel}: género (${athGender}) incompatible con prueba #${event.event_number} (${evGender}).`
    );
  }

  if (event.is_relay) {
    blockers.push(`La prueba #${event.event_number} es un relevo; inscríbela mediante el constructor de relevos.`);
  }

  // Duplicado en la misma prueba
  const alreadyInEvent = existingEntries.some(
    (e) => e.athlete_id === athlete.id && e.event_id === event.id
  );
  if (alreadyInEvent && !ignoreExistingSameEvent) {
    blockers.push(`${athleteLabel} ya está inscrito en la prueba #${event.event_number}.`);
  }

  // 3. Límites de pruebas del torneo y por sesión
  const filteredEntries = ignoreExistingSameEvent
    ? existingEntries.filter((e) => !(e.athlete_id === athlete.id && e.event_id === event.id))
    : existingEntries;

  const targetSession = event.session_number ?? 1;
  const baseCounts = getAthleteEntryCounts(
    athlete.id,
    eventsById,
    filteredEntries,
    existingRelayMembers,
    targetSession
  );

  const maxInd = meet.max_ind_entries ?? 5;
  const maxRelay = meet.max_relay_entries ?? 2;
  const maxPerSession = meet.max_entries_per_session ?? 3;

  const nextIndividualTotal = baseCounts.individualTotal + (alreadyInEvent && !ignoreExistingSameEvent ? 0 : 1);
  const nextSessionTotal = baseCounts.sessionTotal + (alreadyInEvent && !ignoreExistingSameEvent ? 0 : 1);

  if (nextIndividualTotal > maxInd) {
    blockers.push(
      `${athleteLabel}: supera el límite de pruebas individuales (${nextIndividualTotal}/${maxInd}).`
    );
  }
  if (nextSessionTotal > maxPerSession) {
    blockers.push(
      `${athleteLabel}: supera el límite de pruebas en Sesión ${targetSession} (${nextSessionTotal}/${maxPerSession}).`
    );
  }

  // 4. Auto-Seed Time o tiempo manual
  let resolvedSeedTimeMs: number | null = null;
  let seedSource: 'auto' | 'manual' | 'NT' = 'NT';

  if (manualSeedTimeMs !== undefined) {
    resolvedSeedTimeMs = manualSeedTimeMs != null && manualSeedTimeMs > 0 ? Math.round(manualSeedTimeMs) : null;
    seedSource = resolvedSeedTimeMs != null ? 'manual' : 'NT';
  } else if (useAutoSeed) {
    const autoMs = findBestHistoricalSeedTime(
      historicalResults,
      athlete.id,
      event.distance,
      event.stroke,
      meetCourse,
      meet.start_date
    );
    resolvedSeedTimeMs = autoMs;
    seedSource = autoMs != null ? 'auto' : 'NT';
  }

  const qualifyingStatus = checkQualifyingStandard(resolvedSeedTimeMs, event.qualifying_time_ms);
  if (qualifyingStatus === 'NOT_MET') {
    warnings.push(
      `${athleteLabel}: tiempo de siembra (${formatSeedTimeDisplay(resolvedSeedTimeMs)}) no alcanza la marca mínima (${formatSeedTimeDisplay(event.qualifying_time_ms)}).`
    );
  } else if (qualifyingStatus === 'NT') {
    warnings.push(
      `${athleteLabel}: inscrito como NT aunque la prueba #${event.event_number} tiene marca mínima (${formatSeedTimeDisplay(event.qualifying_time_ms)}).`
    );
  }

  return {
    valid: blockers.length === 0,
    blockers,
    warnings,
    ageAtCutoff,
    resolvedSeedTimeMs,
    resolvedSeedCourse: meetCourse,
    seedSource,
    qualifyingStatus,
    counts: {
      individualTotal: baseCounts.individualTotal,
      maxIndividual: maxInd,
      sessionTotal: baseCounts.sessionTotal,
      maxPerSession,
      relayTotal: baseCounts.relayTotal,
      maxRelays: maxRelay,
    },
  };
}

/**
 * Filtra y valida rápidamente todas las pruebas elegibles del programa para un atleta en la Vista por Atleta.
 */
export function evaluateEventsForAthlete(params: {
  meet: ValidatorMeetConfig;
  events: readonly ValidatorEvent[];
  athlete: ValidatorAthlete;
  existingEntries: readonly ValidatorExistingEntry[];
  existingRelayMembers?: readonly ValidatorExistingRelayMember[];
  historicalResults?: readonly ValidatorHistoricalResult[];
}) {
  return params.events.map((event) => {
    const isEnrolled = params.existingEntries.some(
      (e) => e.athlete_id === params.athlete.id && e.event_id === event.id
    );
    const existingEntry = params.existingEntries.find(
      (e) => e.athlete_id === params.athlete.id && e.event_id === event.id
    );
    const validation = validateEntryBeforeSave({
      meet: params.meet,
      event,
      athlete: params.athlete,
      allEvents: params.events,
      existingEntries: params.existingEntries,
      existingRelayMembers: params.existingRelayMembers,
      historicalResults: params.historicalResults,
      manualSeedTimeMs: isEnrolled ? existingEntry?.seed_time_ms : undefined,
      ignoreExistingSameEvent: isEnrolled,
    });
    return {
      event,
      isEnrolled,
      existingEntry,
      validation,
    };
  });
}

/**
 * Valida una alineación de relevo completa (1-4 titulares + hasta 4 suplentes en posiciones 5-8).
 */
export function validateRelayBeforeSave(params: {
  meet: ValidatorMeetConfig;
  event: ValidatorEvent;
  athletes: { athlete: ValidatorAthlete; legOrder: number }[];
  allEvents: readonly ValidatorEvent[];
  existingEntries: readonly ValidatorExistingEntry[];
  existingRelayMembers?: readonly ValidatorExistingRelayMember[];
  relayEntryId?: string;
}): RelayValidationResult {
  const {
    meet,
    event,
    athletes,
    allEvents,
    existingEntries,
    existingRelayMembers = [],
    relayEntryId,
  } = params;

  const blockers: string[] = [];
  const warnings: string[] = [];
  const eventsById = new Map(allEvents.map((e) => [e.id, e]));
  const maxRelay = meet.max_relay_entries ?? 2;
  const maxPerSession = meet.max_entries_per_session ?? 3;
  const sessionNum = event.session_number ?? 1;

  if (!event.is_relay) {
    blockers.push(`La prueba #${event.event_number} no es de relevos.`);
  }

  const titulares = athletes.filter((a) => a.legOrder >= 1 && a.legOrder <= 4);
  if (titulares.length !== 4) {
    blockers.push(`Un relevo requiere exactamente 4 nadadores titulares (1-4); hay ${titulares.length}.`);
  }

  const seenIds = new Set<string>();
  const swimmerResults: RelayValidationResult['swimmerResults'] = [];

  for (const { athlete, legOrder } of athletes) {
    const label = [athlete.first_name, athlete.last_name].filter(Boolean).join(' ').trim() || athlete.id;
    const role: 'titular' | 'suplente' = legOrder <= 4 ? 'titular' : 'suplente';
    const ageAtCutoff = calculateExactAgeAtDate(athlete.birth_date, meet.age_up_date);
    const minAge = event.min_age ?? 0;
    const maxAge = event.max_age ?? 99;
    let reason: string | undefined;

    if (seenIds.has(athlete.id)) {
      reason = `${label} está repetido en el mismo relevo.`;
      blockers.push(reason);
    }
    seenIds.add(athlete.id);

    if (ageAtCutoff == null || ageAtCutoff < minAge || ageAtCutoff > maxAge) {
      reason = `${label}: edad (${ageAtCutoff ?? 'N/D'}) fuera de ${minAge}-${maxAge}.`;
      blockers.push(reason);
    }

    const athGender = (athlete.gender ?? '').toUpperCase();
    if (event.gender !== 'X' && athGender !== event.gender) {
      reason = `${label}: género (${athGender || '—'}) incompatible con relevo ${event.gender}.`;
      blockers.push(reason);
    }

    if (role === 'titular') {
      const otherRelays = existingRelayMembers.filter(
        (m) => m.relay_entry_id !== relayEntryId
      );
      const counts = getAthleteEntryCounts(
        athlete.id,
        eventsById,
        existingEntries,
        otherRelays,
        sessionNum
      );
      if (counts.relayTotal + 1 > maxRelay) {
        reason = `${label}: supera el límite de relevos (${counts.relayTotal + 1}/${maxRelay}).`;
        blockers.push(reason);
      }
      if (counts.sessionTotal + 1 > maxPerSession) {
        warnings.push(`${label}: acumula ${counts.sessionTotal + 1}/${maxPerSession} pruebas en Sesión ${sessionNum}.`);
      }
    }

    swimmerResults.push({
      athleteId: athlete.id,
      legOrder,
      role,
      ageAtCutoff,
      eligible: !reason,
      reason,
    });
  }

  return {
    valid: blockers.length === 0,
    blockers,
    warnings,
    swimmerResults,
  };
}
