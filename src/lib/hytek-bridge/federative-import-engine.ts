/**
 * Motor de Importación Federativa, Normalización, Jerarquía y Anti-Duplicados
 * Ubicación: src/lib/hytek-bridge/federative-import-engine.ts
 *
 * Implementa:
 * 1. Jerarquía estricta: Federación -> Estado -> Asociación -> Club -> Atleta -> Resultados.
 * 2. Reglas de normalización de texto (Title Case / Comparable sin tildes ni ñ) y fechas ISO estrictas.
 * 3. Cascada anti-duplicados de 4 niveles con protección de birth_date e historial de clubes.
 * 4. Deduplicación compuesta de resultados con auditoría de cambios.
 * 5. Consultas jerárquicas y resumen post-importación con cola de conflictos.
 */

import { FEVEDA_LSCS, normalizeTeamCode } from "../../data/fevedaClubs.ts";
import type { ParsedFile } from "../hytek/types.ts";

// =====================================================================
// TIPOS DEL MODELO JERÁRQUICO Y CONFLICTOS
// =====================================================================

export type AffiliationStatus = "afiliado" | "pendiente_de_asignacion";

export interface HierarchicalClubRecord {
  id: string;
  name: string;
  code: string;
  association_id?: string | null;
  association_code: string;
  association_name: string;
  state_id?: string | null;
  state_code: string;
  state_name: string;
  federation_id?: string | null;
  federation_code: string;
  federation_name: string;
  affiliation_status: AffiliationStatus;
}

export interface ClubHistoryEntry {
  club_id?: string | null;
  club_code: string;
  club_name: string;
  from_date: string;
  to_date: string | null;
  reason: "importacion" | "cambio_club" | "registro_inicial";
}

export interface FederatedAthleteRecord {
  id: string;
  federation_id_number: string | null;
  federation_id: string; // Código o UUID de federación (ej. 'FEVEDA')
  first_name: string;
  last_name: string;
  normalized_full_name: string;
  birth_date: string | null; // Estricto YYYY-MM-DD
  birth_date_estimated?: boolean;
  gender: string | null;
  current_club_id: string | null;
  current_club_code: string;
  club_history: ClubHistoryEntry[];
  last_meet_date?: string | null;
}

export interface FederatedResultRecord {
  id: string;
  athlete_id: string;
  club_id_at_meet: string | null;
  club_code_at_meet: string;
  association_code: string;
  state_name: string;
  federation_code: string;
  meet_name: string;
  meet_date: string; // YYYY-MM-DD
  event_code: string; // ej. '100_FREE'
  distance: number;
  stroke: number;
  course: "LCM" | "SCM" | "SCY";
  round: "P" | "F" | "S";
  final_time_ms: number | null;
  seed_time_ms: number | null;
  status: "OK" | "DQ" | "NS" | "SCR" | "DNF" | "NT";
  place: number | null;
}

export type ConflictType =
  | "birth_date_mismatch"
  | "pending_club_assignment"
  | "identity_ambiguity";

export interface ImportConflictRecord {
  id: string;
  conflict_type: ConflictType;
  status:
    | "pending"
    | "resolved_keep_existing"
    | "resolved_use_incoming"
    | "resolved_club_assigned"
    | "dismissed";
  athlete_id?: string | null;
  athlete_name?: string | null;
  club_id?: string | null;
  club_code?: string | null;
  club_name?: string | null;
  existing_value: string | null;
  incoming_value: string | null;
  message: string;
  created_at: string;
}

export interface ResultChangeAudit {
  athlete_id: string;
  athlete_name: string;
  event_code: string;
  meet_date: string;
  course: string;
  round: string;
  previous_time_ms: number | null;
  new_time_ms: number | null;
  previous_status: string;
  new_status: string;
}

export interface InvalidDateWarning {
  raw: string;
  context: string;
}

export interface FederativeImportReport {
  totalProcessed: number;
  athletesCreated: number;
  athletesMatchedDuplicatesAvoided: number;
  federationIdsBackfilled: number;
  clubTransfersRecorded: number;
  clubsResolved: HierarchicalClubRecord[];
  clubsCreatedPending: HierarchicalClubRecord[];
  resultsAdded: number;
  resultsUpdated: number;
  resultsSkippedDuplicate: number;
  resultChanges: ResultChangeAudit[];
  conflicts: ImportConflictRecord[];
  invalidDatesRejected: InvalidDateWarning[];
  athletes: FederatedAthleteRecord[];
  results: FederatedResultRecord[];
  hierarchicalSummary: {
    federationCode: string;
    states: {
      stateName: string;
      associations: {
        associationCode: string;
        clubs: {
          clubCode: string;
          clubName: string;
          affiliationStatus: AffiliationStatus;
          athletesCount: number;
          resultsCount: number;
        }[];
      }[];
    }[];
  }[];
}

// =====================================================================
// 1. REGLAS DE NORMALIZACIÓN DE TEXTO Y FECHAS
// =====================================================================

const LOWERCASE_CONNECTORS = new Set([
  "de",
  "del",
  "la",
  "las",
  "los",
  "y",
  "e",
  "da",
  "do",
  "dos",
  "das",
]);

/**
 * Elimina espacios extras al inicio/final, colapsa múltiples espacios y formatea a Title Case.
 */
export function normalizeDisplayText(raw: string | null | undefined): string {
  if (!raw) return "";
  const collapsed = raw.trim().replace(/\s+/g, " ");
  if (!collapsed) return "";

  return collapsed
    .split(" ")
    .map((word, idx) => {
      const lower = word.toLocaleLowerCase("es-VE");
      if (idx > 0 && LOWERCASE_CONNECTORS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toLocaleUpperCase("es-VE") + lower.slice(1);
    })
    .join(" ");
}

/**
 * Normaliza texto para comparación exacta/búsqueda:
 * - Sin tildes ni diacríticos (incluyendo ñ/Ñ -> N).
 * - En MAYÚSCULAS.
 * - Solo caracteres alfanuméricos y un espacio simple.
 */
export function normalizeComparableText(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

/**
 * Genera `normalized_full_name` estándar para un atleta.
 */
export function buildNormalizedFullName(firstName: string, lastName: string): string {
  return normalizeComparableText(`${firstName} ${lastName}`);
}

/**
 * Construye claves de comparación ordenada y de identidad flexible (primer nombre + primer apellido).
 */
export function buildFlexibleIdentityKeys(firstName: string, lastName: string) {
  const normFirstTokens = normalizeComparableText(firstName).split(" ").filter(Boolean);
  const normLastTokens = normalizeComparableText(lastName).split(" ").filter(Boolean);
  const allTokens = [...normFirstTokens, ...normLastTokens];

  const exactFull = allTokens.join(" ");
  const sortedTokens = [...allTokens].sort().join(" ");
  const primaryPair =
    normFirstTokens.length > 0 && normLastTokens.length > 0
      ? `${normFirstTokens[0]} ${normLastTokens[0]}`
      : exactFull;

  return { exactFull, sortedTokens, primaryPair };
}

/** Valida que año, mes y día correspondan a una fecha real del calendario gregoriano */
function buildValidatedIso(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  if (year < 1920 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Convierte cualquier formato de entrada (`YYYY-MM-DD`, `DD/MM/YYYY`, `MM-DD-YYYY`, `MMDDYYYY`,
 * ISO timestamps o seriales numéricos de Excel) al estándar estricto `YYYY-MM-DD`.
 * Devuelve `null` si la fecha es imposible o inválida.
 */
export function parseStrictDateToIso(
  raw: string | number | Date | null | undefined,
  options?: { preferMdy?: boolean }
): string | null {
  if (raw == null) return null;

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return buildValidatedIso(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate());
  }

  // Serial numérico de Excel (ej. 36526..75000) o Unix timestamp numérico
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    if (raw > 100000 && raw < 1e10) {
      // Unix timestamp en segundos
      const dt = new Date(raw * 1000);
      return buildValidatedIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
    if (raw >= 1e10) {
      // Unix timestamp en milisegundos
      const dt = new Date(raw);
      return buildValidatedIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
    // Serial Excel (epoch 1899-12-30 para compatibilidad con bug bisiesto de 1900)
    const excelMs = Date.UTC(1899, 11, 30) + Math.floor(raw) * 86400000;
    const dt = new Date(excelMs);
    return buildValidatedIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  // Serial Excel como texto (5 dígitos numéricos, ej. "40312")
  if (/^\d{5}$/.test(trimmed)) {
    const serial = Number(trimmed);
    if (serial >= 15000 && serial <= 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
      return buildValidatedIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
  }

  // Timestamp ISO completo: "2010-05-14T00:00:00Z" o "2010-05-14"
  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    return buildValidatedIso(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // Formatos con separador: DD/MM/YYYY, DD-MM-YYYY, MM-DD-YYYY, MM/DD/YYYY
  const sepMatch = trimmed.match(/^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/);
  if (sepMatch) {
    const p1 = Number(sepMatch[1]);
    const sep = sepMatch[2];
    const p2 = Number(sepMatch[3]);
    const year = Number(sepMatch[4]);

    // Desambiguación estricta
    if (p1 > 12) {
      // Obligatoriamente DD/MM/YYYY
      return buildValidatedIso(year, p2, p1);
    }
    if (p2 > 12) {
      // Obligatoriamente MM-DD-YYYY
      return buildValidatedIso(year, p1, p2);
    }
    // Ambos <= 12: respetar preferMdy si se indicó o si usa guion MM-DD-YYYY explícito
    if (options?.preferMdy || sep === "-") {
      return buildValidatedIso(year, p1, p2);
    }
    return buildValidatedIso(year, p2, p1);
  }

  // 8 dígitos continuos: YYYYMMDD o MMDDYYYY
  if (/^\d{8}$/.test(trimmed)) {
    if (/^(19|20)\d{6}$/.test(trimmed)) {
      return buildValidatedIso(
        Number(trimmed.slice(0, 4)),
        Number(trimmed.slice(4, 6)),
        Number(trimmed.slice(6, 8))
      );
    }
    // Hy-Tek estándar MMDDYYYY
    return buildValidatedIso(
      Number(trimmed.slice(4, 8)),
      Number(trimmed.slice(0, 2)),
      Number(trimmed.slice(2, 4))
    );
  }

  return null;
}

/** Normaliza un ID federado / cédula para comparaciones consistentes */
export function normalizeFederationIdNumber(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.trim().replace(/\s+/g, "").toUpperCase();
}

function federationIdCoreDigits(normId: string): string {
  return normId.replace(/^[VEJP]-?/, "").replace(/[^A-Z0-9]/g, "");
}

// =====================================================================
// 2. RESOLUCIÓN JERÁRQUICA DE CLUBES (Federación -> Estado -> Asociación -> Club)
// =====================================================================

const STATE_CODE_MAP: Record<string, string> = {
  LARA: "LAR",
  MIRANDA: "MIR",
  "DISTRITO CAPITAL": "DC",
  CARABOBO: "CAR",
  ANZOÁTEGUI: "ANZ",
  ANZOATEGUI: "ANZ",
  ARAGUA: "ARA",
  BOLÍVAR: "BOL",
  BOLIVAR: "BOL",
  FALCÓN: "FAL",
  FALCON: "FAL",
  MÉRIDA: "MER",
  MERIDA: "MER",
  PORTUGUESA: "POR",
  TÁCHIRA: "TAC",
  TACHIRA: "TAC",
  YARACUY: "YAR",
  ZULIA: "ZUL",
  NACIONAL: "NAC",
};

export function resolveClubHierarchy(
  rawCode: string,
  rawName?: string | null,
  existingClubs: Map<string, HierarchicalClubRecord> = new Map(),
  options?: { defaultState?: string; federationCode?: string; federationName?: string }
): { club: HierarchicalClubRecord; isNewPending: boolean } {
  const norm = normalizeTeamCode(rawCode, rawName);
  const existing = existingClubs.get(norm.code);
  if (existing) {
    return { club: existing, isNewPending: false };
  }

  const fedCode = options?.federationCode || "FEVEDA";
  const fedName = options?.federationName || "Federación Venezolana de Deportes Acuáticos";
  const lscEntry = FEVEDA_LSCS[norm.lsc];
  const stateName = lscEntry?.state || norm.state || options?.defaultState || "Nacional";
  const stateCode =
    STATE_CODE_MAP[stateName.toUpperCase()] ||
    normalizeComparableText(stateName).slice(0, 3) ||
    "NAC";

  const associationCode = lscEntry?.code || norm.lsc || "FEVEDA";
  const associationName = lscEntry?.name || `Asociación ${stateName}`;
  const isPending = Boolean(norm.isPending);

  const club: HierarchicalClubRecord = {
    id: `club-${norm.code.toLowerCase()}`,
    name: normalizeDisplayText(norm.name) || norm.code,
    code: norm.code,
    association_code: associationCode,
    association_name: associationName,
    state_code: stateCode,
    state_name: stateName,
    federation_code: fedCode,
    federation_name: fedName,
    affiliation_status: isPending ? "pendiente_de_asignacion" : "afiliado",
  };

  existingClubs.set(norm.code, club);
  return { club, isNewPending: isPending };
}

// =====================================================================
// 3. MOTOR ANTI-DUPLICADOS DE ATLETAS (CASCADA DE 4 NIVELES)
// =====================================================================

export interface IncomingFederativeAthlete {
  key: string;
  federation_id_number?: string | null;
  federation_id?: string;
  first_name: string;
  last_name: string;
  birth_date?: string | number | Date | null;
  birth_date_estimated?: boolean;
  gender?: string | null;
  club_code: string;
  club_name?: string | null;
}

export interface IncomingFederativeResult {
  athleteKey: string;
  meet_name: string;
  meet_date: string | number | Date;
  event_code?: string;
  distance: number;
  stroke: number;
  course: "LCM" | "SCM" | "SCY";
  round: "P" | "F" | "S";
  final_time_ms: number | null;
  seed_time_ms: number | null;
  status: "OK" | "DQ" | "NS" | "SCR" | "DNF" | "NT";
  place: number | null;
  club_code?: string;
}

function makeEventCode(distance: number, stroke: number): string {
  const strokeNames: Record<number, string> = {
    1: "FREE",
    2: "BACK",
    3: "BREAST",
    4: "FLY",
    5: "IM",
    6: "FREE_RELAY",
    7: "MEDLEY_RELAY",
  };
  return `${distance}_${strokeNames[stroke] || `S${stroke}`}`;
}

function sameIdentityByName(
  aFirst: string,
  aLast: string,
  bFirst: string,
  bLast: string
): { exact: boolean; flexible: boolean } {
  const keysA = buildFlexibleIdentityKeys(aFirst, aLast);
  const keysB = buildFlexibleIdentityKeys(bFirst, bLast);

  const exact =
    (keysA.exactFull !== "" && keysA.exactFull === keysB.exactFull) ||
    (keysA.sortedTokens !== "" && keysA.sortedTokens === keysB.sortedTokens);

  const flexible = exact || (keysA.primaryPair !== "" && keysA.primaryPair === keysB.primaryPair);
  return { exact, flexible };
}

/**
 * Ejecuta el motor completo de importación federativa:
 * - Normaliza nombres y fechas.
 * - Asigna jerarquía de clubes (o marca `pendiente_de_asignacion`).
 * - Aplica la cascada anti-duplicados de 4 niveles para atletas.
 * - Protege `birth_date` enviando diferencias a `import_conflicts`.
 * - Registra cambios de club en `club_history` sin duplicar perfiles.
 * - Deduplica resultados y registra cambios de marca/estado.
 */
export function runFederativeImportEngine(params: {
  parsed?: ParsedFile;
  incomingAthletes?: IncomingFederativeAthlete[];
  incomingResults?: IncomingFederativeResult[];
  existingClubs?: HierarchicalClubRecord[];
  existingAthletes?: FederatedAthleteRecord[];
  existingResults?: FederatedResultRecord[];
  defaultFederationCode?: string;
  meetDateOverride?: string;
  preferMdyDates?: boolean;
  representationType?: "club" | "asociacion" | "estado";
}): FederativeImportReport {
  const representationType = params.representationType || "club";
  const fedCode = params.defaultFederationCode || "FEVEDA";
  const nowIso = new Date().toISOString();

  // 1. Preparar catálogos mutables en memoria
  const clubsMap = new Map<string, HierarchicalClubRecord>();
  for (const c of params.existingClubs || []) {
    clubsMap.set(c.code.toUpperCase(), { ...c });
  }

  const athletesList: FederatedAthleteRecord[] = (params.existingAthletes || []).map((a) => ({
    ...a,
    club_history: [...(a.club_history || [])],
  }));

  const resultsList: FederatedResultRecord[] = [...(params.existingResults || [])];

  // Convertir ParsedFile si vino desde el pipeline estándar
  const rawAthletes: IncomingFederativeAthlete[] = params.incomingAthletes || [];
  const rawResults: IncomingFederativeResult[] = params.incomingResults || [];

  const defaultMeetName = params.parsed?.meet.name || "Competencia Oficial";
  const rawMeetDate = params.meetDateOverride || params.parsed?.meet.startDate || nowIso.slice(0, 10);
  const meetDateIso =
    parseStrictDateToIso(rawMeetDate, { preferMdy: params.preferMdyDates }) || nowIso.slice(0, 10);

  if (params.parsed) {
    const teamNameMap = new Map(params.parsed.teams.map((t) => [t.code.toUpperCase(), t.name]));
    for (const a of params.parsed.athletes) {
      const code = (a.teamCode || "CLUB").toUpperCase();
      rawAthletes.push({
        key: a.key,
        federation_id_number: a.federationId || a.tmId || null,
        federation_id: fedCode,
        first_name: a.firstName,
        last_name: a.lastName,
        birth_date: a.birthDate,
        birth_date_estimated: Boolean(a.birthDate && a.birthDate.endsWith("-01-01") && a.key.startsWith("pdf:")),
        gender: a.gender,
        club_code: code,
        club_name: teamNameMap.get(code) || code,
      });
    }

    for (const r of params.parsed.results) {
      const course =
        r.course === "SCM" || r.course === "SCY" ? r.course : params.parsed.meet.course === "SCM" ? "SCM" : "LCM";
      rawResults.push({
        athleteKey: r.athleteKey,
        meet_name: defaultMeetName,
        meet_date: meetDateIso,
        event_code: makeEventCode(r.distance, r.stroke),
        distance: r.distance,
        stroke: r.stroke,
        course,
        round: r.round || "F",
        final_time_ms: r.finalMs,
        seed_time_ms: r.seedMs,
        status: r.status || (r.isDq ? "DQ" : r.finalMs == null ? "NT" : "OK"),
        place: r.place,
      });
    }
  }

  const conflicts: ImportConflictRecord[] = [];
  const invalidDatesRejected: InvalidDateWarning[] = [];
  const clubsCreatedPending: HierarchicalClubRecord[] = [];
  const resultChanges: ResultChangeAudit[] = [];

  let athletesCreated = 0;
  let athletesMatchedDuplicatesAvoided = 0;
  let federationIdsBackfilled = 0;
  let clubTransfersRecorded = 0;
  let resultsAdded = 0;
  let resultsUpdated = 0;
  let resultsSkippedDuplicate = 0;

  const keyToAthleteRecord = new Map<string, FederatedAthleteRecord>();
  const keyToClubRecord = new Map<string, HierarchicalClubRecord>();

  // 2. Procesar atletas por cascada de 4 niveles
  for (const incoming of rawAthletes) {
    const cleanFirst = normalizeDisplayText(incoming.first_name) || "Atleta";
    const cleanLast = normalizeDisplayText(incoming.last_name) || "Desconocido";
    const normFullName = buildNormalizedFullName(cleanFirst, cleanLast);
    const incomingFedNum = normalizeFederationIdNumber(incoming.federation_id_number);
    const incomingFedScope = (incoming.federation_id || fedCode).toUpperCase();

    // Validar fecha de nacimiento
    let parsedBirthIso: string | null = null;
    if (incoming.birth_date != null && String(incoming.birth_date).trim() !== "") {
      parsedBirthIso = parseStrictDateToIso(incoming.birth_date, {
        preferMdy: params.preferMdyDates,
      });
      if (!parsedBirthIso) {
        invalidDatesRejected.push({
          raw: String(incoming.birth_date),
          context: `${cleanFirst} ${cleanLast}`,
        });
      }
    }

    // Resolver jerarquía del club del atleta
    const { club, isNewPending } = resolveClubHierarchy(
      incoming.club_code || "CLUB",
      incoming.club_name,
      clubsMap,
      { federationCode: incomingFedScope }
    );
    keyToClubRecord.set(incoming.key, club);

    if (isNewPending) {
      const alreadyTracked = clubsCreatedPending.some((c) => c.code === club.code);
      if (!alreadyTracked) {
        clubsCreatedPending.push(club);
        conflicts.push({
          id: `conflict-club-${club.code}-${conflicts.length + 1}`,
          conflict_type: "pending_club_assignment",
          status: "pending",
          club_id: club.id,
          club_code: club.code,
          club_name: club.name,
          existing_value: null,
          incoming_value: `${club.code} (${club.name})`,
          message: `El club "${club.name}" (${club.code}) no figura en el catálogo oficial y quedó en estado pendiente_de_asignacion.`,
          created_at: nowIso,
        });
      }
    }

    // -----------------------------
    // CASCADA DE VERIFICACIÓN
    // -----------------------------
    let matched: FederatedAthleteRecord | null = null;
    let matchedByLevel: 1 | 2 | 3 | null = null;

    // NIVEL 1: Coincidencia exacta por ID federativo + federación
    if (incomingFedNum) {
      const inCore = federationIdCoreDigits(incomingFedNum);
      matched =
        athletesList.find((ex) => {
          if (ex.federation_id.toUpperCase() !== incomingFedScope) return false;
          const exNum = normalizeFederationIdNumber(ex.federation_id_number);
          if (!exNum) return false;
          if (exNum === incomingFedNum) return true;
          const exCore = federationIdCoreDigits(exNum);
          return inCore.length >= 4 && exCore === inCore;
        }) || null;
      if (matched) matchedByLevel = 1;
    }

    // NIVEL 2: Coincidencia por identidad normalizada + fecha de nacimiento (exacta o flexible)
    if (!matched && parsedBirthIso && !incoming.birth_date_estimated) {
      matched =
        athletesList.find((ex) => {
          if (!ex.birth_date || ex.birth_date !== parsedBirthIso) return false;
          if (
            incoming.gender &&
            ex.gender &&
            incoming.gender !== "X" &&
            ex.gender !== "X" &&
            incoming.gender.toUpperCase() !== ex.gender.toUpperCase()
          ) {
            return false;
          }
          const sim = sameIdentityByName(cleanFirst, cleanLast, ex.first_name, ex.last_name);
          return sim.exact || sim.flexible;
        }) || null;
      if (matched) matchedByLevel = 2;
    }

    // NIVEL 3: Protección de fecha de nacimiento cuando coincide nombre exacto pero difiere birth_date
    if (!matched) {
      const exactNameCandidate = athletesList.find((ex) => {
        if (
          incoming.gender &&
          ex.gender &&
          incoming.gender !== "X" &&
          ex.gender !== "X" &&
          incoming.gender.toUpperCase() !== ex.gender.toUpperCase()
        ) {
          return false;
        }
        return sameIdentityByName(cleanFirst, cleanLast, ex.first_name, ex.last_name).exact;
      });

      if (exactNameCandidate) {
        // Si uno de los dos no tiene fecha o la entrante es estimada, se vincula directo
        if (!exactNameCandidate.birth_date || !parsedBirthIso || incoming.birth_date_estimated) {
          matched = exactNameCandidate;
          matchedByLevel = 3;
          if (!exactNameCandidate.birth_date && parsedBirthIso && !incoming.birth_date_estimated) {
            exactNameCandidate.birth_date = parsedBirthIso;
          }
        } else if (exactNameCandidate.birth_date !== parsedBirthIso) {
          // Nunca sobrescribir fecha validada distinta -> enviar a cola de conflictos
          matched = exactNameCandidate;
          matchedByLevel = 3;
          conflicts.push({
            id: `conflict-dob-${exactNameCandidate.id}-${conflicts.length + 1}`,
            conflict_type: "birth_date_mismatch",
            status: "pending",
            athlete_id: exactNameCandidate.id,
            athlete_name: `${exactNameCandidate.first_name} ${exactNameCandidate.last_name}`,
            existing_value: exactNameCandidate.birth_date,
            incoming_value: parsedBirthIso,
            message: `Conflicto de fecha de nacimiento para "${exactNameCandidate.first_name} ${exactNameCandidate.last_name}": registrada (${exactNameCandidate.birth_date}) vs. importada (${parsedBirthIso}).`,
            created_at: nowIso,
          });
        }
      }
    }

    if (matched) {
      athletesMatchedDuplicatesAvoided++;

      // Nivel 1: verificar también protección de birth_date si vino distinta
      if (
        matchedByLevel === 1 &&
        matched.birth_date &&
        parsedBirthIso &&
        !incoming.birth_date_estimated &&
        matched.birth_date !== parsedBirthIso
      ) {
        conflicts.push({
          id: `conflict-dob-${matched.id}-${conflicts.length + 1}`,
          conflict_type: "birth_date_mismatch",
          status: "pending",
          athlete_id: matched.id,
          athlete_name: `${matched.first_name} ${matched.last_name}`,
          existing_value: matched.birth_date,
          incoming_value: parsedBirthIso,
          message: `ID ${incomingFedNum} coincide con "${matched.first_name} ${matched.last_name}", pero difiere la fecha de nacimiento (${matched.birth_date} vs. ${parsedBirthIso}).`,
          created_at: nowIso,
        });
      }

      // Nivel 2/3: Completar federation_id_number si estaba vacío
      if (!matched.federation_id_number && incomingFedNum) {
        matched.federation_id_number = incomingFedNum;
        federationIdsBackfilled++;
      }

      // Nivel 3: Cambio de club sin duplicar perfil (SOLO cuando el campeonato es por Club;
      // cuando compite por Asociación o Estado se preserva intacto su club habitual).
      if (representationType === "club" && club.code && matched.current_club_code && matched.current_club_code !== club.code) {
        const prevMeetDate = matched.last_meet_date || "1900-01-01";
        const isMoreRecent = meetDateIso >= prevMeetDate;

        // Cerrar entrada anterior en historial y registrar nuevo club
        if (isMoreRecent) {
          const openEntry = matched.club_history.find((h) => h.to_date === null);
          if (openEntry) {
            openEntry.to_date = meetDateIso;
          }
          matched.club_history.push({
            club_id: club.id,
            club_code: club.code,
            club_name: club.name,
            from_date: meetDateIso,
            to_date: null,
            reason: "cambio_club",
          });
          matched.current_club_id = club.id;
          matched.current_club_code = club.code;
          matched.last_meet_date = meetDateIso;
          clubTransfersRecorded++;
        } else {
          // Evento histórico previo: añadir al historial si no existía ese tramo sin cambiar el club actual más reciente
          const existsInHistory = matched.club_history.some(
            (h) => h.club_code === club.code && h.from_date === meetDateIso
          );
          if (!existsInHistory) {
            matched.club_history.push({
              club_id: club.id,
              club_code: club.code,
              club_name: club.name,
              from_date: meetDateIso,
              to_date: prevMeetDate,
              reason: "importacion",
            });
            clubTransfersRecorded++;
          }
        }
      }

      keyToAthleteRecord.set(incoming.key, matched);
    } else {
      // NIVEL 4: Crear nuevo perfil de atleta
      const newAthlete: FederatedAthleteRecord = {
        id: `ath-${athletesList.length + 1}-${normFullName.replace(/\s+/g, "_").slice(0, 16)}`,
        federation_id_number: incomingFedNum || null,
        federation_id: incomingFedScope,
        first_name: cleanFirst,
        last_name: cleanLast,
        normalized_full_name: normFullName,
        birth_date: parsedBirthIso,
        birth_date_estimated: incoming.birth_date_estimated,
        gender: incoming.gender || null,
        current_club_id: club.id,
        current_club_code: club.code,
        club_history: [
          {
            club_id: club.id,
            club_code: club.code,
            club_name: club.name,
            from_date: meetDateIso,
            to_date: null,
            reason: "registro_inicial",
          },
        ],
        last_meet_date: meetDateIso,
      };

      athletesList.push(newAthlete);
      athletesCreated++;
      keyToAthleteRecord.set(incoming.key, newAthlete);
    }
  }

  // 3. Control Anti-Duplicados de Resultados y Fechas (Sección 5)
  const resultIndex = new Map<string, number>();
  for (let i = 0; i < resultsList.length; i++) {
    const r = resultsList[i]!;
    const key = `${r.athlete_id}|${r.meet_date}|${r.event_code}|${r.course}|${r.round}`;
    resultIndex.set(key, i);
  }

  for (const inc of rawResults) {
    const athlete = keyToAthleteRecord.get(inc.athleteKey);
    if (!athlete) continue;

    const clubAtMeet = inc.club_code
      ? resolveClubHierarchy(inc.club_code, undefined, clubsMap, { federationCode: fedCode }).club
      : keyToClubRecord.get(inc.athleteKey) ||
        resolveClubHierarchy(athlete.current_club_code, undefined, clubsMap, { federationCode: fedCode }).club;

    const resMeetDate =
      parseStrictDateToIso(inc.meet_date, { preferMdy: params.preferMdyDates }) || meetDateIso;
    const eventCode = inc.event_code || makeEventCode(inc.distance, inc.stroke);
    const dedupKey = `${athlete.id}|${resMeetDate}|${eventCode}|${inc.course}|${inc.round}`;

    const existingIdx = resultIndex.get(dedupKey);
    if (existingIdx !== undefined) {
      const existing = resultsList[existingIdx]!;
      const timeChanged = existing.final_time_ms !== inc.final_time_ms;
      const statusChanged = existing.status !== inc.status;

      if (!timeChanged && !statusChanged) {
        // Tiempo y estado idénticos -> ignorar
        resultsSkippedDuplicate++;
      } else {
        // Tiempo o estatus (ej. OK -> DQ/NS) cambió -> actualizar y registrar cambio
        resultChanges.push({
          athlete_id: athlete.id,
          athlete_name: `${athlete.first_name} ${athlete.last_name}`,
          event_code: eventCode,
          meet_date: resMeetDate,
          course: inc.course,
          round: inc.round,
          previous_time_ms: existing.final_time_ms,
          new_time_ms: inc.final_time_ms,
          previous_status: existing.status,
          new_status: inc.status,
        });

        resultsList[existingIdx] = {
          ...existing,
          final_time_ms: inc.final_time_ms,
          seed_time_ms: inc.seed_time_ms ?? existing.seed_time_ms,
          status: inc.status,
          place: inc.place ?? existing.place,
          club_id_at_meet: clubAtMeet.id,
          club_code_at_meet: clubAtMeet.code,
        };
        resultsUpdated++;
      }
    } else {
      const newRes: FederatedResultRecord = {
        id: `res-${resultsList.length + 1}`,
        athlete_id: athlete.id,
        club_id_at_meet: clubAtMeet.id,
        club_code_at_meet: clubAtMeet.code,
        association_code: clubAtMeet.association_code,
        state_name: clubAtMeet.state_name,
        federation_code: clubAtMeet.federation_code,
        meet_name: normalizeDisplayText(inc.meet_name) || defaultMeetName,
        meet_date: resMeetDate,
        event_code: eventCode,
        distance: inc.distance,
        stroke: inc.stroke,
        course: inc.course,
        round: inc.round,
        final_time_ms: inc.final_time_ms,
        seed_time_ms: inc.seed_time_ms,
        status: inc.status,
        place: inc.place,
      };
      resultsList.push(newRes);
      resultIndex.set(dedupKey, resultsList.length - 1);
      resultsAdded++;
    }
  }

  // 4. Agrupación jerárquica para reportes (Federación -> Estado -> Asociación -> Club)
  const hierarchicalSummary = buildHierarchicalSummary(
    Array.from(clubsMap.values()),
    athletesList,
    resultsList
  );

  return {
    totalProcessed: rawAthletes.length + rawResults.length,
    athletesCreated,
    athletesMatchedDuplicatesAvoided,
    federationIdsBackfilled,
    clubTransfersRecorded,
    clubsResolved: Array.from(clubsMap.values()),
    clubsCreatedPending,
    resultsAdded,
    resultsUpdated,
    resultsSkippedDuplicate,
    resultChanges,
    conflicts,
    invalidDatesRejected,
    athletes: athletesList,
    results: resultsList,
    hierarchicalSummary,
  };
}

// =====================================================================
// 4. REPORTES JERÁRQUICOS Y CONSOLIDACIÓN DE HISTORIAL (SECCIÓN 6)
// =====================================================================

export function buildHierarchicalSummary(
  clubs: HierarchicalClubRecord[],
  athletes: FederatedAthleteRecord[],
  results: FederatedResultRecord[]
): FederativeImportReport["hierarchicalSummary"] {
  const fedMap = new Map<string, Map<string, Map<string, HierarchicalClubRecord[]>>>();

  for (const c of clubs) {
    if (!fedMap.has(c.federation_code)) fedMap.set(c.federation_code, new Map());
    const stMap = fedMap.get(c.federation_code)!;
    if (!stMap.has(c.state_name)) stMap.set(c.state_name, new Map());
    const assocMap = stMap.get(c.state_name)!;
    if (!assocMap.has(c.association_code)) assocMap.set(c.association_code, []);
    assocMap.get(c.association_code)!.push(c);
  }

  return Array.from(fedMap.entries()).map(([federationCode, stMap]) => ({
    federationCode,
    states: Array.from(stMap.entries()).map(([stateName, assocMap]) => ({
      stateName,
      associations: Array.from(assocMap.entries()).map(([associationCode, clubList]) => ({
        associationCode,
        clubs: clubList.map((club) => ({
          clubCode: club.code,
          clubName: club.name,
          affiliationStatus: club.affiliation_status,
          athletesCount: athletes.filter((a) => a.current_club_code === club.code).length,
          resultsCount: results.filter((r) => r.club_code_at_meet === club.code).length,
        })),
      })),
    })),
  }));
}

/**
 * Filtra y agrupa resultados por Federación -> Estado -> Asociación -> Club -> Atleta.
 */
export function filterHierarchicalResults(
  results: FederatedResultRecord[],
  filter?: {
    federationCode?: string;
    stateName?: string;
    associationCode?: string;
    clubCode?: string;
    athleteId?: string;
  }
): FederatedResultRecord[] {
  return results.filter((r) => {
    if (filter?.federationCode && r.federation_code !== filter.federationCode) return false;
    if (filter?.stateName && r.state_name.toLowerCase() !== filter.stateName.toLowerCase()) return false;
    if (filter?.associationCode && r.association_code !== filter.associationCode) return false;
    if (filter?.clubCode && r.club_code_at_meet !== filter.clubCode) return false;
    if (filter?.athleteId && r.athlete_id !== filter.athleteId) return false;
    return true;
  });
}

/**
 * Consolida el historial completo de un atleta bajo su único perfil,
 * preservando su historial de clubes y el `club_code_at_meet` de cada resultado.
 */
export function getConsolidatedAthleteProfile(
  athleteId: string,
  athletes: FederatedAthleteRecord[],
  results: FederatedResultRecord[]
) {
  const athlete = athletes.find((a) => a.id === athleteId) || null;
  if (!athlete) return null;
  const athleteResults = results
    .filter((r) => r.athlete_id === athleteId)
    .sort((a, b) => b.meet_date.localeCompare(a.meet_date));

  return {
    athlete,
    clubsRepresented: Array.from(new Set(athleteResults.map((r) => r.club_code_at_meet))),
    results: athleteResults,
  };
}
