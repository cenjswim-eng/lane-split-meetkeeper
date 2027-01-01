/**
 * Escudo de Interoperabilidad Hy-Tek (.ZIP / .HY3 / .SD3 / .CL2)
 *
 * 1. Decodificación segura Windows-1252 con limpieza de UTF-8 BOM y validación de registros.
 * 2. Emparejamiento jerárquico dentro del club (`club_id`):
 *    - Prioridad 1: `federation_id` exacto (ignorando puntos, guiones y prefijo V-/E-).
 *    - Prioridad 2: `birth_date` + nombre normalizado exacto (`Apellido, Nombre`).
 *    - Prioridad 3: `birth_date` + similitud alta (>= 0.70) -> marcado como "possible_duplicate"
 *      para resolución manual del entrenador en la Vista Previa Pre-Flight.
 * 3. Cruce automático de delegaciones (`ADAEL`, `LAR`, `LARA`, `UNAT`, etc.) sin duplicar
 *    ni sobrescribir el `club_id` original del nadador.
 * 4. Deduplicación compuesta de resultados (`athlete_id + meet_id + event + time + round`)
 *    para evitar duplicados en re-uploads del mismo torneo.
 */

import type { ParsedAthlete, ParsedFile, ParsedResult } from "./types.ts";

export interface ClubRosterAthleteRecord {
  id: string;
  club_id?: string | null;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  gender: string | null;
  federation_id?: string | null;
  team_code?: string | null;
}

export interface ExistingMeetResultRecord {
  id?: string;
  athlete_id: string;
  meet_id: string;
  meet_name?: string | null;
  meet_start_date?: string | null;
  distance: number;
  stroke: number;
  course?: string | null;
  round?: string | null;
  final_time_ms: number | null;
  seed_time_ms?: number | null;
}

export type AthleteMatchKind =
  | "matched_federation_id"
  | "matched_exact_name_dob"
  | "possible_duplicate"
  | "new_athlete";

export interface AnalyzedAthletePreview {
  parsedKey: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  gender: string | null;
  federationId: string | null;
  incomingTeamCode: string;
  competedAsDelegation: boolean;
  matchKind: AthleteMatchKind;
  matchedFieldLabel: string;
  similarityScore: number;
  matchedAthlete: ClubRosterAthleteRecord | null;
  candidateMatches: Array<{ athlete: ClubRosterAthleteRecord; score: number }>;
  resultCount: number;
}

export interface HytekPreflightAnalysis {
  meetName: string;
  startDate: string | null;
  endDate: string | null;
  course: "LCM" | "SCM" | "SCY";
  totalAthletes: number;
  newAthletesCount: number;
  matchedAthletesCount: number;
  possibleDuplicatesCount: number;
  delegationMatchesCount: number;
  e2ResultsCount: number;
  e1EntriesCount: number;
  totalSwimsCount: number;
  duplicateSwimsCount: number;
  newSwimsCount: number;
  recordCounts: {
    c1: number;
    d1: number;
    e1: number;
    e2: number;
  };
  warnings: string[];
  criticalErrors: string[];
  hasCriticalErrors: boolean;
  athletes: AnalyzedAthletePreview[];
}

export const KNOWN_DELEGATION_CODES = new Set([
  "ADAEL",
  "LAR",
  "LARA",
  "UN",
  "UNAT",
  "FEVEDA",
  "MIR",
  "CAR",
  "ZUL",
  "DC",
  "ARAG",
  "BOL",
  "TAC",
  "MER",
  "ANZ",
]);

/**
 * Sanitiza texto extraído de archivos importados (nombres de atletas, clubes, torneos)
 * para prevenir XSS, inyección de etiquetas HTML, caracteres de control y prototipos reservados.
 */
export function sanitizeImportedText(raw: string | null | undefined, maxLength = 120): string {
  const cleaned = (raw ?? "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/javascript:/gi, "")
    .replace(/on\w+\s*=/gi, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";
  if (/^(?:__proto__|constructor|prototype)$/i.test(cleaned)) return "";
  return cleaned.slice(0, maxLength);
}

/**
 * Convierte errores técnicos en mensajes seguros para el usuario sin exponer
 * rutas locales del sistema, stack traces ni detalles internos de servidor.
 */
export function toSafeImportErrorMessage(err: unknown, fallback = "No se pudo procesar el archivo."): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (!raw.trim()) return fallback;
  const firstLine = raw.split(/\r?\n/)[0]?.trim() ?? "";
  const scrubbed = firstLine
    .replace(/[A-Za-z]:\\[^\s"']+/g, "[ruta]")
    .replace(/\/(?:Users|home|var|tmp|srv|app)\/[^\s"']+/g, "[ruta]");
  return scrubbed.slice(0, 260) || fallback;
}

/** Decodifica bytes Windows-1252 eliminando BOM UTF-8 si existiera sin desplazar columnas fijas. */
export function decodeWin1252StripBom(bytes: Uint8Array): string {
  let clean = bytes;
  if (clean.length >= 3 && clean[0] === 0xef && clean[1] === 0xbb && clean[2] === 0xbf) {
    clean = clean.subarray(3);
  } else if (
    clean.length >= 2 &&
    ((clean[0] === 0xff && clean[1] === 0xfe) || (clean[0] === 0xfe && clean[1] === 0xff))
  ) {
    clean = clean.subarray(2);
  }
  try {
    return new TextDecoder("windows-1252").decode(clean);
  } catch {
    return new TextDecoder("iso-8859-1").decode(clean);
  }
}

/** Valida que el contenido crudo de `.hy3` / `.sd3` / `.cl2` tenga estructura válida no vacía. */
export function validateHytekStructureText(
  fileName: string,
  text: string
): { valid: boolean; format: "HY3" | "SDIF" | "SETUP" | null; error?: string; counts: Record<string, number> } {
  const counts: Record<string, number> = {};
  if (!text || !text.trim()) {
    return { valid: false, format: null, error: `El archivo "${fileName}" está vacío.`, counts };
  }

  const lower = fileName.toLowerCase();
  if (/\.(ev3|hyv)$/.test(lower)) {
    return { valid: true, format: "SETUP", counts };
  }

  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim().length > 0);
  const firstCode = (lines[0] ?? "").slice(0, 2);
  const isHy3 = lower.endsWith(".hy3") || (firstCode === "A1" && !/\.(cl2|sd3)$/.test(lower));
  const isSdif = lower.endsWith(".cl2") || lower.endsWith(".sd3") || firstCode === "A0";

  if (!isHy3 && !isSdif) {
    return {
      valid: false,
      format: null,
      error: `El archivo "${fileName}" no tiene un encabezado Hy-Tek reconocido (A1 o A0).`,
      counts,
    };
  }

  const validCodes = isHy3
    ? ["A1", "B1", "B2", "C1", "C2", "C3", "D1", "E1", "E2", "F1", "F2", "F3", "G1", "Z0"]
    : ["A0", "B1", "B2", "C1", "C2", "D0", "D3", "E0", "F0", "G0", "Z0"];

  for (const line of lines) {
    const code = line.slice(0, 2);
    if (validCodes.includes(code)) {
      counts[code] = (counts[code] ?? 0) + 1;
    }
  }

  const recognized = Object.values(counts).reduce((a, b) => a + b, 0);
  if (recognized === 0) {
    return {
      valid: false,
      format: isHy3 ? "HY3" : "SDIF",
      error: `El archivo "${fileName}" está corrupto o no contiene registros válidos (${validCodes.slice(0, 6).join(", ")}).`,
      counts,
    };
  }

  if (isHy3 && (counts.D1 ?? 0) === 0 && (counts.E1 ?? 0) === 0 && (counts.E2 ?? 0) === 0) {
    return {
      valid: false,
      format: "HY3",
      error: `El archivo "${fileName}" no contiene atletas (D1) ni pruebas/tiempos (E1, E2).`,
      counts,
    };
  }

  if (isSdif && (counts.D0 ?? 0) === 0) {
    return {
      valid: false,
      format: "SDIF",
      error: `El archivo "${fileName}" no contiene registros individuales D0.`,
      counts,
    };
  }

  return { valid: true, format: isHy3 ? "HY3" : "SDIF", counts };
}

/** Normaliza cédula / ID federativo para comparación insensible a puntos, guiones y prefijo V-/E-. */
export function normalizeCedulaKey(raw: string | null | undefined): string {
  const s = (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (!s) return "";
  const veDigits = s.match(/^[VE](\d{6,9})$/);
  return veDigits ? veDigits[1]! : s;
}

/** Normaliza nombre y apellido eliminando tildes, comas y espacios extra, en orden `apellido nombre`. */
export function normalizePersonTokens(first: string | null | undefined, last: string | null | undefined): string {
  const clean = `${last ?? ""} ${first ?? ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  return clean.split(" ").filter(Boolean).sort().join(" ");
}

/** Coeficiente de similitud de bigramas Dice + coincidencia por subconjunto de palabras. */
export function computePersonSimilarity(
  aFirst: string,
  aLast: string,
  bFirst: string,
  bLast: string
): number {
  const normA = normalizePersonTokens(aFirst, aLast);
  const normB = normalizePersonTokens(bFirst, bLast);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const tokensA = new Set(normA.split(" "));
  const tokensB = new Set(normB.split(" "));
  const shared = [...tokensA].filter((t) => tokensB.has(t));
  // Caso típico: segundo nombre omitido ("Juan Perez" vs "Juan Carlos Perez") con mismo apellido
  if (shared.length >= 2 && shared.length === Math.min(tokensA.size, tokensB.size)) {
    return 0.88;
  }

  if (normA.length < 2 || normB.length < 2) return 0;
  const bigramsA = new Map<string, number>();
  for (let i = 0; i < normA.length - 1; i++) {
    const bg = normA.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }
  let intersections = 0;
  for (let i = 0; i < normB.length - 1; i++) {
    const bg = normB.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      bigramsA.set(bg, count - 1);
      intersections++;
    }
  }
  return (2 * intersections) / (normA.length + normB.length - 2);
}

/**
 * Empareja un atleta entrante contra el roster del club (`club_id`) aplicando
 * la jerarquía estricta de Prioridades 1 -> 2 -> 3.
 */
export function matchAthletePriorityHierarchy(
  incoming: Pick<ParsedAthlete, "firstName" | "lastName" | "birthDate" | "federationId" | "gender" | "teamCode">,
  clubAthletes: readonly ClubRosterAthleteRecord[]
): {
  kind: AthleteMatchKind;
  matchedFieldLabel: string;
  match: ClubRosterAthleteRecord | null;
  score: number;
  candidates: Array<{ athlete: ClubRosterAthleteRecord; score: number }>;
} {
  const inCedula = normalizeCedulaKey(incoming.federationId);

  // Prioridad 1: Coincidencia exacta por federation_id (incluso si nadó por ADAEL/LARA)
  if (inCedula.length >= 3) {
    const byId = clubAthletes.find((a) => normalizeCedulaKey(a.federation_id) === inCedula);
    if (byId) {
      return {
        kind: "matched_federation_id",
        matchedFieldLabel: "federation_id",
        match: byId,
        score: 1,
        candidates: [{ athlete: byId, score: 1 }],
      };
    }
  }

  // Prioridad 2: Match por birth_date exacta + similitud de nombre normalizado >= 85%
  const inNorm = normalizePersonTokens(incoming.firstName, incoming.lastName);
  if (incoming.birthDate && inNorm) {
    const sameDobScored = clubAthletes
      .filter((a) => a.birth_date === incoming.birthDate)
      .map((a) => ({
        athlete: a,
        score: computePersonSimilarity(incoming.firstName, incoming.lastName, a.first_name, a.last_name),
      }))
      .sort((a, b) => b.score - a.score);

    const bestAuto = sameDobScored[0];
    if (bestAuto && bestAuto.score >= 0.85) {
      const pct = Math.round(bestAuto.score * 100);
      return {
        kind: "matched_exact_name_dob",
        matchedFieldLabel: `birth_date + nombre (${pct}%)`,
        match: bestAuto.athlete,
        score: bestAuto.score,
        candidates: [bestAuto],
      };
    }

    // Prioridad 3A: Misma fecha de nacimiento + similitud media (65%–84%) -> Posible duplicado
    const mediumCandidates = sameDobScored.filter((c) => c.score >= 0.65 && c.score < 0.85);
    if (mediumCandidates.length > 0) {
      const pct = Math.round(mediumCandidates[0]!.score * 100);
      return {
        kind: "possible_duplicate",
        matchedFieldLabel: `Misma fecha nac. + similitud ${pct}%`,
        match: null,
        score: mediumCandidates[0]!.score,
        candidates: mediumCandidates.slice(0, 3),
      };
    }
  }

  // Prioridad 3B: Conflicto de fecha de nacimiento con nombre altamente coincidente (>= 85%)
  if (inNorm) {
    const nameConflicts = clubAthletes
      .filter((a) => !incoming.birthDate || !a.birth_date || a.birth_date !== incoming.birthDate)
      .map((a) => ({
        athlete: a,
        score: computePersonSimilarity(incoming.firstName, incoming.lastName, a.first_name, a.last_name),
      }))
      .filter((c) => c.score >= 0.85)
      .sort((a, b) => b.score - a.score);

    if (nameConflicts.length > 0) {
      const pct = Math.round(nameConflicts[0]!.score * 100);
      return {
        kind: "possible_duplicate",
        matchedFieldLabel: `Conflicto fecha nac. (${pct}% nombre)`,
        match: null,
        score: nameConflicts[0]!.score,
        candidates: nameConflicts.slice(0, 3),
      };
    }
  }

  return { kind: "new_athlete", matchedFieldLabel: "Nuevo registro", match: null, score: 0, candidates: [] };
}

/** Clave compuesta para detectar resultados ya existentes y evitar duplicar al re-subir ZIP. */
export function buildResultDedupKey(params: {
  athleteId: string;
  meetName: string;
  meetStartDate: string | null;
  distance: number;
  stroke: number;
  round: string | null | undefined;
  finalTimeMs: number | null;
  seedTimeMs?: number | null;
}): string {
  const normMeet = params.meetName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const r = (params.round || "F").toUpperCase().slice(0, 1);
  return `${params.athleteId}|${normMeet}|${params.meetStartDate ?? ""}|${params.distance}|${params.stroke}|${r}|${params.finalTimeMs ?? "NULL"}|${params.seedTimeMs ?? "NULL"}`;
}

/**
 * Construye el reporte completo de Pre-Flight para el Modal de Vista Previa antes
 * de escribir una sola fila en Supabase.
 */
export function analyzeParsedHytekForPreflight(params: {
  parsed: ParsedFile;
  clubAthletes: readonly ClubRosterAthleteRecord[];
  existingResults?: readonly ExistingMeetResultRecord[];
  activeClubCode?: string | null;
  activeClubId?: string | null;
}): HytekPreflightAnalysis {
  const { parsed, clubAthletes, existingResults = [], activeClubCode = "", activeClubId = null } = params;

  // Filtrar roster estrictamente al club del usuario si activeClubId está disponible
  const scopedClubAthletes = activeClubId
    ? clubAthletes.filter((a) => !a.club_id || a.club_id === activeClubId)
    : clubAthletes;

  const cleanClubCode = (activeClubCode || "").trim().toUpperCase();
  const existingResultKeys = new Set(
    existingResults.map((r) =>
      buildResultDedupKey({
        athleteId: r.athlete_id,
        meetName: r.meet_name || parsed.meet.name,
        meetStartDate: r.meet_start_date ?? parsed.meet.startDate,
        distance: r.distance,
        stroke: r.stroke,
        round: r.round,
        finalTimeMs: r.final_time_ms,
        seedTimeMs: r.seed_time_ms,
      })
    )
  );

  const resultsByAthleteKey = new Map<string, ParsedResult[]>();
  let e2ResultsCount = 0;
  let e1EntriesCount = 0;
  for (const r of parsed.results) {
    const arr = resultsByAthleteKey.get(r.athleteKey) ?? [];
    arr.push(r);
    resultsByAthleteKey.set(r.athleteKey, arr);
    if (r.finalMs != null || r.isDq || ["DQ", "NS", "SCR", "DNF"].includes(r.status ?? "")) {
      e2ResultsCount++;
    } else {
      e1EntriesCount++;
    }
  }

  const warnings = [...(parsed.warnings ?? [])];
  const criticalErrors: string[] = [];

  if (!parsed.athletes.length) {
    criticalErrors.push("No se detectaron atletas válidos en el archivo.");
  }
  if (!parsed.results.length) {
    criticalErrors.push("No se detectaron pruebas ni tiempos (E1/E2) para importar.");
  }

  let newAthletesCount = 0;
  let matchedAthletesCount = 0;
  let possibleDuplicatesCount = 0;
  let delegationMatchesCount = 0;
  let duplicateSwimsCount = 0;
  let newSwimsCount = 0;

  const athletes: AnalyzedAthletePreview[] = parsed.athletes.map((a) => {
    const res = matchAthletePriorityHierarchy(a, scopedClubAthletes);
    const athSwims = resultsByAthleteKey.get(a.key) ?? [];
    const incomingTeam = (a.teamCode || "").trim().toUpperCase();
    const isDifferentTeam = Boolean(cleanClubCode && incomingTeam && incomingTeam !== cleanClubCode);
    const isDelegation = Boolean(
      res.match && isDifferentTeam && (KNOWN_DELEGATION_CODES.has(incomingTeam) || isDifferentTeam)
    );

    if (res.kind === "new_athlete") newAthletesCount++;
    else if (res.kind === "possible_duplicate") possibleDuplicatesCount++;
    else matchedAthletesCount++;

    if (isDelegation) {
      delegationMatchesCount++;
      warnings.push(
        `${a.lastName}, ${a.firstName}: compitió bajo código "${incomingTeam}"; se vinculará a tu club (${cleanClubCode}) sin duplicar ni sobrescribir su club de origen.`
      );
    }
    if (!a.birthDate) {
      warnings.push(`${a.lastName}, ${a.firstName}: falta fecha de nacimiento; el emparejamiento por edad puede ser parcial.`);
    }

    if (res.match) {
      for (const sw of athSwims) {
        const key = buildResultDedupKey({
          athleteId: res.match.id,
          meetName: parsed.meet.name,
          meetStartDate: parsed.meet.startDate,
          distance: sw.distance,
          stroke: sw.stroke,
          round: sw.round,
          finalTimeMs: sw.finalMs,
          seedTimeMs: sw.seedMs,
        });
        if (existingResultKeys.has(key)) duplicateSwimsCount++;
        else newSwimsCount++;
      }
    } else {
      newSwimsCount += athSwims.length;
    }

    return {
      parsedKey: a.key,
      firstName: a.firstName,
      lastName: a.lastName,
      birthDate: a.birthDate,
      gender: a.gender,
      federationId: a.federationId,
      incomingTeamCode: incomingTeam,
      competedAsDelegation: isDelegation,
      matchKind: res.kind,
      matchedFieldLabel: res.matchedFieldLabel,
      similarityScore: res.score,
      matchedAthlete: res.match,
      candidateMatches: res.candidates,
      resultCount: athSwims.length,
    };
  });

  if (duplicateSwimsCount > 0) {
    warnings.push(
      `Se detectaron ${duplicateSwimsCount} marca(s) idéntica(s) ya guardadas en este torneo: se omitirán automáticamente para evitar duplicados.`
    );
  }

  const normalizedCourse: "LCM" | "SCM" | "SCY" =
    parsed.meet.course === "SCM"
      ? "SCM"
      : parsed.meet.course === "SCY"
        ? "SCY"
        : "LCM";

  return {
    meetName: parsed.meet.name?.trim() || "Torneo sin nombre",
    startDate: parsed.meet.startDate,
    endDate: parsed.meet.endDate,
    course: normalizedCourse,
    totalAthletes: parsed.athletes.length,
    newAthletesCount,
    matchedAthletesCount,
    possibleDuplicatesCount,
    delegationMatchesCount,
    e2ResultsCount,
    e1EntriesCount,
    totalSwimsCount: parsed.results.length,
    duplicateSwimsCount,
    newSwimsCount,
    recordCounts: {
      c1: parsed.teams.length,
      d1: parsed.athletes.length,
      e1: e1EntriesCount,
      e2: e2ResultsCount,
    },
    warnings: [...new Set(warnings)],
    criticalErrors,
    hasCriticalErrors: criticalErrors.length > 0,
    athletes,
  };
}

/** Convierte las decisiones automáticas + resoluciones manuales del usuario en mapa `parsedKey -> athleteId`. */
export function resolveAthleteLinksMap(
  analysis: HytekPreflightAnalysis,
  manualSelections: Record<string, string | "NEW">
): Record<string, string> {
  const links: Record<string, string> = {};
  for (const row of analysis.athletes) {
    const manual = manualSelections[row.parsedKey];
    if (manual === "NEW") continue;
    if (manual) {
      links[row.parsedKey] = manual;
      continue;
    }
    if (row.matchedAthlete) {
      links[row.parsedKey] = row.matchedAthlete.id;
    } else if (row.matchKind === "possible_duplicate" && row.candidateMatches[0]) {
      // Por defecto si no eligió "NEW", sugiere el candidato más alto solo cuando el usuario lo confirme
    }
  }
  return links;
}
