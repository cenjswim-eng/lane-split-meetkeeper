import { Link, useLocation } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Users,
  CalendarDays,
  Building2,
  Upload,
  Waves,
  UserRound,
  ShieldCheck,
  MoreHorizontal,
  ArrowLeft,
  LogOut,
  ClipboardList,
  Medal,
  FileText,
  Layers,
  ChevronRight,
  ChevronDown,
  Settings2,
  Trophy,
  BarChart3,
  Timer,
  Sliders,
  CalendarCheck,
  Target,
  Palette,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogTrigger } from "@/components/ui/dialog";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { WorkspaceTools } from "./workspace-tools";
import { useAuthClub } from "@/contexts/AuthClubContext";
import {
  CLUB_STATUS_LABELS,
  TENANT_ROLE_LABELS,
  canManageClubConfig,
  canManageSubscriptions,
  isSuperAdminRole,
} from "@/lib/tenant-rbac";
import { Badge } from "@/components/ui/badge";

const items = [
  { to: "/dashboard", label: "Inicio", icon: LayoutDashboard },
  // 1. Mi Club y Atletas
  { to: "/clubs", label: "Club y Plantilla", icon: Building2 },
  { to: "/athletes", label: "Fichas de Atletas", icon: Users },
  { to: "/attendance", label: "Control de Asistencia", icon: CalendarCheck },
  { to: "/club", label: "Documentos y Staff", icon: FileText },
  // 2. Torneos y Competencias
  { to: "/meets", label: "Calendario de Torneos", icon: CalendarDays },
  { to: "/import", label: "Importar Archivos", icon: Upload },
  { to: "/entries", label: "Inscripciones", icon: ClipboardList },
  { to: "/relays", label: "Armador de Relevos", icon: Waves },
  { to: "/seeding", label: "Organizar Torneo", icon: Layers },
  { to: "/run", label: "Torneo en Vivo", icon: Timer },
  // 3. Rendimiento y Reportes
  { to: "/rankings", label: "Rankings del Club", icon: Medal },
  { to: "/general-ranking", label: "Ranking General", icon: Trophy },
  { to: "/standards", label: "Marcas Mínimas", icon: Target },
  { to: "/achievements", label: "Logros y Récords", icon: Medal },
  { to: "/reports", label: "Centro de Reportes", icon: BarChart3 },
  // 4. Configuración
  { to: "/brand", label: "Marca del Club", icon: Palette },
  { to: "/categories", label: "Categorías (31/12)", icon: Sliders },
  { to: "/profile", label: "Mi Perfil", icon: UserRound },
  { to: "/access", label: "Control de Accesos", icon: ShieldCheck },
  { to: "/admin", label: "Panel SuperAdmin", icon: ShieldCheck },
] as const;

const groups = [
  { label: "General", icon: LayoutDashboard, paths: ["/dashboard"] },
  { label: "Mi Club y Atletas", icon: Users, paths: ["/clubs", "/athletes", "/attendance", "/club"] },
  { label: "Torneos y Competencias", icon: Trophy, paths: ["/meets", "/import", "/entries", "/relays", "/seeding", "/run"] },
  { label: "Rendimiento y Reportes", icon: BarChart3, paths: ["/rankings", "/general-ranking", "/standards", "/achievements", "/reports"] },
  { label: "Configuración", icon: Settings2, paths: ["/brand", "/categories", "/profile", "/access", "/admin"] },
];

export function AppNavigation({ name, logoUrl, onSignOut }: { name: string; logoUrl?: string | null; onSignOut: () => void }) {
  const [more, setMore] = useState(false);
  const { pathname } = useLocation();
  const { role, club, availableClubs, switchActiveClub } = useAuthClub();

  const visibleItems = items.filter((item) => {
    if (item.to === "/admin") {
      return canManageSubscriptions(role);
    }
    if (item.to === "/access") {
      return canManageSubscriptions(role) || role == null;
    }
    if (item.to === "/brand" || item.to === "/categories") {
      return canManageClubConfig(role) || role == null;
    }
    return true;
  });

  const visibleGroups = groups
    .map((grp) => ({
      ...grp,
      paths: grp.paths.filter((p) => visibleItems.some((i) => i.to === p)),
    }))
    .filter((grp) => grp.paths.length > 0);

  const current = visibleItems.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));
  const group = visibleGroups.find((g) => g.paths.includes(current?.to ?? ""));

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => ({
    "Mi Club y Atletas": true,
    "Torneos y Competencias": true,
    ...(group?.label ? { [group.label]: true } : {}),
  }));

  useEffect(() => {
    if (group?.label && group.label !== "General") {
      setOpenGroups((prev) => (prev[group.label] ? prev : { ...prev, [group.label]: true }));
    }
  }, [group?.label]);

  function toggleGroup(label: string) {
    setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  }

  function navigationItem(item: typeof items[number], mobile = false) {
    const Icon = item.icon;
    const active = current?.to === item.to;
    return (
      <Button
        key={item.to}
        asChild
        variant="ghost"
        className={
          mobile
            ? `h-10 w-full justify-start gap-3 rounded-lg px-3 text-xs ${
                active
                  ? "bg-secondary font-semibold text-accent"
                  : "text-foreground hover:bg-secondary/60"
              }`
            : `h-9 w-full justify-start gap-3 rounded-lg px-3 text-xs transition-all ${
                active
                  ? "bg-[#0057FF] font-semibold text-white shadow-xs hover:bg-[#0B63CE] hover:text-white"
                  : "text-[#E8F3FC]/80 hover:bg-white/10 hover:text-white"
              }`
        }
      >
        <Link
          to={item.to}
          aria-current={active ? "page" : undefined}
          onClick={() => {
            if (mobile) setMore(false);
          }}
        >
          <Icon className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{item.label}</span>
          {active && (
            <span
              className={`ml-auto size-1.5 rounded-full ${
                mobile ? "bg-[#0057FF]" : "bg-[#0EA5E9]"
              }`}
            />
          )}
        </Link>
      </Button>
    );
  }

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-[rgba(232,243,252,0.14)] bg-[#061A33] text-[#E8F3FC] lg:flex">
        <div className="border-b border-[rgba(232,243,252,0.14)] px-5 py-5">
          <Link to="/dashboard" className="flex min-w-0 items-center gap-2.5 text-white no-underline">
            <span className="inline-block h-4 w-1.5 shrink-0 bg-[#0057FF]" aria-hidden="true" />
            <span className="min-w-0 truncate text-base font-bold tracking-[-0.02em]">
              Swim Lane <span className="text-[#0EA5E9]">Coach</span>
            </span>
          </Link>
          <p className="mt-2 text-[11px] leading-relaxed text-[#E8F3FC]/65">
            Ecosistema de Natación para Clubes<br />Meet Manager · Team Manager
          </p>
          {(role || club) && (
            <div className="mt-3 space-y-2 rounded-lg border border-[rgba(232,243,252,0.14)] bg-white/5 p-2.5 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="truncate font-semibold text-white">
                  {club?.federation_code ? `[${club.federation_code}] ` : ""}
                  {club?.name || name}
                </span>
                {club?.status && (
                  <Badge
                    variant="outline"
                    className="border-[#0EA5E9]/40 bg-[#0057FF]/25 px-1.5 py-0 text-[9px] text-[#E8F3FC]"
                  >
                    {CLUB_STATUS_LABELS[club.status]}
                  </Badge>
                )}
              </div>
              {role && (
                <p className="text-[10px] font-medium text-[#0EA5E9]">{TENANT_ROLE_LABELS[role]}</p>
              )}
              {isSuperAdminRole(role) && availableClubs.length > 1 && (
                <div className="space-y-1 pt-1">
                  <label htmlFor="super-admin-club-switch" className="block text-[10px] uppercase tracking-wide text-[#E8F3FC]/65">
                    Cambiar club activo
                  </label>
                  <select
                    id="super-admin-club-switch"
                    aria-label="Cambiar club activo"
                    value={club?.id ?? ""}
                    onChange={async (e) => {
                      const nextId = e.target.value;
                      if (!nextId) return;
                      try {
                        await switchActiveClub(nextId);
                        toast.success("Club activo cambiado.");
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "No se pudo cambiar de club.");
                      }
                    }}
                    className="h-8 w-full rounded border border-[rgba(232,243,252,0.2)] bg-[#061A33] px-2 text-[11px] text-white"
                  >
                    {availableClubs.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.federation_code ? `[${c.federation_code}] ` : ""}{c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        <nav aria-label="Navegación principal" className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-4">
          {visibleGroups.map((grp) => {
            const GroupIcon = grp.icon;
            if (grp.label === "General") {
              return (
                <div key={grp.label} className="space-y-1 pb-1">
                  {grp.paths.map((path) => {
                    const item = visibleItems.find((i) => i.to === path);
                    return item ? navigationItem(item) : null;
                  })}
                </div>
              );
            }
            const isOpen = Boolean(openGroups[grp.label]) || grp.paths.includes(current?.to ?? "");
            const hasActiveChild = grp.paths.includes(current?.to ?? "");
            return (
              <div
                key={grp.label}
                className={`rounded-xl border transition-colors ${
                  hasActiveChild
                    ? "border-[#0EA5E9]/30 bg-white/[0.04]"
                    : "border-transparent hover:border-[rgba(232,243,252,0.08)]"
                }`}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleGroup(grp.label)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/5"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={`flex size-5 shrink-0 items-center justify-center rounded-md ${
                        hasActiveChild ? "bg-[#0057FF]/35 text-[#0EA5E9]" : "bg-white/10 text-[#E8F3FC]/75"
                      }`}
                    >
                      <GroupIcon className="size-3" />
                    </span>
                    <span className="truncate text-[10px] font-bold uppercase tracking-wider text-[#E8F3FC]/80">
                      {grp.label}
                    </span>
                  </span>
                  <ChevronDown
                    className={`size-3.5 shrink-0 text-[#E8F3FC]/55 transition-transform duration-200 ${
                      isOpen ? "rotate-0" : "-rotate-90"
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="space-y-0.5 px-1.5 pb-2 pt-0.5">
                    {grp.paths.map((path) => {
                      const item = visibleItems.find((i) => i.to === path);
                      return item ? navigationItem(item) : null;
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-[rgba(232,243,252,0.14)] p-3">
          <Button asChild variant="ghost" className="h-auto w-full justify-start gap-3 px-2 py-2 text-white hover:bg-white/10 hover:text-white">
            <Link to="/profile">
              {logoUrl ? (
                <img src={logoUrl} alt="Logo del club" className="size-8 shrink-0 rounded-md border border-white/15 bg-white object-contain" />
              ) : (
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white/10 text-[#0EA5E9]">
                  <UserRound className="size-4" />
                </span>
              )}
              <span className="min-w-0 text-left">
                <span className="block truncate text-xs font-semibold text-white">{name}</span>
                <span className="block text-[10px] text-[#E8F3FC]/65">Cuenta Privada</span>
              </span>
              <Settings2 className="ml-auto size-4 text-[#E8F3FC]/70" />
            </Link>
          </Button>
          <Button variant="ghost" className="mt-1 h-8 w-full justify-start text-xs text-[#E8F3FC]/75 hover:bg-white/10 hover:text-white" onClick={onSignOut}>
            <LogOut className="mr-2 size-3.5" />
            Cerrar sesión
          </Button>
        </div>
      </aside>

      <header className="sticky top-0 z-20 hidden border-b border-border bg-card/95 backdrop-blur lg:ml-64 lg:block">
        <div className="lane-line w-full" aria-hidden="true" />
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-8 py-3">
          <div className="flex min-w-0 items-center gap-2.5 text-sm">
            <Button asChild variant="ghost" size="icon" aria-label="Volver" className="size-8 rounded-lg text-muted-foreground hover:bg-secondary hover:text-[#0057FF]">
              <Link to={pathname.startsWith("/athletes/") ? "/athletes" : group?.label === "Torneos y Competencias" ? "/meets" : "/dashboard"}>
                <ArrowLeft className="size-4" />
              </Link>
            </Button>
            <span className="rounded-md bg-[#E8F3FC]/80 px-2 py-0.5 text-xs font-medium text-[#0057FF]">{group?.label ?? "Panel"}</span>
            <ChevronRight className="size-3.5 text-[#94A3B8]" />
            <span className="truncate font-semibold text-foreground">{current?.label ?? "Panel"}</span>
          </div>
          <Button asChild variant="ghost" className="max-w-64 gap-2 rounded-lg hover:bg-secondary/60">
            <Link to="/profile">
              {logoUrl ? <img src={logoUrl} alt="Logo del club" className="size-7 rounded border border-border object-contain" /> : <UserRound className="size-4 text-[#0057FF]" />}
              <span className="truncate font-medium text-foreground">{name}</span>
            </Link>
          </Button>
        </div>
        <WorkspaceTools />
      </header>

      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur lg:hidden">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
          <Link to="/dashboard" className="flex min-w-0 items-center gap-2 font-bold tracking-[-0.02em] text-foreground">
            {logoUrl ? <img src={logoUrl} alt="Logo del club" className="size-8 shrink-0 rounded border border-border object-contain" /> : <span className="inline-block h-4 w-1.5 shrink-0 bg-[#0057FF]" aria-hidden="true" />}
            <span className="truncate text-base">Swim Lane <span className="text-accent">Coach</span></span>
          </Link>
          <Button variant="ghost" size="icon" title="Mi perfil" aria-label="Mi perfil" asChild>
            <Link to="/profile"><UserRound /></Link>
          </Button>
        </div>
        <WorkspaceTools />
        <div className="flex min-w-0 items-center gap-2 px-4 pb-2 text-xs">
          <Button asChild size="icon" variant="ghost" aria-label="Volver">
            <Link to={pathname.startsWith("/athletes/") ? "/athletes" : group?.label === "Torneos y Competencias" ? "/meets" : "/dashboard"}>
              <ArrowLeft />
            </Link>
          </Button>
          <span className="truncate font-medium text-muted-foreground">{group?.label} / {current?.label ?? "Inicio"}</span>
        </div>
      </header>

      <nav aria-label="Navegación móvil" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-card/95 px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur lg:hidden">
        {items
          .filter((i) => ["/dashboard", "/athletes", "/attendance", "/rankings"].includes(i.to))
          .map(({ to, label, icon: Icon }) => (
            <Button key={to} asChild variant="ghost" className="touch-target-pool min-h-[50px] flex-col gap-1 px-1 text-[10px] font-medium text-muted-foreground active:scale-95">
              <Link to={to} activeProps={{ className: "bg-secondary font-semibold text-accent" }}>
                <Icon className="size-5 shrink-0" />
                <span className="max-w-full truncate">
                  {label === "Fichas de Atletas"
                    ? "Atletas"
                    : label === "Control de Asistencia"
                    ? "Asistencia"
                    : label === "Rankings del Club"
                    ? "Tiempos"
                    : label}
                </span>
              </Link>
            </Button>
          ))}
        <Dialog open={more} onOpenChange={setMore}>
          <DialogTrigger asChild>
            <Button variant="ghost" className="touch-target-pool min-h-[50px] flex-col gap-1 px-1 text-[10px] font-medium text-muted-foreground active:scale-95">
              <MoreHorizontal className="size-5" />
              Más
            </Button>
          </DialogTrigger>
          <DialogContent aria-describedby={undefined} className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl border-border bg-background p-4 sm:p-6">
            <DialogHeader className="border-b border-border pb-3">
              <p className="time text-[10px] font-semibold uppercase tracking-[0.08em] text-[#0057FF]">Navegación del club</p>
              <DialogTitle className="text-lg font-bold text-foreground">Ecosistema Swim Lane Coach</DialogTitle>
            </DialogHeader>
            <nav className="grid gap-3 pt-1">
              {visibleGroups.map((grp) => {
                const GroupIcon = grp.icon;
                return (
                  <div key={grp.label} className="rounded-xl border border-border bg-card p-3 shadow-xs">
                    <p className="mb-2 flex items-center gap-2 px-1 text-[11px] font-bold uppercase tracking-wider text-foreground">
                      <span className="flex size-5 items-center justify-center rounded-md bg-[#E8F3FC] text-[#0057FF]">
                        <GroupIcon className="size-3" />
                      </span>
                      {grp.label}
                    </p>
                    <div className="space-y-0.5">
                      {grp.paths.map((path) => {
                        const item = visibleItems.find((i) => i.to === path);
                        return item ? navigationItem(item, true) : null;
                      })}
                    </div>
                  </div>
                );
              })}
              <Button variant="outline" className="h-11 justify-start rounded-xl border-border bg-white text-muted-foreground hover:text-foreground" onClick={() => { setMore(false); onSignOut(); }}>
                <LogOut className="mr-2 size-4" />
                Cerrar sesión
              </Button>
            </nav>
          </DialogContent>
        </Dialog>
      </nav>
    </>
  );
}
