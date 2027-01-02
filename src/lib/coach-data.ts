import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadStandardVersions } from "./standard-version-data";
import type { EntityMappingRule } from "./hytek/representationFilter";

async function loadAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const all: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await fetchPage(offset, offset + 999);
    if (page.error) throw page.error;
    const rows = page.data ?? [];
    all.push(...rows);
    if (rows.length < 1000) return all;
  }
}

export interface CoachQueryScope {
  clubId?: string | null;
  meetId?: string | null;
}

export function createCoachQuery(scope?: CoachQueryScope) {
  const clubId = scope?.clubId || null;
  const meetId = scope?.meetId || null;

  return queryOptions({
    queryKey: ["coach-data", clubId ?? "all", meetId ?? "all"],
    queryFn: async () => {
      const athleteSelect =
        "id, owner_id, club_id, team_id, group_id, first_name, last_name, middle_initial, preferred_name, normalized_slug, gender, birth_date, federation_id, tm_athlete_id, club_name, asociacion_name, estado_name, para_classification, parental_consent_confirmed, parental_consent_at, is_active, active_status, is_unattached, is_federated, registration_expires_on, created_at, teams(id, code, name, lsc), clubs(id, team_code, full_name, name, region_lsc, region, is_unattached)";
      const meetSelect =
        "id, owner_id, club_id, name, start_date, end_date, location, city, facility_name, altitude, course, age_up_date, lanes_count, max_ind_entries, max_ind_per_session, max_relay_entries, max_total_entries, ind_entry_fee, relay_entry_fee, athlete_surcharge, scoring_system, file_hash, source_format, created_at";
      const eventSelect =
        "id, owner_id, club_id, meet_id, event_number, session_number, distance, stroke, gender, min_age, max_age, course, round_type, is_relay, event_fee, qualifying_times_ms, setup_metadata";
      const entrySelect =
        "id, owner_id, club_id, meet_id, event_id, athlete_id, seed_time_ms, seeding_time_ms, seed_course, heat, lane, status, is_exhibition, time_converted, entry_origin, reference_date, representation_type, representation_name, representation_code, created_at";
      const clubSelect =
        "id, owner_id, name, full_name, short_name, team_code, region_lsc, region, country_code, association, federation_code, head_coach, contact_email, contact_phone, team_color, team_type, division, default_course, is_unattached, logo_path, logo_url, onboarding_completed, status, plan_type, subscription_status, current_period_end, max_athletes, max_coaches, created_at";
      const teamSelect = "id, owner_id, club_id, code, name, lsc, created_at";
      const richSelect =
        "id, athlete_id, meet_id, origin_team, scoring_club_id, representation_type, representation_name, representation_code, seed_time_ms, final_time_ms, is_dq, status, course, round, place, aqua_points, points_scored, meets(id, name, start_date), events(distance, stroke, is_relay), athletes(first_name, last_name, gender, birth_date, club_id, club_name, asociacion_name, estado_name, team_id), splits(split_distance, cumulative_time_ms, lap_time_ms)";

      const [athletes, meets, events, standards, entries, clubs, teams, mappingsRes, rawResults] =
        await Promise.all([
          loadAllPages((from, to) => {
            let q = supabase.from("athletes").select(athleteSelect).order("last_name").order("id").range(from, to);
            if (clubId) q = q.eq("club_id", clubId);
            return q;
          }),
          loadAllPages((from, to) => {
            let q = supabase.from("meets").select(meetSelect).order("start_date", { ascending: false }).order("id").range(from, to);
            if (clubId) q = q.eq("club_id", clubId);
            if (meetId) q = q.eq("id", meetId);
            return q;
          }),
          loadAllPages((from, to) => {
            let q = supabase.from("events").select(eventSelect).eq("is_relay", false).order("distance").order("id").range(from, to);
            if (clubId) q = q.eq("club_id", clubId);
            if (meetId) q = q.eq("meet_id", meetId);
            return q;
          }),
          loadStandardVersions(),
          loadAllPages((from, to) => {
            let q = supabase.from("meet_entries").select(entrySelect).order("id").range(from, to);
            if (clubId) q = q.eq("club_id", clubId);
            if (meetId) q = q.eq("meet_id", meetId);
            return q;
          }),
          loadAllPages((from, to) => {
            let q = supabase.from("clubs").select(clubSelect).order("name").order("id").range(from, to);
            if (clubId) q = q.eq("id", clubId);
            return q;
          }),
          loadAllPages((from, to) => {
            let q = supabase.from("teams").select(teamSelect).order("name").order("id").range(from, to);
            if (clubId) q = q.eq("club_id", clubId);
            return q;
          }),
          supabase
            .from("entity_mappings")
            .select("id, hytek_code, entity_type, entity_name, club_id, club_name, asociacion_name, estado_name")
            .limit(1000),
          loadAllPages((from, to) => {
            let q = supabase.from("results").select(richSelect).order("id").range(from, to);
            if (clubId) q = q.eq("club_id", clubId);
            if (meetId) q = q.eq("meet_id", meetId);
            return q;
          }),
        ]);

      const entityMappings: EntityMappingRule[] = mappingsRes.error ? [] : (mappingsRes.data ?? []);
      const results = rawResults.map((row) => ({
        ...row,
        representation_type: row.representation_type || "club",
        representation_code: row.representation_code || row.origin_team || null,
        representation_name: row.representation_name || row.origin_team || null,
      }));

      return {
        athletes,
        meets,
        events,
        standards: standards.data,
        versions: standards.versions,
        activeVersion: standards.activeVersion,
        entries,
        clubs,
        teams,
        entityMappings,
        results,
      };
    },
  });
}

export const coachQuery = createCoachQuery();
