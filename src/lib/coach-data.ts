import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadStandardVersions } from "./standard-version-data";

function isMissingColumnOrRelationError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = (err.message || "").toLowerCase();
  return (
    err.code === "42703" ||
    err.code === "42P01" ||
    err.code === "PGRST204" ||
    err.code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

export const coachQuery = queryOptions({ queryKey: ["coach-data"], queryFn: async () => {
  const [athletes, meets, events, standards, entries, clubs, teams, mappingsRes] = await Promise.all([
    supabase.from("athletes").select("*, teams(id, code, name, lsc), clubs(id, team_code, full_name, name, region_lsc, region, is_unattached)").order("last_name"),
    supabase.from("meets").select("*").order("start_date", { ascending: false }),
    supabase.from("events").select("*").eq("is_relay", false).order("distance"),
    loadStandardVersions(),
    supabase.from("meet_entries").select("*"),
    supabase.from("clubs").select("*").order("name"),
    supabase.from("teams").select("*").order("name"),
    supabase.from("entity_mappings").select("id, hytek_code, entity_type, entity_name, club_id, club_name, asociacion_name, estado_name"),
  ]);
  for (const response of [athletes, meets, events, standards, entries]) if (response.error) throw response.error;
  const entityMappings = !mappingsRes.error ? (mappingsRes.data ?? []) : [];

  const richSelect = "id, athlete_id, meet_id, origin_team, scoring_club_id, representation_type, representation_name, representation_code, seed_time_ms, final_time_ms, is_dq, status, course, round, place, aqua_points, points_scored, meets(id, name, start_date), events(distance, stroke, is_relay), athletes(first_name, last_name, gender, birth_date, club_id, club_name, asociacion_name, estado_name, team_id), splits(split_distance, cumulative_time_ms, lap_time_ms)";
  const baseSelect = "id, athlete_id, meet_id, origin_team, scoring_club_id, seed_time_ms, final_time_ms, is_dq, status, course, round, place, aqua_points, points_scored, meets(id, name, start_date), events(distance, stroke, is_relay), athletes(first_name, last_name, gender, birth_date, club_id, team_id), splits(split_distance, cumulative_time_ms, lap_time_ms)";

  let useBaseSelect = false;
  const results = [];
  for (let offset = 0; ; offset += 1000) {
    let page = await supabase
      .from("results")
      .select(useBaseSelect ? baseSelect : richSelect)
      .order("id")
      .range(offset, offset + 999);
    if (page.error && !useBaseSelect && isMissingColumnOrRelationError(page.error)) {
      useBaseSelect = true;
      page = await supabase.from("results").select(baseSelect).order("id").range(offset, offset + 999);
    }
    if (page.error) throw page.error;
    const normalizedBatch = (page.data ?? []).map((row: any) => ({
      ...row,
      representation_type: row.representation_type || "club",
      representation_code: row.representation_code || row.origin_team || null,
      representation_name: row.representation_name || row.origin_team || null,
    }));
    results.push(...normalizedBatch);
    if ((page.data ?? []).length < 1000) break;
  }
  return {
    athletes: athletes.data ?? [],
    meets: meets.data ?? [],
    events: events.data ?? [],
    standards: standards.data,
    versions: standards.versions,
    activeVersion: standards.activeVersion,
    entries: entries.data ?? [],
    clubs: clubs.data ?? [],
    teams: teams.data ?? [],
    entityMappings,
    results,
  };
} });