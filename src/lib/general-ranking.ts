import { FEVEDA_LSCS, FEVEDA_MASTER_CLUBS, KNOWN_4_TO_5_CODE_MAP } from "@/data/fevedaClubs";
import type { ParsedFile } from "./hytek/types";

/** One swim of the general ranking: kept apart from the club's athletes and results. */
export interface RankingSwimRow {
  meet_key: string;
  meet_name: string;
  meet_date: string | null;
  season_year: number;
  swimmer_key: string;
  first_name: string;
  last_name: string;
  gender: string | null;
  birth_year: number | null;
  team_code: string | null;
  team_name: string | null;
  association: string | null;
  distance: number;
  stroke: number;
  course: string;
  round: string;
  time_ms: number;
}

export interface RankingCatalogRow {
  hytek_code: string;
  entity_type: string;
  entity_name: string;
  asociacion_name?: string | null;
  estado_name?: string | null;
}

const fold = (value: string | null | undefined) =>
  (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

const associationOfState = (state: string | null | undefined): string | null => {
  const key = fold(state);
  if (!key) return null;
  return Object.values(FEVEDA_LSCS).find((l) => fold(l.state) === key)?.code ?? null;
};

/** A known association code or state name, as the association's short code. */
const asAssociation = (value: string | null | undefined): string | null => {
  const key = fold(value);
  if (!key) return null;
  return Object.values(FEVEDA_LSCS).find((l) => fold(l.code) === key)?.code ?? associationOfState(value);
};

/**
 * Association a team belongs to: the account's own catalog first, then the official
 * directory. Unknown teams stay without association instead of being guessed.
 */
export function rankingAssociation(
  team: { code?: string | null; name?: string | null; lsc?: string | null },
  catalog: readonly RankingCatalogRow[] = [],
): string | null {
  const code = fold(team.code);
  if (code) {
    const hit = catalog.find((row) => fold(row.hytek_code) === code);
    if (hit) {
      if (hit.entity_type === "asociacion") return hit.entity_name.trim().toUpperCase();
      if (hit.entity_type === "estado") {
        const own = catalog.find((row) => row.entity_type === "asociacion" && fold(row.estado_name) === fold(hit.entity_name));
        const found = own?.entity_name.trim().toUpperCase() ?? associationOfState(hit.entity_name);
        if (found) return found;
      } else if (hit.asociacion_name?.trim()) return hit.asociacion_name.trim().toUpperCase();
    }
    const direct = asAssociation(team.code);
    if (direct) return direct;
    const raw = (team.code ?? "").trim().toUpperCase();
    const mapped = KNOWN_4_TO_5_CODE_MAP[raw];
    const club = FEVEDA_MASTER_CLUBS[raw]
      ?? (mapped ? FEVEDA_MASTER_CLUBS[mapped] : undefined)
      ?? Object.values(FEVEDA_MASTER_CLUBS).find((c) => c.aliases?.some((a) => fold(a) === code));
    if (club) return club.lsc;
    // Three-letter state abbreviations used by state selections (MIR, CAR, ZUL…), only when unambiguous.
    if (code.length === 3) {
      const states = Object.values(FEVEDA_LSCS).filter((l) => fold(l.state).startsWith(code));
      if (states.length === 1 && states[0]) return states[0].code;
    }
  }
  // The file's own LSC field is not trusted: web readers fill it with a default.
  return asAssociation(team.name);
}

export const rankingAssociationLabel = (code: string) => FEVEDA_LSCS[code]?.shortName ?? code;

const COURSES = new Set(["LCM", "SCM", "SCY"]);

/** Every valid individual swim of a parsed tournament, whatever the club. Creates no athletes. */
export function rankingRowsFromParsed(parsed: ParsedFile, catalog: readonly RankingCatalogRow[] = []): RankingSwimRow[] {
  const meetName = parsed.meet.name.trim();
  const meetDate = parsed.meet.startDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.meet.startDate) ? parsed.meet.startDate : null;
  if (!meetName || !meetDate) return [];
  const season = Number(meetDate.slice(0, 4));
  const meetKey = `${fold(meetName)}|${meetDate}`;
  const athletes = new Map(parsed.athletes.map((a) => [a.key, a]));
  const teams = new Map(parsed.teams.map((t) => [fold(t.code), t]));
  const associations = new Map<string, string | null>();
  const best = new Map<string, RankingSwimRow>();

  for (const r of parsed.results) {
    const athlete = athletes.get(r.athleteKey);
    if (!athlete) continue;
    const first = athlete.firstName.trim();
    const last = athlete.lastName.trim();
    if (!first && !last) continue;
    if (r.finalMs == null || !Number.isInteger(r.finalMs) || r.finalMs <= 0) continue;
    if (r.isDq || (r.status && r.status !== "OK")) continue;
    if (r.distance <= 0 || r.stroke < 1 || r.stroke > 5) continue;
    const course = (r.course ?? parsed.meet.course ?? "").toUpperCase();
    if (!COURSES.has(course)) continue;
    const gender = (athlete.gender ?? r.gender ?? "").toUpperCase();
    const sex = gender === "M" || gender === "F" ? gender : null;
    const teamCode = athlete.teamCode?.trim().toUpperCase() || null;
    const team = teamCode ? teams.get(fold(teamCode)) : undefined;
    const teamKey = teamCode ?? "";
    if (!associations.has(teamKey)) associations.set(teamKey, rankingAssociation({ code: teamCode, name: team?.name ?? null, lsc: team?.lsc ?? null }, catalog));
    const birthYear = athlete.birthDate && /^\d{4}-/.test(athlete.birthDate) ? Number(athlete.birthDate.slice(0, 4)) : null;
    const row: RankingSwimRow = {
      meet_key: meetKey,
      meet_name: meetName,
      meet_date: meetDate,
      season_year: season,
      swimmer_key: `${fold(last)}|${fold(first)}|${sex ?? ""}`,
      first_name: first,
      last_name: last,
      gender: sex,
      birth_year: birthYear,
      team_code: teamCode,
      team_name: team?.name?.trim() || null,
      association: associations.get(teamKey) ?? null,
      distance: r.distance,
      stroke: r.stroke,
      course,
      round: r.round || "F",
      time_ms: r.finalMs,
    };
    const key = [row.swimmer_key, row.distance, row.stroke, row.course, row.round].join("|");
    const prev = best.get(key);
    if (!prev || row.time_ms < prev.time_ms) best.set(key, row);
  }
  return [...best.values()];
}
