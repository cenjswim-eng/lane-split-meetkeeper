import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { RankingSwimRow } from "./general-ranking";

export interface RankingOptions {
  total: number;
  meets: { meet_key: string; meet_name: string; meet_date: string | null; season_year: number; swims: number; swimmers: number }[];
  events: { season_year: number; course: string; distance: number; stroke: number; swims: number }[];
  teams: { team_code: string; team_name: string | null; association: string; swimmers: number }[];
}

export interface RankingFilters {
  season: number;
  course: string;
  distance: number;
  stroke: number;
  gender: string | null;
  association: string | null;
  ageMin: number | null;
  ageMax: number | null;
  meetKey: string | null;
}

export const rankingOptionsQuery = queryOptions({
  queryKey: ["general-ranking", "options"],
  queryFn: async (): Promise<RankingOptions> => {
    const { data, error } = await supabase.rpc("ranking_options");
    if (error) throw error;
    const o = (data ?? {}) as Partial<RankingOptions>;
    return { total: Number(o.total ?? 0), meets: o.meets ?? [], events: o.events ?? [], teams: o.teams ?? [] };
  },
});

export const rankingBoardQuery = (f: RankingFilters) => queryOptions({
  queryKey: ["general-ranking", "board", f],
  queryFn: async () => {
    const args: Database["public"]["Functions"]["ranking_board"]["Args"] = { p_season: f.season, p_course: f.course, p_distance: f.distance, p_stroke: f.stroke };
    if (f.gender) args.p_gender = f.gender;
    if (f.association != null) args.p_association = f.association;
    if (f.ageMin != null) args.p_age_min = f.ageMin;
    if (f.ageMax != null) args.p_age_max = f.ageMax;
    if (f.meetKey) args.p_meet_key = f.meetKey;
    const { data, error } = await supabase.rpc("ranking_board", args);
    if (error) throw error;
    return data ?? [];
  },
});

/** Stores a tournament's swims in the general ranking; re-reading the same tournament updates them. */
export async function saveRankingSwims(rows: RankingSwimRow[]): Promise<number> {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("ranking_swims").upsert(rows.slice(i, i + 500), { onConflict: "owner_id,meet_key,swimmer_key,distance,stroke,course,round" });
    if (error) throw error;
  }
  return rows.length;
}

export async function setTeamAssociation(teamCode: string, association: string | null) {
  const query = supabase.from("ranking_swims").update({ association });
  const { error } = teamCode ? await query.eq("team_code", teamCode) : await query.is("team_code", null);
  if (error) throw error;
}

export async function deleteRankingMeet(meetKey: string) {
  const { error } = await supabase.from("ranking_swims").delete().eq("meet_key", meetKey);
  if (error) throw error;
}
