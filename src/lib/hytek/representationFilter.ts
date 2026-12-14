import {
  FEVEDA_LSCS,
  FEVEDA_MASTER_CLUBS,
  normalizeTeamCode,
  resolveStateFromLsc,
} from "../../data/fevedaClubs.ts";
import { ageAtDec31, ageGroup, eventLabel, formatTime } from "../swim.ts";

export type RepresentationType = "club" | "asociacion" | "estado";

export const REPRESENTATION_TYPE_LABELS: Record<RepresentationType, string> = {
  club: "Por Club",
  asociacion: "Por Asociación",
  estado: "Por Estado",
};

export interface EntityMappingRule {
  id?: string;
  hytek_code: string;
  /** Stored as text; compare through normalizeRepresentationType. */
  entity_type: string;
  entity_name: string;
  club_id?: string | null;
  club_name?: string | null;
  asociacion_name?: string | null;
  estado_name?: string | null;
}

export interface ResolvedRepresentation {
  representation_type: RepresentationType;
  representation_name: string;
  representation_code: string;
  resolved_club_id: string | null;
  resolved_club_name: string | null;
  resolved_asociacion_name: string | null;
  resolved_estado_name: string | null;
}

export interface RepresentationClubLike {
  id?: string | null;
  name?: string | null;
  full_name?: string | null;
  team_code?: string | null;
  code?: string | null;
  region_lsc?: string | null;
  region?: string | null;
  lsc?: string | null;
  state?: string | null;
}

export interface RepresentationAthleteLike {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  birth_date?: string | null;
  gender?: string | null;
  club_id?: string | null;
  club_name?: string | null;
  asociacion_name?: string | null;
  estado_name?: string | null;
  team_id?: string | null;
  team_code?: string | null;
  clubs?: RepresentationClubLike | null;
  teams?: { id?: string | null; code?: string | null; name?: string | null; lsc?: string | null } | null;
}

export interface RepresentationResultLike {
  id?: string;
  athlete_id: string;
  meet_id?: string | null;
  representation_type?: string | null;
  representation_name?: string | null;
  representation_code?: string | null;
  origin_team?: string | null;
  scoring_club_id?: string | null;
  club_id_at_meet?: string | null;
  final_time_ms?: number | null;
  seed_time_ms?: number | null;
  is_dq?: boolean | null;
  status?: string | null;
  course?: string | null;
  place?: number | null;
  aqua_points?: number | null;
  meets?: { id?: string; name?: string | null; start_date?: string | null } | null;
  events?: { distance: number; stroke: number; is_relay?: boolean | null } | null;
  athletes?: Partial<RepresentationAthleteLike> | null;
}

export interface RepresentationFilterOptions {
  level: RepresentationType;
  /** Código o nombre de entidad seleccionada, o "all" para todas las del nivel */
  entityValue: string;
  /** Solo aplica cuando level === 'club': incluye marcas nadadas por el Estado o Asociación del atleta */
  includeStateAndAssociationForClub?: boolean;
  clubs?: readonly RepresentationClubLike[];
  mappings?: readonly EntityMappingRule[];
  /** Solo filtrar por resultados cuyo representation_type coincida o incluir cualquier entidad resuelta para ese nivel */
  strictMeetRepresentationType?: boolean;
}

export interface AvailableEntityOption {
  value: string;
  code: string;
  name: string;
  label: string;
  count: number;
}

export interface ExportableResultRow {
  athleteName: string;
  category: string;
  eventLabel: string;
  timeFormatted: string;
  aquaPoints: number | null;
  representedLabel: string;
  baseClubName: string;
  representationType: RepresentationType;
  representationCode: string;
  representationName: string;
  course: string;
  gender: string;
  meetName: string;
  meetDate: string;
  place: number | null;
}

export const REPRESENTATION_EXPORT_HEADERS = [
  "Atleta",
  "Categoría",
  "Prueba",
  "Tiempo",
  "Puntos AQUA",
  "Representó a (Evento)",
  "Club Base",
] as const;

export function normalizeRepresentationType(value?: string | null): RepresentationType {
  const clean = (value || "").trim().toLowerCase();
  if (clean === "asociacion" || clean === "asociación" || clean === "lsc") return "asociacion";
  if (clean === "estado" || clean === "state") return "estado";
  return "club";
}

export function normalizeEntityKey(value?: string | null): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

function findMappingRule(
  rawCode: string,
  rawName: string | null | undefined,
  preferredType: RepresentationType,
  mappings: readonly EntityMappingRule[] = []
): EntityMappingRule | null {
  const codeKey = normalizeEntityKey(rawCode);
  const nameKey = normalizeEntityKey(rawName);
  if (!codeKey && !nameKey) return null;

  const exactByType = mappings.find(
    (m) =>
      m.entity_type === preferredType &&
      (normalizeEntityKey(m.hytek_code) === codeKey ||
        (nameKey && normalizeEntityKey(m.entity_name) === nameKey))
  );
  if (exactByType) return exactByType;

  return (
    mappings.find(
      (m) =>
        normalizeEntityKey(m.hytek_code) === codeKey ||
        (nameKey && normalizeEntityKey(m.entity_name) === nameKey)
    ) ?? null
  );
}

/**
 * Resuelve la representación deportiva de un registro importado (.hy3/.sd3/.cl2/.mdb/web)
 * a partir del campo Team/TeamCode del archivo y el selector obligatorio elegido por el usuario.
 */
export function resolveResultRepresentation(
  rawTeamCode?: string | null,
  rawTeamName?: string | null,
  representationType: RepresentationType = "club",
  mappings: readonly EntityMappingRule[] = []
): ResolvedRepresentation {
  const cleanCode = (rawTeamCode || "").trim().toUpperCase();
  const cleanName = (rawTeamName || "").trim();
  const mapping = findMappingRule(cleanCode, cleanName, representationType, mappings);
  // A catalogued code decides the level: "ADAEL" is an association even when the import was tagged as club.
  if (mapping && cleanCode && normalizeEntityKey(mapping.hytek_code) === normalizeEntityKey(cleanCode)) {
    representationType = normalizeRepresentationType(mapping.entity_type);
  }

  if (representationType === "asociacion") {
    const lscMatch =
      FEVEDA_LSCS[cleanCode] ||
      Object.values(FEVEDA_LSCS).find(
        (l) =>
          normalizeEntityKey(l.code) === normalizeEntityKey(cleanCode) ||
          normalizeEntityKey(l.name) === normalizeEntityKey(cleanName) ||
          normalizeEntityKey(l.state) === normalizeEntityKey(cleanCode)
      );
    const norm = cleanCode ? normalizeTeamCode(cleanCode, cleanName) : null;
    const repCode =
      mapping?.hytek_code?.toUpperCase() ||
      lscMatch?.code ||
      (norm && !norm.isPending ? norm.lsc : cleanCode) ||
      "ADAEL";
    const repName =
      mapping?.asociacion_name ||
      mapping?.entity_name ||
      cleanName ||
      lscMatch?.code ||
      repCode;
    const estado = mapping?.estado_name || lscMatch?.state || norm?.state || null;

    return {
      representation_type: "asociacion",
      representation_name: repName,
      representation_code: repCode,
      resolved_club_id: null,
      resolved_club_name: null,
      resolved_asociacion_name: repName,
      resolved_estado_name: estado,
    };
  }

  if (representationType === "estado") {
    const stateFromLsc =
      FEVEDA_LSCS[cleanCode]?.state ||
      Object.values(FEVEDA_LSCS).find(
        (l) =>
          normalizeEntityKey(l.state) === normalizeEntityKey(cleanName || cleanCode) ||
          normalizeEntityKey(l.code) === normalizeEntityKey(cleanCode) ||
          normalizeEntityKey(l.state).startsWith(normalizeEntityKey(cleanCode).slice(0, 3))
      )?.state;

    const resolvedState =
      mapping?.estado_name ||
      (representationType === "estado" && mapping?.entity_name) ||
      stateFromLsc ||
      (cleanName && cleanName.length > 3 ? cleanName : resolveStateFromLsc(cleanCode || cleanName || "Lara"));

    const lscForState = Object.values(FEVEDA_LSCS).find(
      (l) => normalizeEntityKey(l.state) === normalizeEntityKey(resolvedState)
    );

    const repCode =
      mapping?.hytek_code?.toUpperCase() ||
      cleanCode ||
      normalizeEntityKey(resolvedState).slice(0, 5) ||
      "EST";

    return {
      representation_type: "estado",
      representation_name: resolvedState,
      representation_code: repCode,
      resolved_club_id: null,
      resolved_club_name: null,
      resolved_asociacion_name: mapping?.asociacion_name || lscForState?.code || null,
      resolved_estado_name: resolvedState,
    };
  }

  // Por Club (por defecto)
  const norm = normalizeTeamCode(cleanCode || "UNAT", cleanName);
  const master = FEVEDA_MASTER_CLUBS[norm.code];
  const repCode = mapping?.hytek_code?.toUpperCase() || norm.code || cleanCode || "CLUB";
  const repName =
    mapping?.club_name ||
    mapping?.entity_name ||
    cleanName ||
    master?.name ||
    norm.name ||
    repCode;
  const asociacion = mapping?.asociacion_name || master?.lsc || (!norm.isPending ? norm.lsc : null) || null;
  const estado = mapping?.estado_name || master?.state || (!norm.isPending ? norm.state : null) || null;

  return {
    representation_type: "club",
    representation_name: repName,
    representation_code: repCode,
    resolved_club_id: mapping?.club_id ?? null,
    resolved_club_name: repName,
    resolved_asociacion_name: asociacion,
    resolved_estado_name: estado,
  };
}

/**
 * Regla crítica anti-sobrescritura: cuando se importa un campeonato por Asociación o Estado,
 * NUNCA sobrescribe el club habitual (`club_id`, `club_name`, `team_id`) de un atleta existente.
 */
export function preserveMasterClubOnDedup<
  T extends {
    club_id?: string | null;
    club_name?: string | null;
    team_id?: string | null;
    team_code?: string | null;
    asociacion_name?: string | null;
    estado_name?: string | null;
  }
>(
  existingAthlete: T,
  incoming: {
    club_id?: string | null;
    club_name?: string | null;
    team_id?: string | null;
    team_code?: string | null;
    asociacion_name?: string | null;
    estado_name?: string | null;
  },
  representationType: RepresentationType
): T {
  if (representationType === "club") {
    return {
      ...existingAthlete,
      club_id: incoming.club_id ?? existingAthlete.club_id ?? null,
      club_name: incoming.club_name ?? existingAthlete.club_name ?? null,
      team_id: incoming.team_id ?? existingAthlete.team_id ?? null,
      team_code: incoming.team_code ?? existingAthlete.team_code ?? null,
      asociacion_name: existingAthlete.asociacion_name ?? incoming.asociacion_name ?? null,
      estado_name: existingAthlete.estado_name ?? incoming.estado_name ?? null,
    };
  }

  // Para Asociación o Estado: mantener intacto el club base; solo completar asociación/estado si faltaban.
  return {
    ...existingAthlete,
    asociacion_name: existingAthlete.asociacion_name ?? incoming.asociacion_name ?? null,
    estado_name: existingAthlete.estado_name ?? incoming.estado_name ?? null,
  };
}

/**
 * Resuelve la jerarquía base del atleta (Club Base, Asociación, Estado) desde su ficha maestra + tablas clubes/equipos/mapeos.
 */
export function resolveAthleteMasterHierarchy(
  athlete: Partial<RepresentationAthleteLike> | null | undefined,
  clubs: readonly RepresentationClubLike[] = [],
  mappings: readonly EntityMappingRule[] = []
): {
  clubId: string | null;
  clubCode: string | null;
  clubName: string | null;
  asociacionName: string | null;
  estadoName: string | null;
} {
  if (!athlete) {
    return { clubId: null, clubCode: null, clubName: null, asociacionName: null, estadoName: null };
  }

  const matchedClub =
    athlete.clubs ||
    clubs.find(
      (c) =>
        (athlete.club_id && c.id === athlete.club_id) ||
        (athlete.team_code &&
          normalizeEntityKey(c.team_code || c.code) === normalizeEntityKey(athlete.team_code))
    ) ||
    null;

  const rawCode =
    matchedClub?.team_code ||
    matchedClub?.code ||
    athlete.teams?.code ||
    athlete.team_code ||
    "";
  const rawName =
    athlete.club_name ||
    matchedClub?.full_name ||
    matchedClub?.name ||
    athlete.teams?.name ||
    "";

  const norm = rawCode ? normalizeTeamCode(rawCode, rawName) : null;
  const master = norm ? FEVEDA_MASTER_CLUBS[norm.code] : undefined;
  const mapping = findMappingRule(rawCode, rawName, "club", mappings);

  const clubName =
    athlete.club_name ||
    matchedClub?.full_name ||
    matchedClub?.name ||
    athlete.teams?.name ||
    mapping?.club_name ||
    master?.name ||
    (rawCode ? norm?.name : null) ||
    null;

  const clubCode =
    (matchedClub?.team_code || matchedClub?.code || athlete.teams?.code || athlete.team_code || norm?.code || "")
      .toUpperCase()
      .trim() || null;

  const asociacionName =
    athlete.asociacion_name ||
    matchedClub?.region_lsc ||
    matchedClub?.lsc ||
    athlete.teams?.lsc ||
    mapping?.asociacion_name ||
    master?.lsc ||
    (norm && !norm.isPending ? norm.lsc : null) ||
    null;

  const estadoName =
    athlete.estado_name ||
    matchedClub?.region ||
    matchedClub?.state ||
    mapping?.estado_name ||
    master?.state ||
    (asociacionName ? FEVEDA_LSCS[asociacionName.toUpperCase()]?.state || resolveStateFromLsc(asociacionName) : null) ||
    null;

  return {
    clubId: athlete.club_id ?? matchedClub?.id ?? null,
    clubCode,
    clubName,
    asociacionName,
    estadoName,
  };
}

/**
 * Obtiene la representación efectiva de un resultado (asignando 'club' por defecto a resultados históricos).
 */
export function getResultEffectiveRepresentation(
  result: RepresentationResultLike,
  athlete: Partial<RepresentationAthleteLike> | null | undefined,
  clubs: readonly RepresentationClubLike[] = [],
  mappings: readonly EntityMappingRule[] = []
): {
  type: RepresentationType;
  code: string;
  name: string;
  label: string;
  asociacionName: string | null;
  estadoName: string | null;
} {
  const type = normalizeRepresentationType(result.representation_type);
  const athleteHierarchy = resolveAthleteMasterHierarchy(athlete ?? result.athletes, clubs, mappings);

  const rawCode =
    result.representation_code ||
    result.origin_team ||
    (result.club_id_at_meet
      ? clubs.find((c) => c.id === result.club_id_at_meet)?.team_code || ""
      : "") ||
    (result.scoring_club_id
      ? clubs.find((c) => c.id === result.scoring_club_id)?.team_code || ""
      : "") ||
    athleteHierarchy.clubCode ||
    "";

  const rawName =
    result.representation_name ||
    (result.club_id_at_meet
      ? clubs.find((c) => c.id === result.club_id_at_meet)?.full_name ||
        clubs.find((c) => c.id === result.club_id_at_meet)?.name ||
        ""
      : "") ||
    (result.scoring_club_id
      ? clubs.find((c) => c.id === result.scoring_club_id)?.full_name ||
        clubs.find((c) => c.id === result.scoring_club_id)?.name ||
        ""
      : "") ||
    (type === "club" ? athleteHierarchy.clubName || rawCode : rawCode) ||
    "";

  const resolved = resolveResultRepresentation(rawCode, rawName, type, mappings);
  const displayName = result.representation_name || resolved.representation_name || rawCode || "Sin especificar";
  const displayCode = result.representation_code || resolved.representation_code || rawCode || "";

  const label =
    displayCode && normalizeEntityKey(displayName) !== normalizeEntityKey(displayCode)
      ? `${displayName} (${displayCode})`
      : displayName;

  return {
    type,
    code: displayCode,
    name: displayName,
    label,
    asociacionName:
      type === "club"
        ? athleteHierarchy.asociacionName || resolved.resolved_asociacion_name
        : resolved.resolved_asociacion_name || athleteHierarchy.asociacionName,
    estadoName:
      type === "club"
        ? athleteHierarchy.estadoName || resolved.resolved_estado_name
        : resolved.resolved_estado_name || athleteHierarchy.estadoName,
  };
}

function getEntityKeysForLevel(
  result: RepresentationResultLike,
  athlete: Partial<RepresentationAthleteLike> | null | undefined,
  level: RepresentationType,
  clubs: readonly RepresentationClubLike[] = [],
  mappings: readonly EntityMappingRule[] = []
): { value: string; code: string; name: string } | null {
  const rep = getResultEffectiveRepresentation(result, athlete, clubs, mappings);
  const master = resolveAthleteMasterHierarchy(athlete ?? result.athletes, clubs, mappings);

  if (level === "club") {
    // En nivel Club solo listamos entidades propias de tipo club o el club base del atleta si compitió por asociación/estado
    if (rep.type === "club") {
      const code = rep.code || master.clubCode || normalizeEntityKey(rep.name);
      const name = rep.name || master.clubName || code;
      if (!name) return null;
      return { value: normalizeEntityKey(code || name), code: code || name, name };
    }
    if (master.clubName || master.clubCode) {
      const code = master.clubCode || normalizeEntityKey(master.clubName);
      const name = master.clubName || code;
      return { value: normalizeEntityKey(code || name), code, name };
    }
    return null;
  }

  if (level === "asociacion") {
    const assoc =
      (rep.type === "asociacion" ? rep.name || rep.code : null) ||
      rep.asociacionName ||
      master.asociacionName;
    if (!assoc) return null;
    const lscObj = FEVEDA_LSCS[normalizeEntityKey(assoc)];
    const code = lscObj?.code || assoc;
    const name = lscObj ? `${lscObj.code} — ${lscObj.state}` : assoc;
    return { value: normalizeEntityKey(code), code, name };
  }

  // level === 'estado'
  const estado =
    (rep.type === "estado" ? rep.name || rep.code : null) ||
    rep.estadoName ||
    master.estadoName;
  if (!estado) return null;
  return {
    value: normalizeEntityKey(estado),
    code: normalizeEntityKey(estado).slice(0, 6),
    name: estado,
  };
}

/**
 * Construye las opciones dinámicas del desplegable/buscador según el nivel ('club' | 'asociacion' | 'estado')
 * usando únicamente entidades presentes en el conjunto de resultados/atletas.
 */
export function extractAvailableEntities(
  results: readonly RepresentationResultLike[],
  athletes: readonly RepresentationAthleteLike[],
  level: RepresentationType,
  clubs: readonly RepresentationClubLike[] = [],
  mappings: readonly EntityMappingRule[] = []
): AvailableEntityOption[] {
  const athleteMap = new Map(athletes.map((a) => [a.id, a]));
  const map = new Map<string, AvailableEntityOption>();

  for (const r of results) {
    const ath = athleteMap.get(r.athlete_id) ?? r.athletes ?? null;
    const entity = getEntityKeysForLevel(r, ath, level, clubs, mappings);
    if (!entity || !entity.value) continue;

    const existing = map.get(entity.value);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(entity.value, {
        value: entity.value,
        code: entity.code,
        name: entity.name,
        label:
          entity.code && normalizeEntityKey(entity.name) !== normalizeEntityKey(entity.code) && level === "club"
            ? `${entity.name} (${entity.code})`
            : entity.name,
        count: 1,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, "es"));
}

/**
 * Filtra resultados por nivel (Club / Asociación / Estado) y entidad seleccionada.
 * Cuando level === 'club' y `includeStateAndAssociationForClub` está activo, también incluye
 * los resultados donde atletas de ese Club Base representaron a su Asociación o Estado.
 */
export function filterResultsByRepresentation<T extends RepresentationResultLike>(
  results: readonly T[],
  athletes: readonly RepresentationAthleteLike[],
  options: RepresentationFilterOptions
): T[] {
  const {
    level,
    entityValue,
    includeStateAndAssociationForClub = true,
    clubs = [],
    mappings = [],
    strictMeetRepresentationType = false,
  } = options;

  const targetKey = normalizeEntityKey(entityValue);
  const athleteMap = new Map(athletes.map((a) => [a.id, a]));

  if (!targetKey || targetKey === "ALL") {
    if (!strictMeetRepresentationType) return [...results];
    return results.filter((r) => normalizeRepresentationType(r.representation_type) === level);
  }

  return results.filter((r) => {
    const ath = athleteMap.get(r.athlete_id) ?? r.athletes ?? null;
    const rep = getResultEffectiveRepresentation(r, ath, clubs, mappings);
    const master = resolveAthleteMasterHierarchy(ath, clubs, mappings);

    if (level === "club") {
      // 1. Coincidencia directa cuando compitió representando a ese club
      if (rep.type === "club") {
        const directKeys = [
          normalizeEntityKey(rep.code),
          normalizeEntityKey(rep.name),
          normalizeEntityKey(r.origin_team),
          normalizeEntityKey(master.clubCode),
          normalizeEntityKey(master.clubName),
          r.scoring_club_id ? normalizeEntityKey(r.scoring_club_id) : "",
          master.clubId ? normalizeEntityKey(master.clubId) : "",
        ].filter(Boolean);

        // Si el resultado tiene representation_code/name explícitos de un club diferente, validar contra rep primero,
        // y contra master club solo si no hay conflicto de club distinto.
        const matchesRepDirectly =
          normalizeEntityKey(rep.code) === targetKey ||
          normalizeEntityKey(rep.name) === targetKey ||
          normalizeEntityKey(r.origin_team) === targetKey ||
          (r.scoring_club_id && normalizeEntityKey(r.scoring_club_id) === targetKey);

        if (matchesRepDirectly) return true;

        // Para filas antiguas sin origin_team explícito
        if (!rep.code && !r.origin_team && directKeys.includes(targetKey)) return true;
        return false;
      }

      // 2. El resultado fue nadado por Asociación o Estado: incluir si checkbox activo y pertenece al Club Base del atleta
      if (!includeStateAndAssociationForClub) return false;
      const baseKeys = [
        normalizeEntityKey(master.clubCode),
        normalizeEntityKey(master.clubName),
        master.clubId ? normalizeEntityKey(master.clubId) : "",
      ].filter(Boolean);
      return baseKeys.includes(targetKey);
    }

    if (level === "asociacion") {
      if (strictMeetRepresentationType && rep.type !== "asociacion") return false;
      const keys = [
        rep.type === "asociacion" ? normalizeEntityKey(rep.code) : "",
        rep.type === "asociacion" ? normalizeEntityKey(rep.name) : "",
        normalizeEntityKey(rep.asociacionName),
        normalizeEntityKey(master.asociacionName),
      ].filter(Boolean);
      return keys.includes(targetKey);
    }

    // level === 'estado'
    if (strictMeetRepresentationType && rep.type !== "estado") return false;
    const keys = [
      rep.type === "estado" ? normalizeEntityKey(rep.name) : "",
      rep.type === "estado" ? normalizeEntityKey(rep.code) : "",
      normalizeEntityKey(rep.estadoName),
      normalizeEntityKey(master.estadoName),
    ].filter(Boolean);
    return keys.includes(targetKey);
  });
}

/**
 * Construye filas unificadas para exportación Excel / CSV / PDF respetando filtro activo
 * y asegurando las columnas obligatorias:
 * Atleta, Categoría, Prueba, Tiempo, Puntos AQUA, Representó a (Evento), Club Base.
 */
export function buildRepresentationExportRows(
  results: readonly RepresentationResultLike[],
  athletes: readonly RepresentationAthleteLike[],
  clubs: readonly RepresentationClubLike[] = [],
  mappings: readonly EntityMappingRule[] = []
): ExportableResultRow[] {
  const athleteMap = new Map(athletes.map((a) => [a.id, a]));
  const currentYear = new Date().getFullYear();

  return results.map((r) => {
    const ath = athleteMap.get(r.athlete_id) ?? r.athletes ?? null;
    const first = ath?.first_name?.trim() || "";
    const last = ath?.last_name?.trim() || "";
    const athleteName = last && first ? `${last}, ${first}` : first || last || "Atleta";
    const year = Number(r.meets?.start_date?.slice(0, 4) || currentYear);
    const age = ageAtDec31(ath?.birth_date ?? null, year);
    const category = age != null ? ageGroup(age) : "—";
    const evLabel = r.events ? eventLabel(r.events.distance, r.events.stroke) : "—";
    const timeFormatted = r.is_dq ? "DQ" : r.status && r.status !== "OK" ? r.status : formatTime(r.final_time_ms);
    const rep = getResultEffectiveRepresentation(r, ath, clubs, mappings);
    const master = resolveAthleteMasterHierarchy(ath, clubs, mappings);
    const baseClubName = master.clubName || master.clubCode || "Sin club base";
    const typeTag =
      rep.type === "estado" ? "Estado" : rep.type === "asociacion" ? "Asociación" : "Club";
    const representedLabel = `${rep.label} [${typeTag}]`;

    return {
      athleteName,
      category,
      eventLabel: evLabel,
      timeFormatted,
      aquaPoints: r.aqua_points ?? null,
      representedLabel,
      baseClubName,
      representationType: rep.type,
      representationCode: rep.code,
      representationName: rep.name,
      course: r.course || "LCM",
      gender: ath?.gender || "—",
      meetName: r.meets?.name || "—",
      meetDate: r.meets?.start_date || "—",
      place: r.place ?? null,
    };
  });
}
