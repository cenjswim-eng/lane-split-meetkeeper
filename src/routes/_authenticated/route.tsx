import { createFileRoute, Link, Outlet, redirect, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AppNavigation } from "@/components/app-navigation";
import { applyTheme } from "@/lib/profile-theme";
import { profileQuery } from "@/lib/profile";
import { formatPreservedDataSummary, type PreservedDataCounts } from "@/lib/access-control";
import { isClubSuspended, needsClubOnboarding } from "@/lib/tenant-rbac";
import { useAuthClub } from "@/contexts/AuthClubContext";
import { SubscriptionStatusBanner } from "@/components/subscription/SubscriptionStatusBanner";
import { LegalReacceptanceModal } from "@/components/legal/LegalReacceptanceModal";
import { checkPendingLegalAcceptances } from "@/lib/legal";
import { clearSensitiveClientStorage } from "@/lib/clear-client-storage";
import { Button } from "@/components/ui/button";
import { Database, LoaderCircle, MessageCircle, RefreshCw, ShieldAlert } from "lucide-react";

export const Route = createFileRoute("/_authenticated")({
  staticData: { sitemap: "exclude-subtree" },
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const [adminRes, roleRes] = await Promise.all([
      supabase.rpc("has_role", { _user_id: data.user.id, _role: "admin" }),
      supabase.rpc("get_user_role" as any),
    ]);
    const tenantRole = !roleRes.error ? (roleRes.data as string | null) : null;
    const hasAccess =
      Boolean(adminRes.data) ||
      tenantRole === "superadmin" ||
      tenantRole === "super_admin" ||
      tenantRole === "club_admin" ||
      tenantRole === "coach" ||
      tenantRole === "assistant" ||
      tenantRole === "viewer";
    return { user: data.user, isAdmin: hasAccess };
  },
  component: Layout,
});

function Layout() {
  const { isAdmin, user } = Route.useRouteContext();
  const {
    role,
    club,
    onboarding_completed,
    loading: authClubLoading,
    refreshAuthClub,
  } = useAuthClub();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const router = useRouter();
  const { queryClient } = Route.useRouteContext();

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    clearSensitiveClientStorage();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
    router.invalidate();
  }

  const hasRoleAccess =
    isAdmin ||
    role === "superadmin" ||
    role === "super_admin" ||
    role === "club_admin" ||
    role === "coach" ||
    role === "assistant" ||
    role === "viewer";
  const suspendedByClub = isClubSuspended(role, club);
  const effectiveAccess = hasRoleAccess && !suspendedByClub;

  const profile = useQuery({ ...profileQuery, enabled: effectiveAccess });
  const pendingLegal = useQuery({
    queryKey: ["legal-acceptance-status", user.id],
    enabled: effectiveAccess,
    queryFn: () => checkPendingLegalAcceptances(user.id),
    staleTime: 60_000,
  });
  const restrictedStatus = useQuery({
    queryKey: ["my-restricted-access-status", user.id],
    enabled: !effectiveAccess,
    queryFn: async () => {
      const { data: rpcData, error: rpcErr } = await supabase.rpc("get_my_access_status" as any);
      if (!rpcErr && rpcData && typeof rpcData === "object") {
        const d = rpcData as Record<string, unknown>;
        return {
          status: String(d.status ?? ""),
          reason: (d.suspension_reason as string | null) ?? null,
          preserved: (d.preserved_counts as PreservedDataCounts | null) ?? null,
        };
      }
      const res = await supabase
        .from("access_requests" as any)
        .select("status, suspension_reason")
        .eq("user_id", user.id)
        .maybeSingle();
      return {
        status: (res.data as any)?.status ?? "",
        reason: (res.data as any)?.suspension_reason ?? null,
        preserved: null,
      };
    },
  });

  useEffect(() => {
    if (authClubLoading || !effectiveAccess) return;
    if (needsClubOnboarding(role, { status: club?.status ?? "active", onboarding_completed }) && !pathname.startsWith("/onboarding")) {
      void navigate({ to: "/onboarding", replace: true });
    }
  }, [authClubLoading, effectiveAccess, role, club?.status, onboarding_completed, pathname, navigate]);

  useEffect(() => { applyTheme(profile.data?.settings ?? null); }, [profile.data?.settings]);
  useEffect(() => () => applyTheme(null), []);

  const isSuspended = suspendedByClub || restrictedStatus.data?.status === "suspended";
  const waRenewUrl = `https://wa.me/584128503939?text=${encodeURIComponent(
    `Hola, mi cuenta (${user.email ?? ""}) del club ${club?.name ?? ""} aparece suspendida y quiero contactar a soporte para renovar.`
  )}`;

  // Si está en el asistente de onboarding, mostrar pantalla limpia enfocada sin barra lateral distractiva
  if (effectiveAccess && pathname.startsWith("/onboarding")) {
    return (
      <div className="app-workspace min-h-screen">
        <main className="mx-auto min-h-screen max-w-4xl px-4 py-10 sm:px-8">
          <Outlet />
        </main>
      </div>
    );
  }

  return (
    <div className="app-workspace min-h-screen">
      <AppNavigation
        name={profile.data?.settings?.display_name || club?.name || profile.data?.club?.name || "Entrenador"}
        logoUrl={club?.logo_url ?? profile.data?.logoUrl ?? null}
        onSignOut={signOut}
      />
      <main className="workspace-content mx-auto min-w-0 max-w-[1500px] px-4 pb-28 pt-6 sm:px-8 lg:ml-64 lg:pb-12 lg:pt-8">
        {authClubLoading && !club ? (
          <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin text-primary" />
            Cargando entorno del club...
          </div>
        ) : effectiveAccess ? (
          pendingLegal.data?.needsReacceptance ? (
            <LegalReacceptanceModal
              open
              userId={user.id}
              clubId={club?.id ?? null}
              missingTypes={pendingLegal.data.missingTypes}
              onAccepted={() => {
                void pendingLegal.refetch();
              }}
              onSignOut={signOut}
            />
          ) : (
            <>
              <SubscriptionStatusBanner />
              <Outlet />
            </>
          )
        ) : (
          <div className="mx-auto max-w-lg space-y-4 rounded-xl border border-border bg-card p-8 text-center shadow-xs">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-amber-500/20 text-amber-400">
              <ShieldAlert className="size-6" />
            </div>
            <h2 className="text-2xl font-bold text-foreground">
              {isSuspended ? "Cuenta suspendida" : "Sin permisos activos"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isSuspended
                ? `El acceso de ${club?.name ? `«${club.name}»` : user.email} se encuentra suspendido temporalmente${restrictedStatus.data?.reason ? ` (${restrictedStatus.data.reason})` : ""}. Contacta a soporte para reactivarlo.`
                : `La cuenta ${user.email} no tiene acceso activo. Si tu suscripción venció, contacta a soporte para reactivarla.`}
            </p>
            <div className="space-y-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-left text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-400">
                <Database className="size-4 shrink-0" />
                <span>Tus datos históricos siguen protegidos</span>
              </div>
              <p className="text-muted-foreground">
                Todos tus atletas, clubes, torneos y marcas permanecen guardados en la base de datos y volverán a estar disponibles en cuanto se reactive tu cuenta.
              </p>
              {restrictedStatus.data?.preserved && (
                <p className="time font-medium text-foreground">
                  Resguardo actual: {formatPreservedDataSummary(restrictedStatus.data.preserved)}
                </p>
              )}
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <Button asChild className="gap-2">
                <a href={waRenewUrl} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-4" />
                  Contactar a soporte
                </a>
              </Button>
              <Button
                variant="outline"
                onClick={async () => {
                  await refreshAuthClub();
                  await router.invalidate();
                }}
                className="gap-2"
              >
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
