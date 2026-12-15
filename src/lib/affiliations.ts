import { normalizeEntityKey, normalizeRepresentationType, type EntityMappingRule, type RepresentationType } from "./hytek/representationFilter";

export type CompetedAs = RepresentationType | "other";

export interface AffiliationEntity {
  type: RepresentationType;
  name: string;
  codes: string[];
  ids: string[];
  clubId: string | null;
  asociacion: string | null;
  estado: string | null;
  shared: boolean;
}

export type CatalogRow = EntityMappingRule & { is_global?: boolean | null };

/** One entity per level and name; every extra code is an alias of that entity. */
export function groupEntities(rows: readonly CatalogRow[]): AffiliationEntity[] {
  const map = new Map<string, AffiliationEntity>();
  for (const row of rows) {
    const type = normalizeRepresentationType(row.entity_type);
    const key = `${type}:${normalizeEntityKey(row.entity_name)}`;
    const entity = map.get(key) ?? { type, name: row.entity_name.trim(), codes: [], ids: [], clubId: null, asociacion: null, estado: null, shared: true };
    const code = row.hytek_code.trim().toUpperCase();
    if (code && !entity.codes.includes(code)) entity.codes.push(code);
    if (row.id) entity.ids.push(row.id);
    entity.clubId ??= row.club_id ?? null;
    entity.asociacion ??= row.asociacion_name?.trim() || null;
    entity.estado ??= row.estado_name?.trim() || null;
    if (!row.is_global) entity.shared = false;
    map.set(key, entity);
  }
  const order: Record<RepresentationType, number> = { club: 0, asociacion: 1, estado: 2 };
  return [...map.values()].sort((a, b) => order[a.type] - order[b.type] || a.name.localeCompare(b.name, "es"));
}

/** Club → association → state, read from the catalog; null where the catalog does not say. */
export function hierarchyFor(
  level: "club" | "asociacion",
  ref: { clubId?: string | null; name?: string | null },
  rows: readonly CatalogRow[],
): { asociacion: string | null; estado: string | null } {
  const entities = groupEntities(rows);
  const key = normalizeEntityKey(ref.name);
  const hit = entities.find((e) => e.type === level && ((level === "club" && ref.clubId && e.clubId === ref.clubId) || (key && (normalizeEntityKey(e.name) === key || e.codes.some((c) => normalizeEntityKey(c) === key)))));
  if (!hit) return { asociacion: null, estado: null };
  const asociacion = level === "asociacion" ? hit.name : hit.asociacion;
  const estado = hit.estado ?? (asociacion ? entities.find((e) => e.type === "asociacion" && normalizeEntityKey(e.name) === normalizeEntityKey(asociacion))?.estado ?? null : null);
  return { asociacion, estado };
}

/**
 * Says which of the athlete's own entities a team code from a results file belongs to.
 * A code that matches none of the athlete's club, association or state is "other".
 */
export function classifyTeamCode(
  code: string | null | undefined,
  athlete: { clubId?: string | null; clubCode?: string | null; clubName?: string | null; asociacion?: string | null; estado?: string | null },
  rows: readonly CatalogRow[],
): CompetedAs | null {
  const key = normalizeEntityKey(code);
  if (!key) return null;
  const same = (value?: string | null) => Boolean(value) && normalizeEntityKey(value) === key;
  const entities = groupEntities(rows).filter((e) => e.codes.some((c) => normalizeEntityKey(c) === key) || normalizeEntityKey(e.name) === key);
  const owns = (type: RepresentationType, name?: string | null) => entities.some((e) => e.type === type && Boolean(name) && normalizeEntityKey(e.name) === normalizeEntityKey(name));
  if (same(athlete.clubCode) || same(athlete.clubName) || owns("club", athlete.clubName) || entities.some((e) => e.type === "club" && Boolean(athlete.clubId) && e.clubId === athlete.clubId)) return "club";
  if (same(athlete.asociacion) || owns("asociacion", athlete.asociacion)) return "asociacion";
  if (same(athlete.estado) || owns("estado", athlete.estado)) return "estado";
  return "other";
}

export const COMPETED_AS_LABEL: Record<CompetedAs, string> = { club: "Club", asociacion: "Asociación", estado: "Estado", other: "Otra entidad" };
