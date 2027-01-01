import { useQuery } from "@tanstack/react-query";
import { useAuthClub } from "@/contexts/AuthClubContext";
import { supabase } from "@/integrations/supabase/client";
import { computeClubSubscriptionState, type ClubSubscriptionState } from "@/lib/subscription-quotas";

export function useClubSubscription(): ClubSubscriptionState & { loading: boolean } {
  const { club, activeClubId, role, loading } = useAuthClub();

  const countsQuery = useQuery({
    queryKey: ["club-quota-counts", activeClubId],
    enabled: Boolean(activeClubId),
    staleTime: 30_000,
    queryFn: async () => {
      if (!activeClubId) return { athletes: 0, coaches: 0 };
      const [athRes, coachRes] = await Promise.all([
        supabase.from("athletes").select("id", { count: "exact", head: true }).eq("club_id", activeClubId),
        supabase
          .from("profiles" as any)
          .select("id", { count: "exact", head: true })
          .eq("club_id", activeClubId),
      ]);
      return {
        athletes: athRes.count ?? club?.athletes_count ?? 0,
        coaches: coachRes.count ?? club?.coaches_count ?? 0,
      };
    },
  });

  const state = computeClubSubscriptionState({
    club,
    role,
    athletesCountOverride: countsQuery.data?.athletes ?? club?.athletes_count,
    coachesCountOverride: countsQuery.data?.coaches ?? club?.coaches_count,
  });

  return {
    ...state,
    loading: loading || countsQuery.isLoading,
  };
}
