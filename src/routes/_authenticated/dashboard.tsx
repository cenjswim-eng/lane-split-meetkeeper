import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Users, CalendarDays, Timer, Medal, Upload, ArrowUpRight, CalendarClock, Download, Waves } from "lucide-react";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { eventLabel, formatTime } from "@/lib/swim";
import { Button } from "@/components/ui/button";
import { NewAthlete } from "@/components/new-athlete";
import { ShareSummary } from "@/components/share-summary";
import { MeetExport } from "@/components/meet-export";
import { exportMeet, exportPdf } from "@/lib/meet-files";
import { dashboardSummary } from "@/lib/dashboard-summary";
import { loadStandardVersions } from "@/lib/standard-version-data";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DashboardAttention } from '@/components/dashboard-attention';
import { matchesResult,useWorkspaceFilters,matchesMeet } from '@/lib/workspace-filters';
import { useSwimCategories } from '@/lib/categories';
import { RecentAchievements } from '@/components/achievement-list';
import { achievementsQuery } from '@/lib/achievement-data';
import { EcosystemGuide } from '@/components/ecosystem-guide';

const dashQuery = queryOptions({
  queryKey: ["dashboard"],
  queryFn: async () => {
    const [athletes, meets, standards, clubs] = await Promise.all([
      supabase.from("athletes").select("id, club_id, teams(code)"),
      supabase.from("meets").select("id, name, start_date, end_date, location, course").order("start_date", { ascending: false }),
      loadStandardVersions(),
      supabase.from("clubs").select("id, team_code, short_name").order("created_at"),
    ]);
    for (const r of [athletes, meets, standards, clubs]) if (r.error) throw r.error;

    const activeClub = clubs.data?.[0];
    const activeCode = (activeClub?.team_code || activeClub?.short_name || "JSWIM").toUpperCase().trim();
    const activeClubId = activeClub?.id;

    const clubAthletes = (athletes.data ?? []).filter((a) => {
      if (activeClubId && a.club_id === activeClubId) return true;
      if (a.teams?.code && a.teams.code.toUpperCase().trim() === activeCode) return true;
      return !a.club_id && !a.teams?.code;
    });
    const clubAthIds = new Set(clubAthletes.map((a) => a.id));

    const results = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await supabase
        .from("results")
        .select("id, athlete_id, final_time_ms, is_dq, course, meets(id, start_date, name), events(distance, stroke, is_relay), athletes(first_name, last_name, gender, birth_date)")
        .not("final_time_ms", "is", null)
        .order("id")
        .range(offset, offset + 999);
      if (page.error) throw page.error;
      const filtered = page.data.filter((r) => clubAthIds.has(r.athlete_id));
      results.push(...filtered);
      if (page.data.length < 1000) break;
    }
    return { athletes: clubAthletes.length, meets: meets.data ?? [], standards: standards.data ?? [], results };
  },
});

export const Route = createFileRoute("/_authenticated/dashboard")({
  staticData: { sitemap: false },
  head: () => ({ meta: [
    { title: "Resumen del entrenador — Swim Lane Coach" },
    { name: "description", content: "Resumen privado del club: atletas, competencias, mejores marcas, mínimas y resultados recientes." },
    { property: "og:title", content: "Resumen del entrenador — Swim Lane Coach" },
    { property: "og:description", content: "Competencias, marcas recientes y actividad deportiva del club en Swim Lane Coach." },
    { name: "twitter:title", content: "Resumen del entrenador — Swim Lane Coach" },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
  ] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(dashQuery),context.queryClient.ensureQueryData(achievementsQuery)]),
  component: Dashboard,
});

function Dashboard() {
  const { data:all } = useSuspenseQuery(dashQuery);const {filters}=useWorkspaceFilters(),categories=useSwimCategories();const data={...all,meets:all.meets.filter(m=>matchesMeet(m,filters)),results:all.results.filter(r=>matchesResult(r,filters,categories))};
  const summary = dashboardSummary(data.results, data.standards);
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = data.meets.filter(m => m.start_date && m.start_date >= today).sort((a, b) => (a.start_date ?? "").localeCompare(b.start_date ?? "")).slice(0, 4);
  const [exportOpen, setExportOpen] = useState(false);
  const [selected, setSelected] = useState(data.meets[0]?.id ?? "");
  const meet = data.meets.find(m => m.id === selected);
  const dateLabel = new Date().toLocaleDateString("es-VE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return <div className="space-y-6">
    {/* Hero Command Console */}
    <header className="telemetry-hero border-b-0! pb-0!">
      <div className="relative z-10 flex flex-col gap-5 p-5 sm:p-7 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/10 px-2.5 py-0.5 time text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">
              <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
              Centro de Control
            </span>
            <span className="time text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
              {dateLabel}
            </span>
          </div>
          <h1 className="font-display text-3xl font-bold tracking-[-0.03em] text-foreground sm:text-4xl">
            Panel de Rendimiento del Club
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Telemetría competitiva de los últimos 9 meses, control de mínimas y próximas convocatorias en una sola vista.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button asChild className="h-10 gap-2 shadow-[0_6px_20px_-8px_rgba(29,114,255,0.85)]">
            <Link to="/import"><Upload className="size-4" />Importar archivos</Link>
          </Button>
          <NewAthlete />
          <Button variant="outline" className="h-10 gap-2 bg-background/40 backdrop-blur" onClick={() => setExportOpen(true)}>
            <Download className="size-4" />SD3
          </Button>
          <ShareSummary text={`Swim Lane Coach\nResumen del club · ${today}\nAtletas: ${data.athletes}\nCompetencias: ${data.meets.length}\nMejores marcas vigentes: ${summary.bestCount}\nMínimas alcanzadas: ${summary.qualifiedCount}\nResultados de los últimos 9 meses: ${summary.recent.length}`} />
        </div>
      </div>
      <div className="telemetry-lane-bar" aria-hidden="true" />
    </header>

    {/* Asymmetric Telemetry KPI Bento */}
    <section aria-label="Indicadores del club" className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-[minmax(0,1.35fr)_repeat(3,minmax(0,1fr))]">
      {/* Featured Primary Scorecard */}
      <div className="telemetry-kpi-featured flex min-w-0 flex-col justify-between p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-accent">
            <Timer className="size-4" />
            Marcas PB Vigentes
          </span>
          <span className="time rounded border border-accent/30 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent">
            9 Meses
          </span>
        </div>
        <div className="mt-4 flex items-baseline gap-3">
          <p className="time text-5xl font-bold leading-none tracking-[-0.04em] text-foreground">
            {summary.bestCount}
          </p>
          <span className="time text-xs text-accent">
            / {summary.recent.length} nados
          </span>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          Mejores marcas individuales por atleta, prueba y tipo de piscina dentro de la ventana vigente.
        </p>
      </div>

      {/* 3 Precision Signal-Rail KPI Tiles */}
      {[
        { label: "Plantilla activa", value: data.athletes, code: "ROSTER", detail: "Atletas registrados", icon: Users, tone: "blue", iconCls: "bg-blue-500/15 text-blue-400", valCls: "text-foreground" },
        { label: "Competencias", value: data.meets.length, code: "MEETS", detail: "Sin duplicar reimportaciones", icon: CalendarDays, tone: "cyan", iconCls: "bg-sky-500/15 text-sky-400", valCls: "text-foreground" },
        { label: "Mínimas logradas", value: summary.qualifiedCount, code: "CUTS", detail: data.standards.length ? "Cumplen mínima · 9 meses" : "Sin mínimas configuradas", icon: Medal, tone: "emerald", iconCls: "bg-emerald-500/15 text-emerald-400", valCls: "text-emerald-400" },
      ].map(({ label, value, code, detail, icon: Icon, tone, iconCls, valCls }) => (
        <div key={label} data-tone={tone} className="telemetry-kpi flex min-w-0 flex-col justify-between p-5">
          <div className="flex items-center justify-between gap-2">
            <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${iconCls}`}>
              <Icon className="size-4.5" />
            </span>
            <span className="time rounded border border-border bg-background/40 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-muted-foreground">
              {code}
            </span>
          </div>
          <p className={`time mt-4 text-4xl font-bold leading-none tracking-[-0.03em] ${valCls}`}>
            {value}
          </p>
          <div className="mt-2.5">
            <h2 className="font-sans text-sm font-semibold leading-snug text-foreground">{label}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
          </div>
        </div>
      ))}
    </section>

    <EcosystemGuide />
    <DashboardAttention />
    <RecentAchievements />

    {/* Performance Deck: Chart + Meet Start-List */}
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
      <section className="telemetry-panel min-w-0 p-5 sm:p-6">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <p className="time text-[10px] font-semibold uppercase tracking-[0.1em] text-accent">Tendencia Mensual</p>
            <h2 className="mt-0.5 text-xl font-bold text-foreground">Volumen de resultados y marcas PB</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Nados individuales registrados · últimos 9 meses</p>
          </div>
          <span className="time rounded-md border border-accent/30 bg-accent/10 px-2.5 py-1 text-sm font-semibold text-accent">
            {summary.recent.length}
          </span>
        </div>

        {summary.recent.length ? (
          <>
            <div className="mt-5 flex flex-wrap gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-2"><span className="h-2.5 w-4 rounded-xs bg-gradient-to-r from-[#1D72FF] to-[#3B82F6]" />Resultados</span>
              <span className="flex items-center gap-2"><span className="h-2.5 w-4 rounded-xs bg-gradient-to-r from-[#0EA5E9] to-[#7DD3FC]" />Mejores marcas vigentes</span>
            </div>
            <div className="mt-3 h-64 w-full" role="img" aria-label="Gráfico mensual de resultados y mejores marcas del club">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.months} margin={{ top: 12, right: 4, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="slcBarSwims" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3B82F6" stopOpacity={0.95} />
                      <stop offset="100%" stopColor="#1D4ED8" stopOpacity={0.6} />
                    </linearGradient>
                    <linearGradient id="slcBarBests" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#7DD3FC" stopOpacity={0.98} />
                      <stop offset="100%" stopColor="#0284C7" stopOpacity={0.65} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(148,185,228,0.12)" vertical={false} strokeDasharray="3 5" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} stroke="#94A3B8" fontSize={11} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} stroke="#94A3B8" fontSize={11} />
                  <Tooltip
                    contentStyle={{ background: "#0B1D33", borderColor: "rgba(56,189,248,0.35)", borderRadius: 10, color: "#F1F5F9", boxShadow: "0 12px 30px rgba(2,6,23,0.65)" }}
                    cursor={{ fill: "rgba(56, 189, 248, 0.08)" }}
                    labelFormatter={(_, payload) => payload[0]?.payload.month ?? ""}
                  />
                  <Bar dataKey="swims" name="Resultados" fill="url(#slcBarSwims)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                  <Bar dataKey="bests" name="Mejores marcas" fill="url(#slcBarBests)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <div className="mt-5 flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background/30 text-center">
            <Timer className="mb-3 size-8 text-accent" />
            <p className="text-sm text-muted-foreground">Sin resultados en los últimos nueve meses.</p>
            <Button variant="link" asChild className="mt-1 text-accent"><Link to="/import">Importar resultados<ArrowUpRight /></Link></Button>
          </div>
        )}
      </section>

      <section className="telemetry-panel flex min-w-0 flex-col p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="time text-[10px] font-semibold uppercase tracking-[0.1em] text-accent">Calendario Oficial</p>
            <h2 className="mt-0.5 text-xl font-bold text-foreground">Próximas competencias</h2>
          </div>
          <span className="flex size-9 items-center justify-center rounded-lg border border-accent/25 bg-accent/10 text-accent">
            <CalendarClock className="size-4" />
          </span>
        </div>

        <div className="mt-4 flex-1 divide-y divide-border/80 border-y border-border/80">
          {upcoming.length ? upcoming.map(m => (
            <Link key={m.id} to="/meets" className="timing-row grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-3 px-2 py-3.5">
              <div className="rounded-lg border border-accent/25 bg-background/60 py-1.5 text-center">
                <span className="time block text-lg font-bold leading-none text-accent">{m.start_date?.slice(8)}</span>
                <p className="mt-1 time text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {new Date(`${m.start_date}T12:00:00Z`).toLocaleDateString("es", { month: "short", timeZone: "UTC" })}
                </p>
              </div>
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-foreground">{m.name}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="truncate">{m.location || "Sede por confirmar"}</span>
                  <span className="time rounded border border-border bg-background/50 px-1.5 py-0.2 text-[10px] font-semibold text-accent">{m.course}</span>
                </div>
              </div>
              <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          )) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No hay competencias futuras registradas.</p>
          )}
        </div>
        <Button asChild variant="link" className="mt-2.5 self-start px-0 text-accent">
          <Link to="/meets">Ver calendario completo<ArrowUpRight /></Link>
        </Button>
      </section>
    </div>

    {/* Official Timing Scoreboard: Latest Results */}
    <section className="telemetry-panel overflow-hidden p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="time text-[10px] font-semibold uppercase tracking-[0.1em] text-accent">Pizarra Cronométrica</p>
          <h2 className="mt-0.5 text-xl font-bold text-foreground">Últimos resultados registrados</h2>
        </div>
        <Button asChild variant="link" className="px-0 text-accent">
          <Link to="/athletes">Explorar atletas<ArrowUpRight /></Link>
        </Button>
      </div>

      <div className="mt-4 divide-y divide-border/80 border-y border-border/80">
        {summary.latest.length ? summary.latest.map((r, idx) => (
          <Link key={r.id} to="/athletes/$id" params={{ id: r.athlete_id }} className="timing-row grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 px-2.5 py-3.5 sm:grid-cols-[auto_minmax(0,1.1fr)_minmax(0,1fr)_auto]">
            <span className="time flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-background/55 text-[11px] font-bold text-muted-foreground">
              {String(idx + 1).padStart(2, "0")}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{r.athletes?.first_name} {r.athletes?.last_name}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="time rounded bg-accent/12 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                  {r.events ? eventLabel(r.events.distance, r.events.stroke) : "—"}
                </span>
                <span className="time rounded border border-border px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  {r.course}
                </span>
              </div>
              <p className="mt-1 truncate text-[11px] text-muted-foreground sm:hidden">{r.meets?.name} · {r.meets?.start_date}</p>
            </div>
            <div className="hidden min-w-0 sm:block">
              <p className="truncate text-sm text-foreground/90">{r.meets?.name}</p>
              <p className="time mt-0.5 text-xs text-muted-foreground">{r.meets?.start_date}</p>
            </div>
            <p className="time shrink-0 rounded-md border border-accent/20 bg-background/60 px-2.5 py-1 text-base font-bold tracking-[-0.02em] text-foreground sm:text-lg">
              {formatTime(r.final_time_ms)}
            </p>
          </Link>
        )) : (
          <p className="py-10 text-center text-sm text-muted-foreground">Aún no hay marcas recientes para mostrar.</p>
        )}
      </div>
    </section>

    <Dialog open={exportOpen} onOpenChange={setExportOpen}>
      <DialogContent className="w-[calc(100%-2rem)] rounded-xl">
        <DialogHeader>
          <DialogTitle>Exportar SD3</DialogTitle>
          <DialogDescription>Competencia del club</DialogDescription>
        </DialogHeader>
        {data.meets.length ? (
          <>
            <Select value={selected} onValueChange={setSelected}>
              <SelectTrigger aria-label="Competencia a exportar"><SelectValue /></SelectTrigger>
              <SelectContent>{data.meets.map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
            </Select>
            {meet && <MeetExport name={meet.name} prepare={kind => kind === "sd3" ? exportMeet(meet) : exportPdf(meet, kind === 'results' ? 'results' : 'entries')} />}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Importa una competencia antes de exportar.</p>
        )}
      </DialogContent>
    </Dialog>
  </div>;
}
