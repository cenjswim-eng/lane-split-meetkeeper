import { createFileRoute, redirect } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isSuperAdminRole } from "@/lib/tenant-rbac";
import { AdminDashboardView, type AdminAlertLogRow } from "@/components/admin/AdminDashboardView";
import type { AdminClubOverviewRow, AdminPaymentRow } from "@/lib/subscription-quotas";

const DEMO_CLUB_ID = "00000000-0000-0000-0000-00000000de00";

async function loadRecentAlertLogs(): Promise<AdminAlertLogRow[]> {
  try {
    const { data, error } = await (supabase.from as any)("subscription_alerts_log")
      .select("id, club_id, recipient_email, alert_type, days_remaining, period_end_snapshot, status, error_message, created_at")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error || !Array.isArray(data)) return [];
    return data as AdminAlertLogRow[];
  } catch {
    return [];
  }
}

const adminOverviewQuery = queryOptions({
  queryKey: ["superadmin-overview"],
  queryFn: async () => {
    const [{ data, error }, alertLogs] = await Promise.all([
      (supabase.rpc as any)("admin_get_dashboard_overview"),
      loadRecentAlertLogs(),
    ]);
    if (!error && data && typeof data === "object") {
      const payload = data as Record<string, unknown>;
      return {
        schemaReady: true,
        schemaError: null as string | null,
        clubs: Array.isArray(payload.clubs) ? (payload.clubs as AdminClubOverviewRow[]) : [],
        recentPayments: Array.isArray(payload.recent_payments)
          ? (payload.recent_payments as AdminPaymentRow[])
          : [],
        alertLogs,
        totalAthletes: Number(payload.total_athletes ?? 0),
        monthlyRevenueUsd: Number(payload.monthly_revenue_usd ?? 0),
      };
    }

    // Fallback retrocompatible si las migraciones 0054/0056 aún no se aplicaron en Supabase
    const [clubsRes, athRes, reqRes] = await Promise.all([
      supabase
        .from("clubs")
        .select("id, name, full_name, team_code, short_name, region_lsc, created_at, owner_id")
        .neq("id", DEMO_CLUB_ID)
        .order("created_at", { ascending: false }),
      supabase.from("athletes").select("id, club_id"),
      supabase.from("access_requests").select("user_id, email, status, plan_name, subscription_expires_at"),
    ]);

    const rawClubs = clubsRes.data ?? [];
    const rawAthletes = athRes.data ?? [];
    const rawRequests = (reqRes.data ?? []) as any[];

    const fallbackClubs: AdminClubOverviewRow[] = rawClubs.map((c: any) => {
      const req = rawRequests.find((r) => r.user_id === c.owner_id);
      const athCount = rawAthletes.filter((a) => a.club_id === c.id).length;
      const mappedStatus =
        req?.status === "suspended" ? "suspended" : req?.status === "pending" ? "trialing" : "active";
      return {
        id: c.id,
        name: c.full_name || c.name || "Club sin nombre",
        federation_code: (c.team_code || c.short_name || "").toUpperCase(),
        association: c.region_lsc || "",
        plan_type: "club",
        subscription_status: mappedStatus,
        current_period_end: req?.subscription_expires_at ? `${req.subscription_expires_at}T23:59:59Z` : null,
        max_athletes: 200,
        max_coaches: 5,
        athletes_count: athCount,
        coaches_count: 1,
        admin_email: req?.email ?? null,
        created_at: c.created_at,
      };
    });

    return {
      schemaReady: false,
      schemaError: error?.message || "Las funciones RPC de la migración 0056 aún no existen en Supabase.",
      clubs: fallbackClubs,
      recentPayments: [] as AdminPaymentRow[],
      alertLogs,
      totalAthletes: rawAthletes.length,
      monthlyRevenueUsd: 0,
    };
  },
});

export const Route = createFileRoute("/_authenticated/admin")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [{ title: "Panel SuperAdmin — Swim Lane Coach" }],
  }),
  beforeLoad: async () => {
    let isOwner = false;
    let tenantRole: string | null = null;
    try {
      const [ownerRes, roleRes] = await Promise.all([
        supabase.rpc("is_app_owner"),
        supabase.rpc("get_user_role" as any),
      ]);
      isOwner = Boolean(ownerRes.data);
      tenantRole = !roleRes.error ? (roleRes.data as string | null) : null;
    } catch {
      // Si aún no existen los RPCs de multi-tenant, verificar dueño de app de respaldo
      const ownerRes = await supabase.rpc("is_app_owner");
      isOwner = Boolean(ownerRes.data);
    }

    if (!isOwner && !isSuperAdminRole(tenantRole)) {
      throw redirect({ to: "/dashboard" });
    }
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(adminOverviewQuery),
  component: AdminRoutePage,
});

function AdminRoutePage() {
  const qc = useQueryClient();
  const { data } = useSuspenseQuery(adminOverviewQuery);

  return (
    <AdminDashboardView
      clubs={data.clubs}
      recentPayments={data.recentPayments}
      alertLogs={data.alertLogs}
      totalAthletesPlatform={data.totalAthletes}
      monthlyRevenueUsd={data.monthlyRevenueUsd}
      schemaReady={data.schemaReady}
      schemaError={data.schemaError}
      onRefresh={async () => {
        await qc.invalidateQueries({ queryKey: ["superadmin-overview"] });
      }}
    />
  );
}
