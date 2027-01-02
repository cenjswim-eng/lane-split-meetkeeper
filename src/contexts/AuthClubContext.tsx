import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { setSentryUserContext } from "@/lib/sentry";
import type {
  ClubCourse,
  ClubStatus,
  SubscriptionPlanType,
  SubscriptionStatusType,
  TenantClub,
  TenantClubSummary,
  TenantProfile,
  TenantRole,
} from "@/lib/tenant-rbac";

export interface AuthClubContextValue {
  user: User | null;
  profile: TenantProfile | null;
  role: TenantRole | null;
  club: TenantClub | null;
  activeClubId: string | null;
  onboarding_completed: boolean;
  availableClubs: TenantClubSummary[];
  loading: boolean;
  enhancedMultiTenant: boolean;
  refreshAuthClub: () => Promise<void>;
  switchActiveClub: (clubId: string) => Promise<void>;
}

const AuthClubContext = createContext<AuthClubContextValue>({
  user: null,
  profile: null,
  role: null,
  club: null,
  activeClubId: null,
  onboarding_completed: true,
  availableClubs: [],
  loading: true,
  enhancedMultiTenant: false,
  refreshAuthClub: async () => {},
  switchActiveClub: async () => {},
});

export function AuthClubProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<TenantProfile | null>(null);
  const [role, setRole] = useState<TenantRole | null>(null);
  const [club, setClub] = useState<TenantClub | null>(null);
  const [availableClubs, setAvailableClubs] = useState<TenantClubSummary[]>([]);
  const [onboardingCompleted, setOnboardingCompleted] = useState(true);
  const [enhancedMultiTenant, setEnhancedMultiTenant] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadContext = useCallback(async () => {
    setLoading(true);
    try {
      const { data: authRes } = await supabase.auth.getUser();
      const authUser = authRes?.user ?? null;
      setUser(authUser);

      if (!authUser) {
        setSentryUserContext(null, null);
        setProfile(null);
        setRole(null);
        setClub(null);
        setAvailableClubs([]);
        setOnboardingCompleted(true);
        return;
      }

      // Intentar RPC unificado de Multi-Tenant (migración 0054)
      const { data: rpcData, error: rpcErr } = await supabase.rpc("get_my_tenant_context" as any);
      if (!rpcErr && rpcData && typeof rpcData === "object") {
        const d = rpcData as Record<string, unknown>;
        if (d.authenticated !== false) {
          const profRaw = (d.profile ?? null) as TenantProfile | null;
          const clubRaw = (d.club ?? null) as TenantClub | null;
          const resolvedRole = ((d.role as TenantRole | null) ?? profRaw?.role ?? null) as TenantRole | null;
          const clubsRaw = Array.isArray(d.available_clubs)
            ? (d.available_clubs as TenantClubSummary[])
            : [];

          let resolvedLogoUrl = clubRaw?.logo_url ?? null;
          if (!resolvedLogoUrl && clubRaw?.logo_path) {
            const signed = await supabase.storage
              .from("club-documents")
              .createSignedUrl(clubRaw.logo_path, 3600);
            resolvedLogoUrl = signed.data?.signedUrl ?? null;
          }

          setEnhancedMultiTenant(true);
          setProfile(profRaw);
          setRole(resolvedRole);
          setSentryUserContext(authUser.id, clubRaw?.id ?? null);
          setClub(
            clubRaw
              ? {
                  ...clubRaw,
                  logo_url: resolvedLogoUrl,
                  default_course: (clubRaw.default_course || "SCM") as ClubCourse,
                  status: (clubRaw.status || "active") as ClubStatus,
                  onboarding_completed: Boolean(clubRaw.onboarding_completed),
                }
              : null
          );
          setAvailableClubs(clubsRaw);
          setOnboardingCompleted(Boolean(d.onboarding_completed ?? clubRaw?.onboarding_completed ?? true));
          return;
        }
      }

      // Fallback retrocompatible antes de aplicar migración 0054
      setEnhancedMultiTenant(false);
      const [ownerRes, adminRes, clubsRes, reqRes, settingsRes] = await Promise.all([
        supabase.rpc("is_app_owner"),
        supabase.rpc("has_role", { _user_id: authUser.id, _role: "admin" }),
        supabase
          .from("clubs")
          .select("id, name, full_name, short_name, team_code, region_lsc, logo_path, created_at, plan_type, subscription_status, current_period_end, max_athletes, max_coaches")
          .order("created_at", { ascending: true }),
        supabase
          .from("access_requests")
          .select("status")
          .eq("user_id", authUser.id)
          .maybeSingle(),
        supabase.from("profile_settings").select("display_name").maybeSingle(),
      ]);

      const isOwner = Boolean(ownerRes.data);
      const isAdmin = Boolean(adminRes.data);
      const fallbackRole: TenantRole | null = isOwner ? "super_admin" : isAdmin ? "club_admin" : null;
      const firstClub = clubsRes.data?.[0] ?? null;
      const isSuspended = !isOwner && reqRes.data?.status === "suspended";

      let fallbackLogoUrl: string | null = null;
      if (firstClub?.logo_path) {
        const signed = await supabase.storage
          .from("club-documents")
          .createSignedUrl(firstClub.logo_path, 3600);
        fallbackLogoUrl = signed.data?.signedUrl ?? null;
      }

      const fallbackClub: TenantClub | null = firstClub
        ? {
            id: firstClub.id,
            name: firstClub.full_name || firstClub.name,
            short_name: firstClub.short_name,
            federation_code: (firstClub.team_code || firstClub.short_name || "").toUpperCase(),
            association: firstClub.region_lsc || "",
            logo_url: fallbackLogoUrl,
            logo_path: firstClub.logo_path,
            default_course: "SCM",
            status: isSuspended ? "suspended" : "active",
            onboarding_completed: true,
            created_at: firstClub.created_at,
            plan_type: firstClub.plan_type as SubscriptionPlanType,
            subscription_status: (isSuspended ? "suspended" : firstClub.subscription_status) as SubscriptionStatusType,
            current_period_end: firstClub.current_period_end,
            max_athletes: firstClub.max_athletes,
            max_coaches: firstClub.max_coaches,
          }
        : isSuspended
        ? {
            id: "suspended-placeholder",
            name: "Tu Club",
            federation_code: "",
            association: "",
            default_course: "SCM",
            status: "suspended",
            onboarding_completed: true,
          }
        : null;

      setRole(fallbackRole);
      setClub(fallbackClub);
      setSentryUserContext(authUser.id, fallbackClub?.id ?? null);
      setProfile(
        fallbackRole && fallbackClub
          ? {
              id: authUser.id,
              club_id: fallbackClub.id,
              full_name: settingsRes.data?.display_name || authUser.email || "Entrenador",
              role: fallbackRole,
            }
          : null
      );
      setAvailableClubs(
        isOwner && clubsRes.data
          ? clubsRes.data.map((c) => ({
              id: c.id,
              name: c.full_name || c.name,
              federation_code: (c.team_code || c.short_name || "").toUpperCase(),
              status: "active" as ClubStatus,
              onboarding_completed: true,
            }))
          : []
      );
      setOnboardingCompleted(fallbackClub ? fallbackClub.onboarding_completed : fallbackRole === "club_admin" ? false : true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContext();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        void loadContext();
      }
    });
    return () => data.subscription.unsubscribe();
  }, [loadContext]);

  const switchActiveClub = useCallback(
    async (clubId: string) => {
      const { error } = await supabase.rpc("super_admin_switch_club" as any, { p_club_id: clubId });
      if (error) throw new Error(error.message);
      await loadContext();
      await qc.invalidateQueries();
    },
    [loadContext, qc]
  );

  return (
    <AuthClubContext.Provider
      value={{
        user,
        profile,
        role,
        club,
        activeClubId: club?.id ?? null,
        onboarding_completed: onboardingCompleted,
        availableClubs,
        loading,
        enhancedMultiTenant,
        refreshAuthClub: loadContext,
        switchActiveClub,
      }}
    >
      {children}
    </AuthClubContext.Provider>
  );
}

export function useAuthClub() {
  return useContext(AuthClubContext);
}
