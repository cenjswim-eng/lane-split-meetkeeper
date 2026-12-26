import { createFileRoute, redirect } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isSuperAdminRole } from "@/lib/tenant-rbac";
import { AdminDashboardView } from "@/components/admin/AdminDashboardView";
import type { AdminClubOverviewRow, AdminPaymentRow } from "@/lib/subscription-quotas";

const adminOverviewQuery = queryOptions({
  queryKey: ["superadmin-overview"],
  queryFn: async () => {
    const { data, error } = await (supabase.rpc as any)("admin_get_dashboard_overview");
    if (error) throw new Error(error.message || "No se pudo cargar el panel SuperAdmin.");
    const payload = (data ?? {}) as Record<string, unknown>;
    return {
      clubs: Array.isArray(payload.clubs) ? (payload.clubs as AdminClubOverviewRow[]) : [],
      recentPayments: Array.isArray(payload.recent_payments)
        ? (payload.recent_payments as AdminPaymentRow[])
        : [],
      totalAthletes: Number(payload.total_athletes ?? 0),
      monthlyRevenueUsd: Number(payload.monthly_revenue_usd ?? 0),
    };
  },
});

export const Route = createFileRoute("/_authenticated/admin")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [{ title: "Panel SuperAdmin — Swim Lane Coach" }],
  }),
  beforeLoad: async () => {
    const [ownerRes, roleRes] = await Promise.all([
      supabase.rpc("is_app_owner"),
      supabase.rpc("get_user_role"),
    ]);
    const isOwner = Boolean(ownerRes.data);
    const tenantRole = !roleRes.error ? (roleRes.data as string | null) : null;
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
      totalAthletesPlatform={data.totalAthletes}
      monthlyRevenueUsd={data.monthlyRevenueUsd}
      onRefresh={async () => {
        await qc.invalidateQueries({ queryKey: ["superadmin-overview"] });
      }}
    />
  );
}
