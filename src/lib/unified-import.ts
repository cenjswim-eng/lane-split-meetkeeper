/**
 * Módulo Central de Destinos de Importación de Resultados y Entry Lists
 * Ubicación: src/lib/unified-import.ts
 *
 * Permite tomar cualquier resultado o lista de inscripciones (Hy-Tek .hy3/.cl2/.zip, PDF, MDB, Enlace Web o Texto)
 * y destinarlo de forma flexible a:
 * 1. Ranking Estadal y Análisis de Rivales (todos los clubes adversarios para comparativas por edades)
 * 2. Mis Atletas / Mi Club Registrado (marcas personales, progresión y logros de mi club)
 * 3. Circuito Oficial FEVEDA / ADAEL 2026 (meets_2026, adael_clubs, official_results_2026)
 * 4. Base de Datos de Equipos (crea o actualiza el club y el roster de atletas que representan a cada equipo)
 */

import { supabase } from "@/integrations/supabase/client";
import { toSafeImportErrorMessage } from "./hytek/hytekImportShield";
import { rankingRowsFromParsed } from "./general-ranking";
import { saveRankingSwims } from "./general-ranking-data";
import { importParsed, type ImportSummary } from "@/lib/importer";
import { normalizeTeamCode } from "@/data/fevedaClubs";
import { filterParsedByClubCodes, restrictToRegistered, type RosterAthlete } from "@/lib/results-link";
import {
  filterParsedWithResolver,
  runFederativeImportEngine,
  parseStrictDateToIso,
  type DBSwimmer,
  type MergedProfileLog,
  type ImportConflictRecord,
  type FederativeImportReport,
  type FederatedAthleteRecord,
} from "@/lib/hytek-bridge";
import { syncFromParsedFileToAdael2026 } from "@/lib/adael-2026/service";
import type { ParsedFile } from "@/lib/hytek/types";
import type { EntityMappingRule, RepresentationType } from "@/lib/hytek/representationFilter";
import { buildClubGeneralSummaryFromParsed, type ClubGeneralSummary } from "@/lib/hytek/clubSummary";
import type { QueryClient } from "@tanstack/react-query";

export interface ImportDestinations {
  /** Destino 1: Ranking Estadal y Análisis de Rivales (todos los clubes adversarios para comparativas) */
  stateRanking: boolean;
  /** Destino 2: Mis Atletas / Mi Club Registrado (marcas personales, progresión y logros) */
  myClub: boolean;
  /** Destino 3: Circuito Oficial FEVEDA / ADAEL 2026 (meets_2026, adael_clubs, official_results_2026) */
  officialCircuit: boolean;
  /** Destino 4: Base de Datos de Equipos (crea cada club y asocia los atletas que lo representan) */
  teamDatabases: boolean;
}

export type DestinationPreset =
  | "all_in_one"
  | "entry_lists"
  | "rivals_only"
  | "my_club_only"
  | "custom";

export const DESTINATION_PRESETS: Record<
  Exclude<DestinationPreset, "custom">,
  {
    name: string;
    badge: string;
    description: string;
    destinations: ImportDestinations;
  }
> = {
  my_club_only: {
    name: "Solo Mi Equipo (Recomendado)",
    badge: "Equipo Exclusivo",
    description:
      "Modo equipo único: procesa y guarda exclusivamente los resultados y nadadores de tu club. Los datos de otros equipos se ignoran por completo.",
    destinations: {
      stateRanking: false,
      myClub: true,
      officialCircuit: true,
      teamDatabases: false,
    },
  },
  all_in_one: {
    name: "Torneo Completo (Todos los Equipos)",
    badge: "Todos los Clubes",
    description:
      "Carga todas las marcas de todos los clubes del torneo para el ranking estadal general.",
    destinations: {
      stateRanking: true,
      myClub: true,
      officialCircuit: true,
      teamDatabases: false,
    },
  },
  entry_lists: {
    name: "Entry Lists de Mi Equipo",
    badge: "Inscripciones",
    description:
      "Carga las pruebas sembradas e inscripciones de los atletas de tu club para el torneo.",
    destinations: {
      stateRanking: false,
      myClub: true,
      officialCircuit: true,
      teamDatabases: false,
    },
  },
  rivals_only: {
    name: "Solo Marcas de Competencias",
    badge: "Torneo",
    description:
      "Registra marcas generales de competencias sin alterar las fichas internas de tu club.",
    destinations: {
      stateRanking: false,
      myClub: true,
      officialCircuit: true,
      teamDatabases: false,
    },
  },
};

export interface UnifiedImportParams {
  fileName: string;
  parsed: ParsedFile;
  destinations: ImportDestinations;
  myClubCode?: string;
  clubId?: string;
  selectedClubs?: Set<string>;
  dbSwimmers?: DBSwimmer[];
  manualLinks?: Record<string, string>;
  /** Extraction sources (link, pasted table, live reader): keep only athletes already registered in the account. */
  registeredOnly?: boolean;
  /** Also keep every swimmer's swims in the separate general ranking (no athletes are created). */
  saveGeneralRanking?: boolean;
  rankingCatalog?: readonly EntityMappingRule[];
  representationType?: RepresentationType;
  entityMappings?: readonly EntityMappingRule[];
  queryClient?: QueryClient;
  onProgress?: (pct: number, stage: string) => void;
}

export interface UnifiedImportResult {
  meetId: string;
  meetName: string;
  totalProcessed: number;
  athletesNew: number;
  athletesMatched: number;
  duplicatesAvoided: number;
  totalAthletes: number;
  resultsImported: number;
  resultsAdded: number;
  resultsUpdated: number;
  resultsSkippedDuplicate: number;
  clubsCount: number;
  officialCircuitSaved: boolean;
  officialCircuitCount: number;
  stateRankingSaved: boolean;
  generalRankingSaved?: number;
  generalRankingFailed?: boolean;
  myClubSaved: boolean;
  teamDatabasesSynced: boolean;
  clubsCreated: number;
  pendingClubsCount: number;
  clubTransfersRecorded: number;
  conflicts: ImportConflictRecord[];
  hierarchicalSummary?: FederativeImportReport["hierarchicalSummary"];
  achievements?: string;
  skippedExternalCount?: number;
  mergedProfiles?: MergedProfileLog[];
  clubSummary?: ClubGeneralSummary;
}

/**
 * Registra y actualiza una competencia en el circuito oficial 2026 de ADAEL / FEVEDA.
 * Alimenta las tablas: meets_2026, adael_clubs y official_results_2026.
 */
export async function saveToOfficialCircuit2026(
  parsed: ParsedFile,
  options?: { selectedClubCodes?: Set<string> }
): Promise<{ success: boolean; meetId?: string; count: number; error?: string }> {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const meetStartDate = parsed.meet.startDate || today;
    const meetEndDate = parsed.meet.endDate || meetStartDate;
    const meetCourse = parsed.meet.course === "SCM" ? "SCM" : "LCM";
    const meetName = parsed.meet.name?.trim() || "Competencia Oficial 2026";

    // 1. Upsert meet en meets_2026
    const { data: meetRow, error: meetError } = await supabase
      .from("meets_2026" as any)
      .upsert(
        {
          name: meetName,
          start_date: meetStartDate,
          end_date: meetEndDate,
          course: meetCourse,
          location: parsed.meet.location || "Piscina Oficial",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "name,start_date,course" }
      )
      .select("id")
      .single();

    if (meetError || !(meetRow as any)?.id) {
      return {
        success: false,
        count: 0,
        error: meetError?.message || "No se pudo crear el registro en meets_2026",
      };
    }

    const meetId = (meetRow as any).id as string;

    // 2. Upsert clubes en adael_clubs
    const clubsPayload = parsed.teams.map((t) => {
      const norm = normalizeTeamCode(t.code, t.name);
      return {
        code: norm.code,
        name: norm.name,
        association: norm.lsc || "LARA",
        is_federated_2026: true,
        updated_at: new Date().toISOString(),
      };
    });

    if (clubsPayload.length > 0) {
      await supabase.from("adael_clubs" as any).upsert(clubsPayload, { onConflict: "code" });
    }

    // 3. Mapeo y preparación de resultados para official_results_2026
    const athMap = new Map(parsed.athletes.map((a) => [a.key, a]));
    const strokeMap: Record<number, string> = {
      1: "FREE",
      2: "BACK",
      3: "BREAST",
      4: "FLY",
      5: "IM",
    };

    const refYear = Number(meetStartDate.slice(0, 4)) || 2026;
    const validResults = parsed.results.filter((r) => {
      if ((!r.finalMs || r.finalMs <= 0) && (!r.seedMs || r.seedMs <= 0)) return false;
      if (r.isDq) return false;
      if (options?.selectedClubCodes && options.selectedClubCodes.size > 0) {
        const ath = athMap.get(r.athleteKey);
        const code = ath?.teamCode ? normalizeTeamCode(ath.teamCode).code : "";
        if (!options.selectedClubCodes.has(code)) return false;
      }
      return true;
    });

    const officialPayload = validResults.map((r) => {
      const ath = athMap.get(r.athleteKey);
      const norm = normalizeTeamCode(ath?.teamCode || "CLUB");
      const birthDate = ath?.birthDate || `${refYear - 14}-01-01`;
      const timeMs = r.finalMs && r.finalMs > 0 ? r.finalMs : (r.seedMs || 0);

      return {
        meet_id: meetId,
        swimmer_name: ath ? `${ath.lastName}, ${ath.firstName}` : "Atleta",
        birth_date: birthDate,
        gender: ath?.gender || r.gender || "M",
        club_code: norm.code,
        distance: r.distance,
        stroke: strokeMap[r.stroke] || "FREE",
        course: r.course === "SCM" ? "SCM" : "LCM",
        time_ms: timeMs,
        status: "OK",
        round: r.round || "F",
        is_relay_leadoff: false,
      };
    });

    // Guardado por lotes (chunks de 500) para prevenir desbordamiento de payload
    const CHUNK_SIZE = 500;
    for (let i = 0; i < officialPayload.length; i += CHUNK_SIZE) {
      const chunk = officialPayload.slice(i, i + CHUNK_SIZE);
      await supabase.from("official_results_2026" as any).upsert(chunk, {
        onConflict: "meet_id,swimmer_name,birth_date,distance,stroke,course,round,is_relay_leadoff",
      });
    }

    return {
      success: true,
      meetId,
      count: officialPayload.length,
    };
  } catch (err: any) {
    console.warn("Aviso al guardar en official_results_2026:", toSafeImportErrorMessage(err));
    return {
      success: false,
      count: 0,
      error: toSafeImportErrorMessage(err, "Error al sincronizar con official_results_2026"),
    };
  }
}

/**
 * Sincroniza la Base de Datos de Equipos y Atletas a partir de Entry Lists o torneos.
 * Para cada club presente en el archivo:
 * 1. Crea o actualiza el registro en `clubs` y `teams`.
 * 2. Asocia y registra a cada atleta con el club que representa (`athletes.club_id` y `athletes.team_id`).
 * 3. Registra sus pruebas de entrada en `meet_entries`.
 */
export async function syncTeamDatabasesFromEntries(
  parsed: ParsedFile,
  options?: { selectedClubCodes?: Set<string>; representationType?: RepresentationType }
): Promise<{
  success: boolean;
  clubsCreated: number;
  athletesLinked: number;
  teamsProcessed: number;
  error?: string;
}> {
  const repType: RepresentationType = options?.representationType ?? "club";
  try {
    const { data: auth } = await supabase.auth.getUser();
    const ownerId = auth?.user?.id ?? null;

    // 1. Obtener clubes y equipos existentes en la base de datos
    const [clubsRes, teamsRes] = await Promise.all([
      supabase.from("clubs").select("id, team_code, name, full_name"),
      supabase.from("teams").select("id, code, name"),
    ]);

    const existingClubs = (clubsRes.data ?? []) as Array<{ id: string; team_code: string | null; name: string }>;
    const existingTeams = (teamsRes.data ?? []) as Array<{ id: string; code: string; name: string }>;

    const clubMap = new Map<string, string>(); // code -> club_id
    const teamMap = new Map<string, string>(); // code -> team_id

    existingClubs.forEach((c) => {
      if (c.team_code) clubMap.set(c.team_code.toUpperCase(), c.id);
    });
    existingTeams.forEach((t) => {
      if (t.code) teamMap.set(t.code.toUpperCase(), t.id);
    });

    let clubsCreated = 0;
    let teamsProcessed = 0;

    // 2. Procesar cada equipo del entry list y asegurar su existencia en `clubs` y `teams` (solo si el torneo es Por Club)
    for (const t of parsed.teams) {
      if (repType !== "club") break;
      const norm = normalizeTeamCode(t.code, t.name);
      if (options?.selectedClubCodes && options.selectedClubCodes.size > 0) {
        if (!options.selectedClubCodes.has(norm.code)) continue;
      }
      teamsProcessed++;

      // A. Asegurar en `clubs`
      let clubId = clubMap.get(norm.code);
      if (!clubId) {
        // Buscar por nombre si no coincide código
        const matchByName = existingClubs.find(
          (c) => c.name.toLowerCase() === norm.name.toLowerCase()
        );
        if (matchByName) {
          clubId = matchByName.id;
          clubMap.set(norm.code, clubId);
        } else {
          try {
            const newClubPayload = {
              name: norm.name,
              full_name: norm.name,
              short_name: norm.name.length > 16 ? norm.name.slice(0, 16) : norm.name,
              team_code: norm.code,
              region_lsc: norm.lsc || norm.state || "Lara",
              country_code: "VEN",
              team_type: "AGE_GROUP",
              is_unattached: false,
              owner_id: ownerId,
            };

            const { data: created, error: clubErr } = await supabase
              .from("clubs")
              .insert(newClubPayload)
              .select("id")
              .single();

            if (!clubErr && created?.id) {
              clubId = created.id;
              clubMap.set(norm.code, clubId);
              clubsCreated++;
            }
          } catch (insertErr) {
            console.warn(`No se pudo crear club ${norm.code}:`, insertErr);
          }
        }
      }

      // B. Asegurar en `teams`
      let teamId = teamMap.get(norm.code);
      if (!teamId) {
        try {
          const { data: createdTeam } = await supabase
            .from("teams")
            .insert({
              code: norm.code,
              name: norm.name,
              lsc: norm.lsc || norm.state || "Lara",
              owner_id: ownerId,
            })
            .select("id")
            .single();

          if (createdTeam?.id) {
            teamId = createdTeam.id;
            teamMap.set(norm.code, teamId);
          }
        } catch {
          // Ignorar duplicados
        }
      }
    }

    // 3. Vincular y registrar atletas a su club correspondiente
    let athletesLinked = 0;
    const athMap = new Map(parsed.athletes.map((a) => [a.key, a]));

    // Leer atletas existentes del usuario para no duplicar
    const { data: existingAthletes } = await supabase
      .from("athletes")
      .select("id, first_name, last_name, birth_date, tm_athlete_id, club_id, team_id");

    const existingAthList = (existingAthletes ?? []) as Array<{
      id: string;
      first_name: string;
      last_name: string;
      birth_date: string | null;
      tm_athlete_id: string | null;
      club_id: string | null;
      team_id: string | null;
    }>;

    const refYear = Number((parsed.meet.startDate || "2026-01-01").slice(0, 4)) || 2026;

    for (const a of parsed.athletes) {
      const norm = normalizeTeamCode(a.teamCode || "CLUB");
      if (options?.selectedClubCodes && options.selectedClubCodes.size > 0) {
        if (!options.selectedClubCodes.has(norm.code)) continue;
      }

      const targetClubId = clubMap.get(norm.code) || null;
      const targetTeamId = teamMap.get(norm.code) || null;

      const normFirst = (a.firstName || "Atleta").trim().toLowerCase();
      const normLast = (a.lastName || "Desconocido").trim().toLowerCase();
      const birth = a.birthDate || `${refYear - 14}-01-01`;

      const match = existingAthList.find((e) => {
        if (a.tmId && e.tm_athlete_id === a.tmId) return true;
        const eFirst = e.first_name.trim().toLowerCase();
        const eLast = e.last_name.trim().toLowerCase();
        return eFirst === normFirst && eLast === normLast && (!e.birth_date || e.birth_date === birth);
      });

      if (match) {
        // Actualizar asociación de club SOLO si el torneo representa a su club; nunca sobrescribir club base si compitió por Asociación o Estado
        if (repType === "club" && targetClubId && (!match.club_id || match.club_id !== targetClubId)) {
          await supabase
            .from("athletes")
            .update({ club_id: targetClubId, team_id: targetTeamId })
            .eq("id", match.id);
          athletesLinked++;
        }
      } else {
        // Insertar atleta en la base de datos manteniendo club nulo si vino solo por Asociación o Estado
        try {
          const { error: athErr } = await supabase.from("athletes").insert({
            first_name: (a.firstName || "Atleta").trim(),
            last_name: (a.lastName || "Desconocido").trim(),
            birth_date: birth,
            gender: a.gender || "M",
            federation_id: a.federationId || null,
            club_id: repType === "club" ? targetClubId : null,
            team_id: repType === "club" ? targetTeamId : null,
            club_name: repType === "club" ? norm.name : null,
            asociacion_name: repType === "asociacion" ? (parsed.teams.find((t) => t.code === a.teamCode)?.name || norm.lsc) : (norm.lsc || null),
            estado_name: repType === "estado" ? (parsed.teams.find((t) => t.code === a.teamCode)?.name || norm.state) : (norm.state || null),
            tm_athlete_id: a.tmId || null,
            is_active: true,
            is_federated: true,
            owner_id: ownerId,
          });

          if (!athErr) {
            athletesLinked++;
          }
        } catch (insertAthErr) {
          console.warn("Aviso al registrar atleta de club:", toSafeImportErrorMessage(insertAthErr));
        }
      }
    }

    return {
      success: true,
      clubsCreated,
      athletesLinked,
      teamsProcessed,
    };
  } catch (err: any) {
    console.warn("Error en syncTeamDatabasesFromEntries:", toSafeImportErrorMessage(err));
    return {
      success: false,
      clubsCreated: 0,
      athletesLinked: 0,
      teamsProcessed: 0,
      error: toSafeImportErrorMessage(err, "Error al sincronizar base de datos de clubes"),
    };
  }
}

/**
 * Ejecuta la importación unificada canalizando los datos a los destinos seleccionados.
 */
export async function executeUnifiedImport({
  fileName,
  parsed,
  destinations,
  myClubCode,
  clubId,
  selectedClubs,
  dbSwimmers,
  manualLinks,
  registeredOnly = false,
  saveGeneralRanking = false,
  rankingCatalog = [],
  representationType = "club",
  entityMappings = [],
  queryClient,
  onProgress,
}: UnifiedImportParams): Promise<UnifiedImportResult> {
  if (registeredOnly) {
    // Never widen an extraction to other clubs, whatever the caller selected.
    destinations = { ...destinations, stateRanking: false, teamDatabases: false, myClub: true };
    selectedClubs = undefined;
  }
  if (
    !destinations.stateRanking &&
    !destinations.myClub &&
    !destinations.officialCircuit &&
    !destinations.teamDatabases
  ) {
    throw new Error("Debes seleccionar al menos un destino para los resultados o inscripciones.");
  }

  // Sanitizar fechas y datos del torneo
  const today = new Date().toISOString().slice(0, 10);
  const targetParsed: ParsedFile = {
    ...parsed,
    meet: {
      ...parsed.meet,
      name: parsed.meet.name?.trim() || fileName.replace(/\.[^.]+$/, "").trim() || "Torneo de Natación",
      startDate: parsed.meet.startDate || today,
      endDate: parsed.meet.endDate || parsed.meet.startDate || today,
      course:
        parsed.meet.course === "LCM" || parsed.meet.course === "SCM" || parsed.meet.course === "SCY"
          ? parsed.meet.course
          : "LCM",
    },
  };

  // Ranking general: todas las marcas del torneo, en su propia tabla y sin crear atletas.
  let generalRankingSaved: number | undefined;
  let generalRankingFailed = false;
  if (saveGeneralRanking) {
    try {
      generalRankingSaved = await saveRankingSwims(rankingRowsFromParsed(targetParsed, rankingCatalog));
      await queryClient?.invalidateQueries({ queryKey: ["general-ranking"] });
    } catch (rankingError) {
      console.warn("No se pudo guardar el ranking general:", toSafeImportErrorMessage(rankingError));
      generalRankingFailed = true;
    }
  }

  // Determinar los clubes a procesar
  const targetClubCodes = (selectedClubs && selectedClubs.size > 0)
    ? Array.from(selectedClubs)
    : [myClubCode || "JSWIM"];

  // Si estamos en modo de equipo único (o no es ranking estadal global),
  // filtramos el archivo parseado para que SOLO contenga los nadadores y marcas de dicho equipo.
  // SwimmerIdentityResolver garantiza que atletas del club que nadaron por ADAEL/LAR/UNAT se rescaten,
  // y que los nadadores de otros clubes se descarten completamente.
  let readyParsed = targetParsed;
  let skippedExternalCount = 0;
  let mergedProfiles: MergedProfileLog[] = [];

  if (registeredOnly) {
    const { data, error } = await supabase
      .from("athletes")
      .select("id, first_name, last_name, birth_date, gender, federation_id, tm_athlete_id");
    if (error) throw new Error("No se pudo leer tu lista de atletas.");
    const res = restrictToRegistered(targetParsed, (data ?? []) as RosterAthlete[]);
    readyParsed = res.parsed;
    skippedExternalCount = res.skipped;
  } else if (!destinations.stateRanking || (selectedClubs && selectedClubs.size < targetParsed.teams.length)) {
    if (dbSwimmers && dbSwimmers.length > 0) {
      const res = filterParsedWithResolver(targetParsed, targetClubCodes, dbSwimmers);
      readyParsed = res.filtered;
      skippedExternalCount = res.skippedExternal;
      mergedProfiles = res.mergedProfiles;
      // Garantizar que atletas resueltos manualmente (Prioridad 3 o delegación) se incluyan
      if (manualLinks && Object.keys(manualLinks).length > 0) {
        const includedKeys = new Set(readyParsed.athletes.map((a) => a.key));
        const extraAthletes = targetParsed.athletes.filter(
          (a) => Boolean(manualLinks[a.key]) && !includedKeys.has(a.key)
        );
        if (extraAthletes.length > 0) {
          const extraKeySet = new Set(extraAthletes.map((a) => a.key));
          const extraResults = targetParsed.results.filter((r) => extraKeySet.has(r.athleteKey));
          readyParsed = {
            ...readyParsed,
            athletes: [...readyParsed.athletes, ...extraAthletes],
            results: [...readyParsed.results, ...extraResults],
          };
          skippedExternalCount = Math.max(0, skippedExternalCount - extraAthletes.length);
        }
      }
    } else {
      readyParsed = filterParsedByClubCodes(targetParsed, targetClubCodes);
    }
  }

  onProgress?.(10, "Normalizando jerarquía federativa y detectando duplicados...");

  // Ejecutar motor federativo anti-duplicados sobre el lote antes de persistir
  const existingFederativeAthletes: FederatedAthleteRecord[] = (dbSwimmers || []).map((s) => {
    const parts = (s.full_name || "").split(",");
    const last = parts.length > 1 ? parts[0]!.trim() : (s.full_name || "").split(/\s+/).slice(-1)[0] || "";
    const first = parts.length > 1 ? parts.slice(1).join(",").trim() : (s.full_name || "").split(/\s+/).slice(0, -1).join(" ") || "";
    const dobIso = parseStrictDateToIso(s.dob);
    return {
      id: s.id,
      federation_id_number: s.fed_id || null,
      federation_id: "FEVEDA",
      first_name: first,
      last_name: last,
      normalized_full_name: `${first} ${last}`.trim().toUpperCase(),
      birth_date: dobIso,
      gender: null,
      current_club_id: null,
      current_club_code: (s.team_code || myClubCode || "JSWIM").toUpperCase(),
      club_history: [],
    };
  });

  const fedReport = runFederativeImportEngine({
    parsed: readyParsed,
    existingAthletes: existingFederativeAthletes,
    defaultFederationCode: "FEVEDA",
    representationType,
  });

  // Guardar conflictos detectados en `import_conflicts` (degradación elegante si migración aún no está aplicada)
  if (fedReport.conflicts.length > 0) {
    try {
      const { data: auth } = await supabase.auth.getUser();
      const ownerId = auth?.user?.id ?? null;
      if (ownerId) {
        const rows = fedReport.conflicts.map((c) => ({
          owner_id: ownerId,
          conflict_type: c.conflict_type,
          status: "pending",
          athlete_id: c.athlete_id && /^[0-9a-f-]{36}$/i.test(c.athlete_id) ? c.athlete_id : null,
          club_id: c.club_id && /^[0-9a-f-]{36}$/i.test(c.club_id) ? c.club_id : null,
          existing_value: c.existing_value,
          incoming_value: c.incoming_value,
          message: c.message,
          incoming_payload: {
            meetName: readyParsed.meet.name,
            clubCode: c.club_code ?? null,
            clubName: c.club_name ?? null,
          },
        }));
        await supabase.from("import_conflicts" as any).insert(rows);
      }
    } catch {
      // No interrumpir importación si la tabla aún no fue migrada en remoto
    }
  }

  let coreSummary: ImportSummary = {
    meetId: "",
    meetName: readyParsed.meet.name,
    teams: readyParsed.teams.length,
    athletesNew: 0,
    athletesMatched: 0,
    results: 0,
    splits: 0,
  };

  // 1. Guardado en la base de datos central (si se seleccionó Ranking o Mi Club)
  if (destinations.stateRanking || destinations.myClub) {
    onProgress?.(25, "Guardando atletas y marcas en base de datos central...");

    const teamCodeOption = destinations.stateRanking || registeredOnly ? "all" : (targetClubCodes[0] || myClubCode || "all");

    coreSummary = await importParsed(
      readyParsed.meet.name,
      readyParsed,
      (pct) => onProgress?.(Math.round(25 + pct * 0.35), "Sincronizando tiempos e historial..."),
      {
        clubId,
        links: manualLinks,
        teamCode: teamCodeOption,
        representationType,
        mappings: entityMappings,
      }
    );
  }

  // 2. Sincronización de Base de Datos de Equipos y Atletas por Club (Destino 4)
  let clubsCreated = 0;
  if (destinations.teamDatabases) {
    onProgress?.(65, "Sincronizando base de datos de equipos y atletas representantes...");
    const teamDbRes = await syncTeamDatabasesFromEntries(readyParsed, {
      selectedClubCodes: selectedClubs,
      representationType,
    });
    clubsCreated = teamDbRes.clubsCreated;
  }

  // 3. Registro en circuito oficial 2026 (si se seleccionó)
  let officialCircuitSaved = false;
  let officialCircuitCount = 0;

  if (destinations.officialCircuit) {
    onProgress?.(80, "Registrando en circuito oficial ADAEL / FEVEDA 2026...");
    const officialRes = await saveToOfficialCircuit2026(readyParsed, {
      selectedClubCodes: selectedClubs,
    });
    officialCircuitSaved = officialRes.success;
    officialCircuitCount = officialRes.count;
    if (!coreSummary.meetId && officialRes.meetId) {
      coreSummary.meetId = officialRes.meetId;
    }

    // 3.1 Sincronización oficial con las entidades ADAEL 2026 (clubes, padrón y marcas)
    try {
      await syncFromParsedFileToAdael2026(readyParsed);
    } catch (adaelErr) {
      console.warn("Sincronización con entidades ADAEL 2026 completada con advertencias:", toSafeImportErrorMessage(adaelErr));
    }
  }

  // 4. Refrescar cachés de React Query
  onProgress?.(92, "Actualizando vistas, clasificaciones y plantillas de equipos...");
  if (queryClient) {
    await Promise.allSettled([
      queryClient.invalidateQueries({ queryKey: ["coach-data"] }),
      queryClient.invalidateQueries({ queryKey: ["club-management"] }),
      queryClient.invalidateQueries({ queryKey: ["club-register"] }),
      queryClient.invalidateQueries({ queryKey: ["official_results_2026_state_ranking"] }),
      queryClient.invalidateQueries({ queryKey: ["official_results_2026"] }),
      queryClient.invalidateQueries({ queryKey: ["meets_2026"] }),
      queryClient.invalidateQueries({ queryKey: ["adael_clubs"] }),
      queryClient.invalidateQueries({ queryKey: ["athletes"] }),
      queryClient.invalidateQueries({ queryKey: ["meets"] }),
      queryClient.invalidateQueries({ queryKey: ["profile"] }),
      queryClient.invalidateQueries({ queryKey: ["rankings"] }),
    ]);
  }

  onProgress?.(100, "¡Importación y asignación de clubes completada!");

  const matchedCount = Math.max(coreSummary.athletesMatched, fedReport.athletesMatchedDuplicatesAvoided);
  const newCount = coreSummary.athletesNew || fedReport.athletesCreated;

  const summaryClubCode =
    targetClubCodes.length === 1 ? targetClubCodes[0] : (myClubCode || targetClubCodes[0] || "CLUB");
  const clubSummary = buildClubGeneralSummaryFromParsed(readyParsed, {
    targetClubCode: destinations.stateRanking && targetClubCodes.length > 1 ? "ALL" : summaryClubCode,
    representationType,
    mappings: entityMappings,
    scopeLabel: `Resumen Post-Importación · ${readyParsed.meet.name}`,
  });

  return {
    meetId: coreSummary.meetId,
    meetName: coreSummary.meetName,
    totalProcessed: readyParsed.athletes.length + readyParsed.results.length,
    athletesNew: newCount,
    athletesMatched: matchedCount,
    duplicatesAvoided: matchedCount,
    totalAthletes: readyParsed.athletes.length,
    resultsImported: coreSummary.results || readyParsed.results.length,
    resultsAdded: fedReport.resultsAdded,
    resultsUpdated: fedReport.resultsUpdated,
    resultsSkippedDuplicate: fedReport.resultsSkippedDuplicate,
    clubsCount: readyParsed.teams.length,
    officialCircuitSaved,
    officialCircuitCount,
    stateRankingSaved: destinations.stateRanking,
    ...(generalRankingSaved != null ? { generalRankingSaved } : {}),
    generalRankingFailed,
    myClubSaved: destinations.myClub,
    teamDatabasesSynced: destinations.teamDatabases,
    clubsCreated,
    pendingClubsCount: fedReport.clubsCreatedPending.length,
    clubTransfersRecorded: fedReport.clubTransfersRecorded,
    conflicts: fedReport.conflicts,
    hierarchicalSummary: fedReport.hierarchicalSummary,
    achievements: coreSummary.achievements,
    skippedExternalCount,
    mergedProfiles,
    clubSummary,
  };
}

/**
 * Resuelve manualmente un conflicto de importación (fecha de nacimiento discordante o club pendiente de asociación).
 */
export async function resolveImportConflictManually(params: {
  conflict: ImportConflictRecord;
  action: "keep_existing" | "use_incoming" | "assign_association" | "dismiss";
  associationCode?: string;
}): Promise<{ resolved: boolean; status: ImportConflictRecord["status"] }> {
  const { conflict, action, associationCode } = params;

  if (conflict.conflict_type === "birth_date_mismatch") {
    if (action === "use_incoming" && conflict.athlete_id && conflict.incoming_value && /^[0-9a-f-]{36}$/i.test(conflict.athlete_id)) {
      await supabase
        .from("athletes")
        .update({ birth_date: conflict.incoming_value })
        .eq("id", conflict.athlete_id);
      return { resolved: true, status: "resolved_use_incoming" };
    }
    return { resolved: true, status: "resolved_keep_existing" };
  }

  if (conflict.conflict_type === "pending_club_assignment" && action === "assign_association" && associationCode) {
    try {
      const { data: assocRow } = await supabase
        .from("associations" as any)
        .select("id, state_id, federation_id")
        .eq("code", associationCode)
        .maybeSingle();

      if (assocRow && conflict.club_code) {
        await supabase
          .from("clubs")
          .update({
            association_id: (assocRow as any).id,
            state_id: (assocRow as any).state_id,
            federation_id: (assocRow as any).federation_id,
            affiliation_status: "afiliado",
            region_lsc: associationCode,
          } as any)
          .or(`team_code.eq.${conflict.club_code},code.eq.${conflict.club_code}`);
      } else if (conflict.club_code) {
        await supabase
          .from("clubs")
          .update({ region_lsc: associationCode })
          .eq("team_code", conflict.club_code);
      }
    } catch {
      // Continuar actualización de estado local
    }
    return { resolved: true, status: "resolved_club_assigned" };
  }

  return { resolved: true, status: "dismissed" };
}
