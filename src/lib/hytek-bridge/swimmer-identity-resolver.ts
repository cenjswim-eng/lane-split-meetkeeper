/**
 * Swimmer Identity Resolver & Strict Club Isolation Engine
 * 
 * Implementa resolución difusa de identidad, unificación de perfiles de atletas
 * y aislamiento estricto de club para evitar contaminación con datos de otros equipos.
 * 
 * Basado en la especificación de similitud tokenizada (Gestalt / Ratcliff-Obershelp)
 * y resolución federativa (FEVEDA / USS / FINA / Cédula).
 */

import type { ParsedFile, ParsedAthlete, ParsedTeam } from "../hytek/types";
import { normalizeTeamCode } from "@/data/fevedaClubs";

export interface DBSwimmer {
  id: string;
  full_name: string;
  dob?: string | null;
  fed_id?: string | null;
  is_club_member?: boolean;
  aliases?: string[];
  team_code?: string | null;
  [key: string]: any;
}

export interface ParsedMeetEntry {
  name: string;
  dob: string;
  id?: string;
  team_code?: string;
  [key: string]: any;
}

export interface MergedProfileLog {
  swimmer_id: string;
  full_name: string;
  added_alias: string;
}

export interface ProcessedMeetResults<T extends ParsedMeetEntry = ParsedMeetEntry> {
  imported_results: Array<T & { swimmer_id: string | null; matched_name?: string }>;
  imported_count: number;
  skipped_external: number;
  merged_profiles: MergedProfileLog[];
}

/**
 * Encuentra el bloque coincidente más largo entre dos cadenas (Ratcliff-Obershelp).
 */
function findLongestMatch(
  a: string,
  b: string,
  alo: number,
  ahi: number,
  blo: number,
  bhi: number
): [number, number, number] {
  let bestI = alo;
  let bestJ = blo;
  let bestSize = 0;

  for (let i = alo; i < ahi; i++) {
    for (let j = blo; j < bhi; j++) {
      let k = 0;
      while (i + k < ahi && j + k < bhi && a[i + k] === b[j + k]) {
        k++;
      }
      if (k > bestSize) {
        bestI = i;
        bestJ = j;
        bestSize = k;
      }
    }
  }

  return [bestI, bestJ, bestSize];
}

/**
 * Calcula recursivamente la suma de caracteres coincidentes en todas las subcadenas.
 */
function getMatchingBlocks(
  a: string,
  b: string,
  alo: number,
  ahi: number,
  blo: number,
  bhi: number
): number {
  const [i, j, k] = findLongestMatch(a, b, alo, ahi, blo, bhi);
  if (k === 0) return 0;

  let matchCount = k;

  if (alo < i && blo < j) {
    matchCount += getMatchingBlocks(a, b, alo, i, blo, j);
  }

  if (i + k < ahi && j + k < bhi) {
    matchCount += getMatchingBlocks(a, b, i + k, ahi, j + k, bhi);
  }

  return matchCount;
}

/**
 * Calcula el ratio de similitud Ratcliff-Obershelp (0.0 a 1.0),
 * equivalente a difflib.SequenceMatcher(None, a, b).ratio() en Python.
 */
export function sequenceMatcherRatio(a: string, b: string): number {
  if (a === b) return 1.0;
  const totalLen = a.length + b.length;
  if (totalLen === 0) return 1.0;
  const matches = getMatchingBlocks(a, b, 0, a.length, 0, b.length);
  return (2.0 * matches) / totalLen;
}

/**
 * Normaliza fechas de nacimiento para que formatos ISO (YYYY-MM-DD),
 * Hy-Tek SDIF (MMDDYYYY) o DD/MM/YYYY puedan compararse con precisión.
 */
export function normalizeDob(dob: string | null | undefined): string {
  if (!dob) return "";
  const clean = dob.trim();

  // Caso 1: YYYY-MM-DD o YYYY/MM/DD
  const isoMatch = clean.match(/^(\d{4})[-/.](\d{2})[-/.](\d{2})$/);
  if (isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return `${mm}${dd}${yyyy}`;
  }

  // Caso 2: DD/MM/YYYY o DD-MM-YYYY
  const dmyMatch = clean.match(/^(\d{2})[-/.](\d{2})[-/.](\d{4})$/);
  if (dmyMatch) {
    const [, dd, mm, yyyy] = dmyMatch;
    return `${mm}${dd}${yyyy}`;
  }

  // Caso 3: Solo dígitos
  const digits = clean.replace(/\D/g, "");
  if (digits.length === 8) {
    // Si empieza por 19xx o 20xx, está en formato YYYYMMDD
    if (/^(19|20)\d{6}$/.test(digits)) {
      const yyyy = digits.slice(0, 4);
      const mm = digits.slice(4, 6);
      const dd = digits.slice(6, 8);
      return `${mm}${dd}${yyyy}`;
    }
    return digits; // Asumir MMDDYYYY
  }

  return digits;
}

export class SwimmerIdentityResolver {
  private swimmers: DBSwimmer[];

  /**
   * @param dbSwimmers Lista de atletas registrados en la base de datos del club.
   * Ejemplo: [{ id: "uuid-1", full_name: "Perez, Juan", dob: "05142010", fed_id: "12345", is_club_member: true, aliases: ["JSWIM"] }]
   */
  constructor(dbSwimmers: DBSwimmer[]) {
    this.swimmers = dbSwimmers;
  }

  /**
   * Elimina tildes, comas, espacios extra y ordena alfabéticamente los tokens.
   * Ejemplo: "Perez, Juan Carlos" -> "carlos juan perez"
   *          "Juan Carlos Perez"   -> "carlos juan perez"
   */
  public static normalizeName(rawName: string): string {
    if (!rawName) return "";
    // Quitar acentos mediante descomposición canónica NFKD
    const nfkd = rawName.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    // Limpiar caracteres especiales y pasar a minúsculas
    const clean = nfkd.replace(/[^a-zA-Z\s]/g, " ").toLowerCase();
    // Ordenar palabras para igualar "Perez, Juan Carlos" con "Juan Carlos Perez"
    const tokens = clean.trim().split(/\s+/).filter(Boolean).sort();
    return tokens.join(" ");
  }

  /**
   * Calcula el porcentaje de similitud entre dos nombres (0.0 a 1.0).
   */
  public nameSimilarity(nameA: string, nameB: string): number {
    const normA = SwimmerIdentityResolver.normalizeName(nameA);
    const normB = SwimmerIdentityResolver.normalizeName(nameB);
    return sequenceMatcherRatio(normA, normB);
  }

  /**
   * Busca si el atleta ya existe en la base de datos del club:
   * 1. Coincidencia por ID Federativo (FEVEDA / USS / FINA / Cédula)
   * 2. Coincidencia por Fecha de Nacimiento + Similitud de Nombre (>= 85%)
   */
  public findMatchingSwimmer(
    name: string,
    dob: string,
    fedId: string = ""
  ): DBSwimmer | null {
    const cleanFedId = (fedId || "").trim();
    const cleanFedIdNum = cleanFedId.replace(/^[VvEeJj]-?/, "");
    const normTargetDob = normalizeDob(dob);

    for (const swimmer of this.swimmers) {
      // 1. Coincidencia por ID Federativo (FEVEDA / USS / FINA / Cédula)
      if (cleanFedId && cleanFedId.length > 3 && swimmer.fed_id) {
        const swimmerFedId = swimmer.fed_id.trim();
        const swimmerFedIdNum = swimmerFedId.replace(/^[VvEeJj]-?/, "");

        if (
          swimmerFedId.toUpperCase() === cleanFedId.toUpperCase() ||
          (cleanFedIdNum.length > 3 && swimmerFedIdNum === cleanFedIdNum)
        ) {
          return swimmer;
        }
      }

      // 2. Coincidencia por Fecha de Nacimiento + Similitud de Nombre (>= 85%)
      const swimmerDob = normalizeDob(swimmer.dob);
      if (normTargetDob && swimmerDob && normTargetDob === swimmerDob) {
        if (this.nameSimilarity(name, swimmer.full_name) >= 0.85) {
          return swimmer;
        }
      }
    }

    return null;
  }

  /**
   * Procesa resultados completos de un torneo garantizando:
   * - Aislamiento estricto de club: los atletas de otros clubes se descartan.
   * - Unificación de perfiles de atletas propios aunque hayan competido por ADAEL, LAR, LARA, UNAT, etc.
   * - Registro dinámico de alias para nadadores del club.
   */
  public processMeetResults<T extends ParsedMeetEntry = ParsedMeetEntry>(
    parsedEntries: T[],
    homeTeamCodes: string[]
  ): ProcessedMeetResults<T> {
    const imported_results: Array<T & { swimmer_id: string | null; matched_name?: string }> = [];
    const merged_profiles: MergedProfileLog[] = [];
    let skipped_external = 0;

    const homeCodesUpper = homeTeamCodes.map((c) => c.toUpperCase().trim()).filter(Boolean);

    for (const entry of parsedEntries) {
      const teamCode = (entry.team_code || "").toUpperCase().trim();
      const existingSwimmer = this.findMatchingSwimmer(
        entry.name,
        entry.dob,
        entry.id || ""
      );

      const isHomeTeam = teamCode ? homeCodesUpper.includes(teamCode) : false;
      const isRegisteredMember =
        existingSwimmer !== null &&
        (existingSwimmer.is_club_member === true || existingSwimmer.is_club_member === undefined);

      // Regla: Importar si pertenece al equipo local O si ya está registrado en el club
      if (isHomeTeam || isRegisteredMember) {
        const resultItem = { ...entry } as T & { swimmer_id: string | null; matched_name?: string };

        if (existingSwimmer) {
          // Unificación de perfil
          resultItem.swimmer_id = existingSwimmer.id;
          resultItem.matched_name = existingSwimmer.full_name;

          // Si compitió bajo otro código (ej. ADAEL, LARA, UNAT), se registra el alias
          if (teamCode && !homeCodesUpper.includes(teamCode)) {
            if (!existingSwimmer.aliases) {
              existingSwimmer.aliases = [];
            }
            if (!existingSwimmer.aliases.includes(teamCode)) {
              existingSwimmer.aliases.push(teamCode);
              merged_profiles.push({
                swimmer_id: existingSwimmer.id,
                full_name: existingSwimmer.full_name,
                added_alias: teamCode,
              });
            }
          }
        } else {
          resultItem.swimmer_id = null; // Nuevo atleta del club local
        }

        imported_results.push(resultItem);
      } else {
        skipped_external++;
      }
    }

    return {
      imported_results,
      imported_count: imported_results.length,
      skipped_external,
      merged_profiles,
    };
  }
}

export interface FilterParsedWithResolverOutput {
  filtered: ParsedFile;
  skippedExternal: number;
  mergedProfiles: MergedProfileLog[];
  matchedMembersCount: number;
}

/**
 * Filtra un archivo ParsedFile aplicando el SwimmerIdentityResolver:
 * 1. Admite nadadores que pertenezcan al código del club local (targetClubCodes).
 * 2. Admite nadadores registrados en la plantilla del club aunque compitan bajo otra sigla (ADAEL, LAR, UNAT).
 * 3. Descarta nadadores de otros clubes (skippedExternal) para garantizar el aislamiento estricto de club.
 */
export function filterParsedWithResolver(
  parsed: ParsedFile,
  targetClubCodes: string[],
  dbSwimmers?: DBSwimmer[]
): FilterParsedWithResolverOutput {
  const targetCodes = new Set(targetClubCodes.map((c) => c.toUpperCase().trim()));
  const resolver = new SwimmerIdentityResolver(dbSwimmers || []);

  const keptAthletes: ParsedAthlete[] = [];
  const mergedProfiles: MergedProfileLog[] = [];
  let skippedExternal = 0;
  let matchedMembersCount = 0;

  for (const ath of parsed.athletes) {
    const rawTeamCode = (ath.teamCode || "CLUB").toUpperCase().trim();
    const norm = normalizeTeamCode(rawTeamCode);
    const athleteTeamCode = norm.code;

    // Buscar si ya existe en la base de datos del club
    const fullName = `${ath.lastName}, ${ath.firstName}`;
    const matched = resolver.findMatchingSwimmer(
      fullName,
      ath.birthDate || "",
      ath.federationId || ""
    );

    const isHomeTeam = targetCodes.has(athleteTeamCode);
    const isRegisteredMember =
      matched !== null &&
      (matched.is_club_member === true || matched.is_club_member === undefined);

    if (isHomeTeam || isRegisteredMember) {
      if (isRegisteredMember && matched) {
        matchedMembersCount++;
        // Si compitió bajo otro código, registramos el alias
        if (athleteTeamCode && !targetCodes.has(athleteTeamCode)) {
          if (!matched.aliases) matched.aliases = [];
          if (!matched.aliases.includes(athleteTeamCode)) {
            matched.aliases.push(athleteTeamCode);
            mergedProfiles.push({
              swimmer_id: matched.id,
              full_name: matched.full_name,
              added_alias: athleteTeamCode,
            });
          }
        }
      }

      keptAthletes.push({
        ...ath,
        teamCode: isHomeTeam ? athleteTeamCode : (targetClubCodes[0] || athleteTeamCode),
      });
    } else {
      skippedExternal++;
    }
  }

  const athleteKeys = new Set(keptAthletes.map((a) => a.key));
  const results = parsed.results.filter((r) => athleteKeys.has(r.athleteKey));

  const teams: ParsedTeam[] = Array.from(
    new Map(
      keptAthletes.map((a) => {
        const norm = normalizeTeamCode(a.teamCode || "CLUB");
        return [norm.code, { code: norm.code, name: norm.name, lsc: norm.lsc }];
      })
    ).values()
  );

  return {
    filtered: {
      ...parsed,
      athletes: keptAthletes,
      results,
      teams,
      warnings: parsed.warnings.filter((w) => !/fecha de nacimiento/.test(w)),
    },
    skippedExternal,
    mergedProfiles,
    matchedMembersCount,
  };
}

