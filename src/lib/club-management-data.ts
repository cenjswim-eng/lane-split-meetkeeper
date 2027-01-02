import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

async function loadPages<T>(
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

export function createClubManagementQuery(clubId?: string | null) {
  return queryOptions({
    queryKey: ["club-management", clubId ?? "all"],
    queryFn: async () => {
      const clubSelect =
        "id, owner_id, name, full_name, short_name, team_code, region_lsc, region, country_code, association, federation_code, head_coach, contact_email, contact_phone, team_color, team_type, division, default_course, is_unattached, logo_path, logo_url, onboarding_completed, status, created_at, plan_type, subscription_status, current_period_end, max_athletes, max_coaches";
      const linkSelect = "id, owner_id, club_id, meet_id";

      const [clubs, links] = await Promise.all([
        loadPages((from, to) => {
          let q = supabase.from("clubs").select(clubSelect).order("name").order("id").range(from, to);
          if (clubId) q = q.eq("id", clubId);
          return q;
        }),
        loadPages((from, to) => {
          let q = supabase.from("club_meets").select(linkSelect).order("id").range(from, to);
          if (clubId) q = q.eq("club_id", clubId);
          return q;
        }),
      ]);

      return { clubs, links };
    },
  });
}

export const clubManagementQuery = createClubManagementQuery();
