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
  return <div className="space-y-8">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="time text-[11px] font-semibold uppercase tracking-[0.08em] text-accent">Resumen del entrenador</p>
        <h1 className="mt-1 text-3xl font-bold tracking-[-0.02em] text-foreground sm:text-4xl">Panel del club</h1>
        <p className="mt-1.5 text-sm capitalize text-muted-foreground">{dateLabel}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild className="h-10"><Link to="/import"><Upload />Importar archivos</Link></Button>
      </div>
    </header>
    <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
      {[
        { label: "Total de atletas", value: data.athletes, detail: "Registro deportivo", icon: Users, badgeCls: "bg-secondary text-accent", valueCls: "text-foreground" },
        { label: "Competencias importadas", value: data.meets.length, detail: "Sin duplicar reimportaciones", icon: CalendarDays, badgeCls: "bg-secondary text-accent", valueCls: "text-foreground" },
        { label: "Mejores marcas recientes", value: summary.bestCount, detail: "Por atleta, prueba y piscina · 9 meses", icon: Timer, badgeCls: "bg-secondary text-accent", valueCls: "text-accent" },
        { label: "Mínimas alcanzadas", value: summary.qualifiedCount, detail: data.standards.length ? "Marcas que cumplen una mínima · 9 meses" : "Sin mínimas configuradas", icon: Medal, badgeCls: "bg-emerald-500/15 text-emerald-400", valueCls: "text-emerald-400" },
      ].map(({ label, value, detail, icon: Icon, badgeCls, valueCls }) => <div key={label} className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5"><div className="flex items-center justify-between gap-2"><span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${badgeCls}`}><Icon className="size-4.5" /></span><span className="time text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">CLUB</span></div><p className={`time mt-4 text-3xl font-bold ${valueCls}`}>{value}</p><h2 className="mt-1 font-sans text-sm font-semibold leading-snug text-foreground">{label}</h2><p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{detail}</p></div>)}
    </div>
    <section aria-label="Operaciones rápidas" className="flex flex-wrap items-center gap-2 border-y border-border py-3.5">
      <NewAthlete />
      <Button variant="outline" className="h-10" onClick={() => setExportOpen(true)}><Download />Exportar SD3</Button>
      <ShareSummary text={`Swim Lane Coach\nResumen del club · ${today}\nAtletas: ${data.athletes}\nCompetencias: ${data.meets.length}\nMejores marcas vigentes: ${summary.bestCount}\nMínimas alcanzadas: ${summary.qualifiedCount}\nResultados de los últimos 9 meses: ${summary.recent.length}`} />
    </section>
    <EcosystemGuide />
    <DashboardAttention/>
    <RecentAchievements/>
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <section className="min-w-0 rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6"><div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3"><div className="min-w-0"><h2 className="text-xl font-semibold text-foreground">Resultados recientes del club</h2><p className="mt-1 text-xs text-muted-foreground">Nados individuales por mes · últimos 9 meses</p></div><span className="time rounded-md bg-secondary px-2.5 py-1 text-sm font-semibold text-accent">{summary.recent.length}</span></div>
        {summary.recent.length ? <><div className="mt-5 flex flex-wrap gap-4 text-xs text-muted-foreground"><span className="flex items-center gap-2"><span className="size-2.5 rounded-xs bg-[#3B82F6]" />Resultados</span><span className="flex items-center gap-2"><span className="size-2.5 rounded-xs bg-[#38BDF8]" />Mejores marcas vigentes</span></div><div className="mt-3 h-64 w-full" role="img" aria-label="Gráfico mensual de resultados y mejores marcas del club"><ResponsiveContainer width="100%" height="100%"><BarChart data={summary.months} margin={{ top: 10, right: 0, left: -25, bottom: 0 }}><CartesianGrid stroke="rgba(148,163,184,0.18)" vertical={false} strokeDasharray="3 5" /><XAxis dataKey="label" tickLine={false} axisLine={false} stroke="#94A3B8" fontSize={11} interval="preserveStartEnd" /><YAxis allowDecimals={false} tickLine={false} axisLine={false} stroke="#94A3B8" fontSize={11} /><Tooltip contentStyle={{ background: "#132B47", borderColor: "rgba(148,163,184,0.28)", borderRadius: 8, color: "#F1F5F9" }} cursor={{ fill: "rgba(56, 189, 248, 0.12)" }} labelFormatter={(_, payload) => payload[0]?.payload.month ?? ""} /><Bar dataKey="swims" name="Resultados" fill="#3B82F6" radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} /><Bar dataKey="bests" name="Mejores marcas" fill="#38BDF8" radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} /></BarChart></ResponsiveContainer></div></> : <div className="mt-5 flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 text-center"><Timer className="mb-3 size-8 text-accent" /><p className="text-sm text-muted-foreground">Sin resultados en los últimos nueve meses.</p><Button variant="link" asChild><Link to="/import">Importar resultados<ArrowUpRight /></Link></Button></div>}
      </section>
      <section className="min-w-0 rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6"><div className="flex items-center gap-2"><span className="flex size-8 items-center justify-center rounded-lg bg-secondary text-accent"><CalendarClock className="size-4" /></span><h2 className="text-xl font-semibold text-foreground">Próximas competencias</h2></div><div className="mt-4 divide-y divide-border border-y border-border">{upcoming.length ? upcoming.map(m => <Link key={m.id} to="/meets" className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 py-3.5 transition-colors hover:bg-secondary/60"><div className="rounded-md bg-secondary py-1.5 text-center"><span className="time text-lg font-bold text-accent">{m.start_date?.slice(8)}</span><p className="text-[10px] font-semibold uppercase text-muted-foreground">{new Date(`${m.start_date}T12:00:00Z`).toLocaleDateString("es", { month: "short", timeZone: "UTC" })}</p></div><div className="min-w-0"><p className="break-words text-sm font-semibold text-foreground">{m.name}</p><p className="mt-0.5 break-words text-xs text-muted-foreground">{m.location || "Sede por confirmar"} · {m.course}</p></div><ArrowUpRight className="size-4 shrink-0 text-muted-foreground" /></Link>) : <p className="py-8 text-sm text-muted-foreground">No hay competencias futuras registradas.</p>}</div><Button asChild variant="link" className="mt-2 px-0"><Link to="/meets">Todas las competencias<ArrowUpRight /></Link></Button></section>
    </div>
    <section className="rounded-xl border border-border bg-card p-5 shadow-xs sm:p-6"><div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><h2 className="text-xl font-semibold text-foreground">Últimos resultados</h2><Button asChild variant="link" className="px-0"><Link to="/athletes">Atletas<ArrowUpRight /></Link></Button></div><div className="mt-3 divide-y divide-border border-y border-border">{summary.latest.length ? summary.latest.map(r => <Link key={r.id} to="/athletes/$id" params={{ id: r.athlete_id }} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-2 py-3.5 transition-colors hover:bg-secondary/60 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"><div className="min-w-0"><p className="break-words text-sm font-semibold text-foreground">{r.athletes?.first_name} {r.athletes?.last_name}</p><p className="mt-1 text-xs font-medium text-accent">{r.events ? eventLabel(r.events.distance, r.events.stroke) : "—"} · {r.course}</p><p className="mt-1 break-words text-xs text-muted-foreground sm:hidden">{r.meets?.name} · {r.meets?.start_date}</p></div><div className="hidden min-w-0 sm:block"><p className="break-words text-sm text-foreground">{r.meets?.name}</p><p className="time mt-0.5 text-xs text-muted-foreground">{r.meets?.start_date}</p></div><p className="time shrink-0 text-lg font-bold text-foreground">{formatTime(r.final_time_ms)}</p></Link>) : <p className="py-8 text-sm text-muted-foreground">Aún no hay marcas recientes para mostrar.</p>}</div></section>
    <Dialog open={exportOpen} onOpenChange={setExportOpen}><DialogContent className="w-[calc(100%-2rem)] rounded-xl"><DialogHeader><DialogTitle>Exportar SD3</DialogTitle><DialogDescription>Competencia del club</DialogDescription></DialogHeader>{data.meets.length ? <><Select value={selected} onValueChange={setSelected}><SelectTrigger aria-label="Competencia a exportar"><SelectValue /></SelectTrigger><SelectContent>{data.meets.map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent></Select>{meet && <MeetExport name={meet.name} prepare={kind => kind === "sd3" ? exportMeet(meet) : exportPdf(meet, kind === 'results' ? 'results' : 'entries')} />}</> : <p className="text-sm text-muted-foreground">Importa una competencia antes de exportar.</p>}</DialogContent></Dialog>
  </div>;
}
