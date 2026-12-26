import { createFileRoute, Link, Outlet, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AppNavigation } from "@/components/app-navigation";
import { applyTheme } from "@/lib/profile-theme";
import { profileQuery } from "@/lib/profile";
import { formatPreservedDataSummary, type PreservedDataCounts } from "@/lib/access-control";
import { Button } from "@/components/ui/button";
import { Database, MessageCircle, RefreshCw, ShieldAlert } from "lucide-react";

export const Route = createFileRoute("/_authenticated")({
  staticData: { sitemap: "exclude-subtree" },
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: data.user.id, _role: "admin" });
    return { user: data.user, isAdmin: !!isAdmin };
  },
  component: Layout,
});

function Layout() {
  const { isAdmin, user } = Route.useRouteContext();
  const navigate = useNavigate();
  const router = useRouter();
  const { queryClient } = Route.useRouteContext();

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
    router.invalidate();
  }

  const profile = useQuery({ ...profileQuery, enabled: isAdmin });
  const restrictedStatus = useQuery({
    queryKey: ["my-restricted-access-status", user.id],
    enabled: !isAdmin,
    queryFn: async () => {
      const { data: rpcData, error: rpcErr } = await supabase.rpc("get_my_access_status");
      if (!rpcErr && rpcData && typeof rpcData === "object") {
        const d = rpcData as Record<string, unknown>;
        return {
          status: String(d.status ?? ""),
          reason: (d.suspension_reason as string | null) ?? null,
          preserved: (d.preserved_counts as PreservedDataCounts | null) ?? null,
        };
      }
      const res = await supabase
        .from("access_requests")
        .select("status, suspension_reason")
        .eq("user_id", user.id)
        .maybeSingle();
      return {
        status: res.data?.status ?? "",
        reason: res.data?.suspension_reason ?? null,
        preserved: null,
      };
    },
  });

  useEffect(() => { applyTheme(profile.data?.settings ?? null); }, [profile.data?.settings]);
  useEffect(() => () => applyTheme(null), []);

  const isSuspended = restrictedStatus.data?.status === "suspended";
  const waRenewUrl = `https://wa.me/584128503939?text=${encodeURIComponent(
    `Hola, mi cuenta (${user.email ?? ""}) aparece suspendida y quiero renovar el acceso en Swim Lane Coach.`
  )}`;

  return (
    <div className="app-workspace min-h-screen">
      <AppNavigation name={profile.data?.settings?.display_name || profile.data?.club?.name || "Entrenador"} logoUrl={profile.data?.logoUrl ?? null} onSignOut={signOut} />
      <main className="workspace-content mx-auto min-w-0 max-w-[1500px] px-4 pb-28 pt-6 sm:px-8 lg:ml-64 lg:pb-12 lg:pt-8">
        {isAdmin ? (
          <Outlet />
        ) : (
          <div className="mx-auto max-w-lg rounded-xl border bg-card p-8 text-center space-y-4">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300">
              <ShieldAlert className="size-6" />
            </div>
            <h2 className="text-2xl font-bold uppercase">
              {isSuspended ? "Acceso suspendido" : "Sin permisos activos"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isSuspended
                ? `La suscripción de ${user.email} está pausada temporalmente${restrictedStatus.data?.reason ? ` (${restrictedStatus.data.reason})` : ""}.`
                : `La cuenta ${user.email} no tiene acceso activo. Si tu suscripción venció, contacta al dueño para reactivarla.`}
            </p>
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-left text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <Database className="size-4 shrink-0" />
                <span>Tus datos antiguos siguen guardados</span>
              </div>
              <p className="text-muted-foreground">
                Al renovar tu acceso el próximo mes, recuperarás automáticamente tu club, atletas, competencias y marcas sin pérdida de información.
              </p>
              {restrictedStatus.data?.preserved && (
                <p className="font-mono font-medium text-foreground">
                  Resguardo actual: {formatPreservedDataSummary(restrictedStatus.data.preserved)}
                </p>
              )}
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <Button asChild className="gap-2">
                <a href={waRenewUrl} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-4" />
                  Renovar por WhatsApp
                </a>
              </Button>
              <Button variant="outline" onClick={() => void router.invalidate()} className="gap-2">
                <RefreshCw className="size-4" />
                Verificar activación
              </Button>
              <Button variant="ghost" asChild>
                <Link to="/request-access">Ver detalle</Link>
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
