import { supabase } from "@/integrations/supabase/client";
import { buildSd3, type ExportRow } from "@/lib/hytek/sdif";
import { entriesPdf, resultsPdf, type ReportRow } from "@/lib/reports";
import { ageAtDec31, ageGroup, eventLabel } from "@/lib/swim";
import { exportFilename } from "@/lib/file-delivery";
import { encodeWindows1252 } from "@/lib/swim-io/exporters";
import {
  filterResultsByRepresentation,
  getResultEffectiveRepresentation,
  resolveAthleteMasterHierarchy,
  type RepresentationClubLike,
  type RepresentationFilterOptions,
} from "@/lib/hytek/representationFilter";
import type { ReportBrand } from './report-brand';

export async function exportMeet(meet: { id: string; name: string; location: string | null; start_date: string | null; end_date: string | null; course: string }) {
  const data = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await supabase.from("results").select("seed_time_ms, final_time_ms, is_dq, place, aqua_points, course, round, athletes(first_name, last_name, federation_id, birth_date, gender, teams(code, name)), events(event_number, distance, stroke, gender, min_age, max_age), splits(split_distance, cumulative_time_ms)").eq("meet_id", meet.id).order("id").range(offset, offset + 999);
    if (page.error) throw page.error;
    data.push(...page.data);
    if (page.data.length < 1000) break;
  }
  const teams = new Map<string, string>();
  const rows: ExportRow[] = data
    .flatMap((r) => {
      if (!r.athletes || !r.events) return [];
      const t = r.athletes.teams;
      if (t) teams.set(t.code, t.name);
      return [{ ...r, athlete: { ...r.athletes, team_code: t?.code ?? null }, event: r.events }];
    });
  const text = buildSd3(meet, rows, [...teams].map(([code, name]) => ({ code, name })), "results");
  return new File([encodeWindows1252(text)], exportFilename(meet.name, "_resultados.sd3"), { type: "application/octet-stream" });
}

export async function reportRows(
  meetId: string,
  filterOptions?: Omit<RepresentationFilterOptions, "clubs" | "mappings">
): Promise<ReportRow[]> {
  const [meet, clubsRes] = await Promise.all([
    supabase.from("meets").select("start_date").eq("id", meetId).single(),
    supabase.from("clubs").select("id, team_code, name, full_name, region_lsc, region"),
  ]);
  if (meet.error) throw meet.error;
  const clubs = (clubsRes.data ?? []) as RepresentationClubLike[];

  const richSelect =
    "id, athlete_id, origin_team, scoring_club_id, representation_type, representation_name, representation_code, seed_time_ms, final_time_ms, is_dq, status, place, aqua_points, athletes(id, first_name, last_name, birth_date, gender, club_id, club_name, asociacion_name, estado_name, clubs(id, team_code, name, full_name, region_lsc, region), teams(id, code, name, lsc)), events(distance, stroke, is_relay)";
  const data: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await supabase.from("results").select(richSelect).eq("meet_id", meetId).order("id").range(offset, offset + 999);
    if (page.error) throw page.error;
    data.push(...page.data);
    if (page.data.length < 1000) break;
  }
  const teams = new Map<string, string>();
  const rows: ExportRow[] = data
    .flatMap((r) => {
      if (!r.athletes || !r.events) return [];
      const t = r.athletes.teams;
      if (t) teams.set(t.code, t.name);
      return [{ ...r, athlete: { ...r.athletes, team_code: t?.code ?? null }, event: r.events }];
    });
  const text = buildSd3(meet, rows, [...teams].map(([code, name]) => ({ code, name })), "results");
  return new File([encodeWindows1252(text)], exportFilename(meet.name, "_resultados.sd3"), { type: "application/octet-stream" });
}

export async function reportRows(
  meetId: string,
  filterOptions?: Omit<RepresentationFilterOptions, "clubs" | "mappings">
): Promise<ReportRow[]> {
  const [meet, clubsRes] = await Promise.all([
    supabase.from("meets").select("start_date").eq("id", meetId).single(),
    supabase.from("clubs").select("id, team_code, name, full_name, region_lsc, region"),
  ]);
  if (meet.error) throw meet.error;
  const clubs = (clubsRes.data ?? []) as RepresentationClubLike[];

  const richSelect =
    "id, athlete_id, origin_team, scoring_club_id, representation_type, representation_name, representation_code, seed_time_ms, final_time_ms, is_dq, status, place, aqua_points, athletes(id, first_name, last_name, birth_date, gender, club_id, club_name, asociacion_name, estado_name, clubs(id, team_code, name, full_name, region_lsc, region), teams(id, code, name, lsc)), events(distance, stroke, is_relay)";
  const baseSelect =
    "id, athlete_id, origin_team, scoring_club_id, seed_time_ms, final_time_ms, is_dq, status, place, aqua_points, athletes(id, first_name, last_name, birth_date, gender, club_id, clubs(id, team_code, name, full_name, region_lsc, region), teams(id, code, name, lsc)), events(distance, stroke, is_relay)";

  let useBase = false;
  const data: any[] = [];
  for (let offset = 0; ; offset += 1000) {
    let page = await supabase
      .from("results")
      .select(useBase ? baseSelect : richSelect)
      .eq("meet_id", meetId)
      .order("id")
      .range(offset, offset + 999);
    if (page.error && !useBase) {
      useBase = true;
      page = await supabase.from("results").select(baseSelect).eq("meet_id", meetId).order("id").range(offset, offset + 999);
    }
    if (page.error) throw page.error;
    data.push(...(page.data ?? []));
    if ((page.data ?? []).length < 1000) break;
  }

  const normalized = data.map((r) => ({
    ...r,
    representation_type: r.representation_type || "club",
    representation_code: r.representation_code || r.origin_team || null,
    representation_name: r.representation_name || r.origin_team || null,
  }));

  const filtered = filterOptions
    ? filterResultsByRepresentation(
        normalized,
        normalized.map((r) => r.athletes).filter(Boolean),
        { ...filterOptions, clubs }
      )
    : normalized;

  const year = Number(meet.data.start_date?.slice(0, 4) ?? new Date().getFullYear());
  return filtered
    .flatMap((r): ReportRow[] => {
      if (!r.athletes || !r.events) return [];
      const age = ageAtDec31(r.athletes.birth_date, year);
      const rep = getResultEffectiveRepresentation(r, r.athletes, clubs);
      const master = resolveAthleteMasterHierarchy(r.athletes, clubs);
      const baseClub = master.clubName || master.clubCode || r.athletes.teams?.name || "—";
      const typeTag = rep.type === "estado" ? "Estado" : rep.type === "asociacion" ? "Asociación" : "Club";
      return [{
        athlete: `${r.athletes.last_name}, ${r.athletes.first_name}`,
        club: baseClub,
        baseClub,
        representedEntity: `${rep.label} [${typeTag}]`,
        category: age != null ? ageGroup(age) : "—",
        gender: r.athletes.gender,
        age,
        event: eventLabel(r.events.distance, r.events.stroke),
        seedMs: r.seed_time_ms,
        finalMs: r.final_time_ms,
        isDq: r.is_dq,
        place: r.place,
        points: r.aqua_points,
      }];
    })
    .sort((a, b) => a.event.localeCompare(b.event) || (a.place ?? 99) - (b.place ?? 99));
}

export async function exportPdf(
  meet: { id: string; name: string; location: string | null; start_date: string | null; course: string },
  kind: "results" | "entries",
  brand?: ReportBrand,
  filterOptions?: Omit<RepresentationFilterOptions, "clubs" | "mappings">
) {
  const rows = await reportRows(meet.id, filterOptions);
  const filterNote =
    filterOptions && filterOptions.entityValue !== "all"
      ? ` · Filtro ${filterOptions.level.toUpperCase()}: ${filterOptions.entityValue}`
      : "";
  const meta = `${meet.location ?? ""} · ${meet.start_date ?? ""} · ${meet.course}${filterNote}`;
  return kind === "results" ? resultsPdf(meet.name, meta, rows, brand) : entriesPdf(meet.name, meta, rows, brand);
}

