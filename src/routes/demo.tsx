import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCheck,
  Clock,
  FileCheck2,
  FileText,
  LayoutDashboard,
  LockKeyhole,
  Medal,
  MessageCircle,
  Save,
  Search,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  Users,
  Waves,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SwimLaneLogo, SwimLaneMark } from "@/components/brand/SwimLaneLogo";
import {
  buildDemoAttendanceSeed,
  demoAthletes,
  demoMeets,
  demoRanking,
  demoSummary,
  demoSwims,
  DEMO_SEASON,
  type DemoAttendanceRecord,
  type DemoAttendanceStatus,
} from "@/lib/demo-data";
import { ageAtDec31, formatTime } from "@/lib/swim";
import { DemoEntryAssistant } from "@/components/demo-entry-assistant";
import { demoAchievements } from "@/lib/demo-achievements";
import { AchievementList } from "@/components/achievement-list";
import { publicHead } from "@/lib/public-seo";
import { DemoBrandedReport } from "@/components/demo-branded-report";
import { DemoHytekDryRunImporter, DemoMultiLaneStopwatch } from "@/components/demo-pool-tools";

export const Route = createFileRoute("/demo")({
  staticData: { sitemap: true },
  head: () =>
    publicHead(
      "/demo",
      "Demo interactiva — Swim Lane Coach",
      "Explora atletas, asistencia en piscina, competencias y reportes con datos de prueba sin iniciar sesión.",
      "website",
      false
    ),
  component: PublicDemo,
});

const views = [
  { id: "panel", label: "Inicio", icon: LayoutDashboard },
  { id: "athletes", label: "Atletas", icon: Users },
  { id: "attendance", label: "Asistencia", icon: CalendarCheck },
  { id: "stopwatch", label: "Cronómetro", icon: Timer },
  { id: "importer", label: "Importar Hy-Tek", icon: Upload },
  { id: "meets", label: "Tiempos", icon: CalendarDays },
  { id: "entries", label: "Inscripciones", icon: FileText },
  { id: "reports", label: "Reportes", icon: FileText },
  { id: "achievements", label: "Logros", icon: Medal },
] as const;

type View = (typeof views)[number]["id"];

const ATTENDANCE_LABELS: Record<DemoAttendanceStatus, string> = {
  present: "Presente",
  late: "Tarde",
  absent: "Ausente",
  excused: "Justif.",
};

const plansUrl = `https://wa.me/584128503939?text=${encodeURIComponent(
  "Hola, exploré la demo interactiva de Swim Lane Coach y quiero solicitar acceso para mi club.\nNombre: \nClub: \nPaís: "
)}`;

const tooltipStyle = {
  background: "var(--popover)",
  color: "var(--foreground)",
  borderColor: "var(--border)",
  borderRadius: 6,
};

function DataTable({ columns, children }: { columns: string[]; children: ReactNode }) {
  return (
    <div className="mt-4 hidden max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-xs md:block">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted">
          <tr>
            {columns.map((column) => (
              <th key={column} className="whitespace-nowrap border-b border-border px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/80">{children}</tbody>
      </table>
    </div>
  );
}

function Minimum({ remaining }: { remaining: number }) {
  return (
    <span className={`whitespace-nowrap text-xs ${remaining <= 0 ? "text-success" : "text-muted-foreground"}`}>
      {remaining <= 0
        ? `Hizo marca · ${(-remaining / 1000).toFixed(2)} s por debajo`
        : `Faltan ${(remaining / 1000).toFixed(2)} s`}
    </span>
  );
}

function Change({ value }: { value: number | null }) {
  return (
    <span className={`whitespace-nowrap text-xs ${value !== null && value < 0 ? "text-success" : "text-muted-foreground"}`}>
      {value === null
        ? "Sin referencia anterior"
        : value === 0
        ? "Sin cambio"
        : `${value < 0 ? "Mejoró" : "Empeoró"} ${(Math.abs(value) / 1000).toFixed(2)} s`}
    </span>
  );
}

function PublicDemo() {
  const [view, setView] = useState<View>("panel");
  const [search, setSearch] = useState("");
  const [selectedAthlete, setSelectedAthlete] = useState<string | null>(null);
  const [selectedMeet, setSelectedMeet] = useState(demoMeets.at(-1)?.id ?? "cierre");
  const [attendanceRows, setAttendanceRows] = useState<DemoAttendanceRecord[]>(() => buildDemoAttendanceSeed());
  const [deletedDemoIds, setDeletedDemoIds] = useState<string[]>([]);

  const summary = demoSummary();
  const ranking = useMemo(
    () => demoRanking().filter((r) => !deletedDemoIds.includes(r.athlete.id)),
    [deletedDemoIds]
  );
  const activeDemoAthletes = useMemo(
    () => demoAthletes.filter((a) => !deletedDemoIds.includes(a.id)),
    [deletedDemoIds]
  );
  const athlete = activeDemoAthletes.find((row) => row.id === selectedAthlete);
  const swims = athlete ? demoSwims(athlete) : [];
  const best = athlete ? ranking.find((row) => row.athlete.id === athlete.id)?.best : undefined;
  const meet = demoMeets.find((row) => row.id === selectedMeet);

  const visibleAthletes = activeDemoAthletes.filter((row) =>
    row.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .includes(search.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim())
  );

  const attendanceCounts = useMemo(() => {
    const counts = { present: 0, late: 0, absent: 0, excused: 0 };
    for (const r of attendanceRows) {
      if (!deletedDemoIds.includes(r.athleteId)) counts[r.status]++;
    }
    return counts;
  }, [attendanceRows, deletedDemoIds]);

  function openAthlete(id: string) {
    setSelectedAthlete(id);
    setView("athletes");
  }

  function selectView(next: View) {
    setView(next);
    setSelectedAthlete(null);
  }

  function updateDemoAttendance(athleteId: string, status: DemoAttendanceStatus) {
    setAttendanceRows((prev) =>
      prev.map((row) => (row.athleteId === athleteId ? { ...row, status } : row))
    );
    const ath = demoAthletes.find((a) => a.id === athleteId);
    toast.success(`${ath?.name ?? "Atleta"}: marcado ${ATTENDANCE_LABELS[status]} (simulado en Demo)`, {
      duration: 1500,
    });
  }

  function simulateSaveAttempt(actionLabel: string) {
    toast.info(`Simulación en Modo Demo: "${actionLabel}" solo se refleja localmente y no toca datos reales.`);
  }

  function handleDemoDeleteAthlete(athleteId: string, athleteName: string) {
    setDeletedDemoIds((prev) => [...prev, athleteId]);
    if (selectedAthlete === athleteId) setSelectedAthlete(null);
    toast.info(`"${athleteName}" ocultado temporalmente en esta sesión demo (sin cambios reales en BD).`);
  }

  function navigation(mobile = false) {
    const items = mobile
      ? views.filter((v) => ["panel", "athletes", "attendance", "stopwatch", "importer", "reports"].includes(v.id))
      : views;
    return items.map(({ id, label, icon: Icon }) => (
      <Button
        key={id}
        variant="ghost"
        aria-pressed={view === id}
        onClick={() => selectView(id)}
        className={
          mobile
            ? `touch-target-pool min-h-[50px] min-w-0 flex-col gap-1 px-1 text-[10px] active:scale-95 ${
                view === id ? "bg-secondary font-semibold text-accent" : "text-muted-foreground"
              }`
            : `h-10 w-full justify-start gap-3 px-3 text-xs ${
                view === id
                  ? "bg-primary font-semibold text-white hover:bg-[#0B63CE] hover:text-white"
                  : "text-[#E8F3FC]/80 hover:bg-white/10 hover:text-white"
              }`
        }
      >
        <Icon className="size-4.5 shrink-0" />
        <span className="truncate">{label}</span>
      </Button>
    ));
  }

  return (
    <div className="app-workspace min-h-screen overflow-x-hidden">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-[rgba(232,243,252,0.14)] bg-[#061A33] text-[#E8F3FC] lg:flex">
        <Link to="/" className="flex items-center border-b border-[rgba(232,243,252,0.14)] px-5 py-4 text-white no-underline">
          <SwimLaneLogo size={34} subtitle="Modo Demo" />
        </Link>
        <div className="mx-4 mt-4 rounded-lg border border-[rgba(232,243,252,0.14)] bg-white/5 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-semibold text-white">Club Horizonte</p>
            <span className="rounded bg-primary/30 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#0EA5E9]">DEMO</span>
          </div>
          <p className="mt-1 text-[11px] text-[#E8F3FC]/70">Club ficticio · Temporada {DEMO_SEASON}</p>
        </div>
        <nav aria-label="Paneles de la demo" className="space-y-1 px-3 py-5">
          {navigation()}
        </nav>
        <div className="mt-auto space-y-2.5 border-t border-[rgba(232,243,252,0.14)] p-4">
          <p className="flex items-center gap-2 text-[11px] text-[#E8F3FC]/70">
            <LockKeyhole className="size-3.5 shrink-0 text-[#0EA5E9]" />
            Simulación segura sin Supabase
          </p>
          <Button asChild className="h-auto w-full whitespace-normal py-2.5 text-xs">
            <Link to="/request-access">Solicitar acceso / Probar con mi club</Link>
          </Button>
          <Button asChild variant="outline" className="h-auto w-full whitespace-normal border-white/20 bg-transparent py-2 text-xs text-white hover:bg-white/10 hover:text-white">
            <a href={plansUrl} target="_blank" rel="noopener noreferrer">
              <MessageCircle />
              WhatsApp Soporte
            </a>
          </Button>
          <Button asChild variant="ghost" className="h-8 w-full justify-start text-xs text-[#E8F3FC]/75 hover:bg-white/10 hover:text-white">
            <Link to="/">
              <ArrowLeft />
              Volver al inicio
            </Link>
          </Button>
        </div>
      </aside>

      <div className="lg:ml-64">
        {/* Barra superior fija solicitada */}
        <header className="sticky top-0 z-30 border-b border-border bg-card/95 text-foreground backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <Link to="/" className="inline-flex shrink-0 lg:hidden" aria-label="Swim Lane Coach">
                <SwimLaneMark size={28} />
              </Link>
              <Sparkles className="hidden size-4 shrink-0 text-accent lg:block" />
              <span className="truncate text-xs font-semibold text-foreground sm:text-sm">
                Modo Demo interactivo — Datos de prueba
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button asChild size="sm" className="h-9 text-xs font-semibold">
                <Link to="/request-access">Solicitar acceso / Probar con mi club</Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="hidden h-9 text-xs sm:inline-flex">
                <Link to="/auth">
                  Iniciar sesión
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </div>
          </div>
        </header>

        <main className="workspace-content mx-auto max-w-7xl space-y-8 px-4 py-6 pb-28 sm:px-8 lg:pb-12">
          <header className="border-b pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium uppercase text-primary">
                Club Horizonte · {activeDemoAthletes.length} atletas · Temporada {DEMO_SEASON}
              </p>
              {deletedDemoIds.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDeletedDemoIds([]);
                    toast.success("Datos de demostración restaurados.");
                  }}
                >
                  Restaurar atletas demo
                </Button>
              )}
            </div>
            <h1 className="mt-2">
              {athlete
                ? athlete.name
                : view === "panel"
                ? "Panel del club"
                : view === "athletes"
                ? "Atletas del club"
                : view === "attendance"
                ? "Asistencia en piscina (Demo)"
                : view === "stopwatch"
                ? "Cronómetro multi-carril (Demo)"
                : view === "importer"
                ? "Importador Hy-Tek .HY3 / .ZIP (Demo)"
                : view === "meets"
                ? "Competencias y tiempos"
                : view === "entries"
                ? "Inscripciones del club"
                : view === "achievements"
                ? "Logros del club"
                : "Reportes y ranking"}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {athlete
                ? `100 m Libre · Piscina de 50 m · ${ageAtDec31(athlete.birth, DEMO_SEASON)} años al 31 de diciembre`
                : "Prueba filtros, gráficas, asistencia táctil y reportes PDF en memoria sin afectar datos reales."}
            </p>
          </header>

          {view === "entries" && <DemoEntryAssistant />}
          {view === "reports" && <DemoBrandedReport />}
          {view === "stopwatch" && <DemoMultiLaneStopwatch />}
          {view === "importer" && <DemoHytekDryRunImporter />}
          {view === "achievements" && (
            <section className="space-y-4">
              <h2>Logros del club · Ejemplo</h2>
              <AchievementList rows={demoAchievements()} filters readOnly />
            </section>
          )}

          {view === "panel" && (
            <>
              <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
                {[
                  { label: "Total de atletas", value: activeDemoAthletes.length, icon: Users },
                  { label: "Competencias importadas", value: summary.meets, icon: CalendarDays },
                  { label: "Mejores marcas recientes", value: ranking.length, icon: Timer },
                  { label: "Mínimas alcanzadas", value: summary.qualified, icon: Medal },
                ].map(({ label, value, icon: Icon }) => (
                  <div key={label} className="rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
                    <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-accent">
                      <Icon className="size-4.5" />
                    </span>
                    <p className="time mt-4 text-3xl font-bold text-foreground">{value}</p>
                    <h2 className="mt-1 !text-sm font-semibold text-foreground">{label}</h2>
                    <p className="mt-1.5 text-xs text-muted-foreground">Dataset en memoria · temporada {DEMO_SEASON}</p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 border-y py-4">
                <Button className="min-h-[44px]" onClick={() => selectView("athletes")}>
                  <Users />
                  Ver atletas
                </Button>
                <Button className="min-h-[44px]" variant="outline" onClick={() => selectView("attendance")}>
                  <CalendarCheck />
                  Tomar asistencia
                </Button>
                <Button className="min-h-[44px]" variant="outline" onClick={() => selectView("stopwatch")}>
                  <Timer />
                  Cronómetro multi-carril
                </Button>
                <Button className="min-h-[44px]" variant="outline" onClick={() => selectView("importer")}>
                  <Upload />
                  Importar .HY3 / .ZIP
                </Button>
                <Button className="min-h-[44px]" variant="outline" onClick={() => selectView("reports")}>
                  <FileText />
                  Vista previa PDF
                </Button>
                <Button className="min-h-[44px]" variant="outline" onClick={() => selectView("meets")}>
                  <CalendarDays />
                  Competencias
                </Button>
              </div>

              <section className="space-y-4">
                <h2>Logros recientes</h2>
                <AchievementList rows={demoAchievements()} limit={4} readOnly />
                <Button variant="link" onClick={() => selectView("achievements")}>
                  Todos los logros
                </Button>
              </section>

              <div className="grid gap-8 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <section className="min-w-0">
                  <h2>Resultados recientes del club</h2>
                  <p className="mt-1 text-xs text-muted-foreground">{summary.swims} nados individuales · Piscina de 50 m</p>
                  <div className="mt-5 h-64 w-full" role="img" aria-label="Resultados de ejemplo del club">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={demoMeets.map((row) => ({
                          month: new Date(`${row.date}T12:00:00`).toLocaleDateString("es", { month: "short" }),
                          swims: activeDemoAthletes.length,
                        }))}
                      >
                        <CartesianGrid stroke="var(--border)" vertical={false} strokeDasharray="3 5" />
                        <XAxis dataKey="month" stroke="var(--muted-foreground)" />
                        <YAxis allowDecimals={false} stroke="var(--muted-foreground)" width={28} />
                        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)" }} />
                        <Bar dataKey="swims" name="Resultados" fill="var(--primary)" maxBarSize={40} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>
                <section>
                  <h2>Próximas competencias</h2>
                  <div className="mt-5 border-y py-5">
                    <p className="text-xs text-accent">12 DIC {DEMO_SEASON} · PISCINA DE 50 M</p>
                    <h3 className="mt-2 text-lg font-semibold">Encuentro de cierre Demo</h3>
                    <p className="mt-2 text-sm text-muted-foreground">Centro Acuático de Ejemplo</p>
                  </div>
                  <Button variant="link" className="mt-2 px-0" onClick={() => selectView("meets")}>
                    Ver competencias cargadas
                    <ArrowRight />
                  </Button>
                </section>
              </div>
            </>
          )}

          {view === "attendance" && (
            <section className="space-y-4 pb-20 lg:pb-0">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ["Presentes", attendanceCounts.present],
                  ["Tarde", attendanceCounts.late],
                  ["Ausentes", attendanceCounts.absent],
                  ["Justificados", attendanceCounts.excused],
                ].map(([label, n]) => (
                  <div key={label} className="rounded-xl border border-border bg-card p-3.5 shadow-xs">
                    <p className="text-xs font-medium text-muted-foreground">{label}</p>
                    <p className="time mt-1 text-2xl font-bold text-foreground">{n}</p>
                  </div>
                ))}
              </div>

              {/* Encabezado sticky móvil con contador tabular y acción rápida */}
              <div className="sticky top-12 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/95 p-3 shadow-xs backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
                <div className="flex items-center gap-3">
                  <span className="time text-lg font-bold text-foreground">
                    {attendanceCounts.present + attendanceCounts.late} / {activeDemoAthletes.length}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">asistieron (Demo)</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    className="touch-target-pool min-h-[48px] font-semibold active:scale-95"
                    onClick={() => {
                      setAttendanceRows((prev) => prev.map((row) => ({ ...row, status: "present" })));
                      toast.success("Todos marcados como Presentes (simulado en Demo)");
                    }}
                  >
                    <CheckCheck className="size-4 text-accent" />
                    Todos presentes
                  </Button>
                  <Button
                    className="hidden min-h-[48px] lg:inline-flex"
                    onClick={() => simulateSaveAttempt("Guardar asistencia de prueba")}
                  >
                    <Save className="size-4" />
                    Guardar asistencia (Simulado)
                  </Button>
                </div>
              </div>

              <div className="space-y-3">
                {activeDemoAthletes.map((a) => {
                  const rec = attendanceRows.find((r) => r.athleteId === a.id);
                  const currentStatus = rec?.status ?? "present";
                  const demoBtns = [
                    { st: "present" as const, short: "Pres.", full: "Presente", icon: Check, activeCls: "border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700" },
                    { st: "late" as const, short: "Tarde", full: "Tarde", icon: Clock, activeCls: "border-amber-600 bg-amber-500 text-foreground hover:bg-amber-600" },
                    { st: "absent" as const, short: "Aus.", full: "Ausente", icon: X, activeCls: "border-red-700 bg-red-600 text-white hover:bg-red-700" },
                    { st: "excused" as const, short: "Just.", full: "Justif.", icon: FileCheck2, activeCls: "border-[#0057FF] bg-primary text-white hover:bg-[#0B63CE]" },
                  ];
                  return (
                    <div
                      key={a.id}
                      className="space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-xs md:flex md:items-center md:justify-between md:space-y-0"
                    >
                      <div>
                        <p className="text-base font-bold text-foreground">{a.name}</p>
                        <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                          Estado actual: {ATTENDANCE_LABELS[currentStatus]}
                          {rec?.notes ? ` · ${rec.notes}` : ""}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {demoBtns.map(({ st, short, full, icon: Icon, activeCls }) => {
                          const active = currentStatus === st;
                          return (
                            <Button
                              key={st}
                              type="button"
                              variant={active ? "default" : "outline"}
                              onClick={() => updateDemoAttendance(a.id, st)}
                              className={`touch-target-pool min-h-[52px] min-w-[48px] px-2.5 text-xs font-bold transition-transform active:scale-95 ${
                                active ? activeCls : "border-input bg-muted text-foreground hover:bg-secondary"
                              }`}
                            >
                              <Icon className="size-4 shrink-0" />
                              <span className="sm:hidden">{short}</span>
                              <span className="hidden sm:inline">{full}</span>
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Barra inferior fija móvil en /demo */}
              <div className="sticky bottom-[calc(4.4rem+env(safe-area-inset-bottom))] z-20 rounded-xl border border-border bg-card/95 p-2.5 shadow-md backdrop-blur lg:hidden">
                <Button
                  className="touch-target-pool min-h-[52px] w-full bg-[#061A33] text-sm font-bold text-white hover:bg-[#0B2A52] active:scale-95"
                  onClick={() => simulateSaveAttempt("Guardar asistencia de prueba")}
                >
                  <Save className="size-4" />
                  Guardar lista (Modo Demo)
                </Button>
              </div>
            </section>
          )}

          {view === "athletes" && !athlete && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative w-full max-w-sm">
                  <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
                  <Input
                    aria-label="Buscar atleta en la demo"
                    placeholder="Buscar atleta por nombre"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    className="min-h-[44px] pl-9"
                  />
                </div>
                <Button variant="outline" className="min-h-[44px]" onClick={() => simulateSaveAttempt("Crear nuevo atleta")}>
                  + Nuevo atleta (Demo)
                </Button>
              </div>

              {/* Tarjetas apilables para móvil (360-430px) */}
              <div className="grid gap-2.5 md:hidden">
                {visibleAthletes.map((row) => {
                  const result = ranking.find((item) => item.athlete.id === row.id)?.best;
                  return (
                    <div key={row.id} className="rounded-xl border bg-card p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-foreground">{row.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {ageAtDec31(row.birth, DEMO_SEASON)} años · Mejor 100 Libre: {formatTime(result?.time)}
                          </p>
                        </div>
                        <Badge variant="secondary" className="font-mono text-xs">
                          {result?.points ?? 0} AQUA
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <Button size="sm" variant="outline" className="min-h-[44px] flex-1" onClick={() => openAthlete(row.id)}>
                          Ver evolución y gráfica
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="min-h-[44px] min-w-[44px] text-destructive"
                          aria-label={`Simular borrado de ${row.name}`}
                          onClick={() => handleDemoDeleteAthlete(row.id, row.name)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <DataTable columns={["Atleta", "Edad (31 dic)", "Mejor 100 Libre", "AQUA", "Acciones"]}>
                {visibleAthletes.map((row) => {
                  const result = ranking.find((item) => item.athlete.id === row.id)?.best;
                  return (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold">{row.name}</td>
                      <td className="px-4 py-3">{ageAtDec31(row.birth, DEMO_SEASON)}</td>
                      <td className="time px-4 py-3">{formatTime(result?.time)}</td>
                      <td className="time px-4 py-3 text-primary">{result?.points}</td>
                      <td className="px-4 py-3 flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={() => openAthlete(row.id)}>
                          Ver ficha
                          <ArrowRight />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive"
                          title="Simular eliminar en demo"
                          onClick={() => handleDemoDeleteAthlete(row.id, row.name)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </DataTable>
              {visibleAthletes.length === 0 && (
                <p className="py-6 text-sm text-muted-foreground">No hay atletas de ejemplo con ese nombre.</p>
              )}
            </section>
          )}

          {view === "athletes" && athlete && (
            <>
              <Button variant="outline" className="min-h-[44px]" onClick={() => setSelectedAthlete(null)}>
                <ArrowLeft />
                Todos los atletas
              </Button>
              <div className="grid gap-4 sm:grid-cols-3">
                {[
                  { label: "Mejor marca · 100 m Libre", value: formatTime(best?.time) },
                  { label: "Mejor puntuación AQUA", value: best?.points },
                  { label: "Mínima ilustrativa · 50 m", value: formatTime(best?.minimum) },
                ].map((row) => (
                  <div key={row.label} className="rounded-lg border bg-card p-5">
                    <p className="text-xs text-muted-foreground">{row.label}</p>
                    <p className="time mt-3 text-2xl font-semibold text-primary">{row.value}</p>
                  </div>
                ))}
              </div>
              <section>
                <h2>Evolución · 100 m Libre</h2>
                <p className="mt-1 text-xs text-muted-foreground">Tiempo en segundos · Menos es mejor · Piscina de 50 m</p>
                <div className="mt-4 h-64" role="img" aria-label={`Evolución de tiempos ficticios de ${athlete.name}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={swims.map((row) => ({ date: row.meet.date, seconds: row.time / 1000 }))} margin={{ top: 12, left: 0, right: 15, bottom: 5 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 5" />
                      <XAxis dataKey="date" stroke="var(--muted-foreground)" fontSize={11} />
                      <YAxis domain={["dataMin - 1", "dataMax + 1"]} width={38} stroke="var(--muted-foreground)" />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Line dataKey="seconds" name="Tiempo (s)" stroke="var(--primary)" strokeWidth={3} dot={{ r: 5, fill: "var(--primary)" }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </section>
              <section className="space-y-3">
                <h2>Reporte individual</h2>
                <div className="grid gap-2 md:hidden">
                  {[...swims].sort((a, b) => a.time - b.time).map((row) => (
                    <div key={row.meet.id} className="rounded-lg border bg-card p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{row.meet.name}</span>
                        <span className="font-mono font-bold text-primary">{formatTime(row.time)}</span>
                      </div>
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span>{row.meet.date}</span>
                        <span>AQUA {row.points}</span>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <Change value={row.change} />
                        <Minimum remaining={row.remaining} />
                      </div>
                    </div>
                  ))}
                </div>
                <DataTable columns={["Competencia", "Fecha", "Tiempo", "Variación", "AQUA", "Mínima", "Diferencia con mínima"]}>
                  {[...swims].sort((a, b) => a.time - b.time).map((row) => (
                    <tr key={row.meet.id}>
                      <td className="whitespace-nowrap px-4 py-4">{row.meet.name}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">{row.meet.date}</td>
                      <td className="time px-4 py-4 font-semibold">{formatTime(row.time)}</td>
                      <td className="px-4 py-4"><Change value={row.change} /></td>
                      <td className="time px-4 py-4 text-primary">{row.points}</td>
                      <td className="time px-4 py-4">{formatTime(row.minimum)}</td>
                      <td className="px-4 py-4"><Minimum remaining={row.remaining} /></td>
                    </tr>
                  ))}
                </DataTable>
              </section>
            </>
          )}

          {view === "meets" && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                {demoMeets.map((row) => (
                  <Button
                    key={row.id}
                    variant="outline"
                    aria-pressed={selectedMeet === row.id}
                    className={`h-auto flex-col items-start whitespace-normal p-4 text-left ${
                      selectedMeet === row.id ? "border-primary bg-secondary" : ""
                    }`}
                    onClick={() => setSelectedMeet(row.id)}
                  >
                    <CalendarDays className="mb-2 text-primary" />
                    <span className="font-semibold">{row.name}</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {row.date} · 50 m · {activeDemoAthletes.length} resultados
                    </span>
                  </Button>
                ))}
              </div>
              <section className="space-y-3">
                <h2>{meet?.name}</h2>
                <p className="text-sm text-muted-foreground">{meet?.location} · 100 m Libre · Resultados de ejemplo</p>
                <div className="grid gap-2 md:hidden">
                  {activeDemoAthletes.map((row) => {
                    const swim = demoSwims(row).find((result) => result.meet.id === selectedMeet);
                    return swim ? (
                      <div key={row.id} className="flex items-center justify-between gap-2 rounded-lg border bg-card p-3 text-xs">
                        <div>
                          <p className="font-semibold">{row.name}</p>
                          <Minimum remaining={swim.remaining} />
                        </div>
                        <div className="text-right">
                          <p className="font-mono font-bold text-sm">{formatTime(swim.time)}</p>
                          <p className="text-primary">{swim.points} pts</p>
                        </div>
                      </div>
                    ) : null;
                  })}
                </div>
                <DataTable columns={["Atleta", "Tiempo oficial", "AQUA", "Mínima ilustrativa", "Ficha"]}>
                  {activeDemoAthletes.map((row) => {
                    const swim = demoSwims(row).find((result) => result.meet.id === selectedMeet);
                    return swim ? (
                      <tr key={row.id}>
                        <td className="whitespace-nowrap px-4 py-3">{row.name}</td>
                        <td className="time px-4 py-3">{formatTime(swim.time)}</td>
                        <td className="time px-4 py-3 text-primary">{swim.points}</td>
                        <td className="px-4 py-3"><Minimum remaining={swim.remaining} /></td>
                        <td className="px-4 py-3">
                          <Button size="sm" variant="ghost" onClick={() => openAthlete(row.id)}>
                            <ArrowRight />
                          </Button>
                        </td>
                      </tr>
                    ) : null;
                  })}
                </DataTable>
              </section>
            </>
          )}

          {view === "reports" && (
            <section className="space-y-3">
              <h2>Ranking interno por puntos AQUA</h2>
              <p className="text-sm text-muted-foreground">
                Mejor puntuación individual por atleta · Datos de prueba
              </p>
              <div className="grid gap-2 md:hidden">
                {ranking.map(({ athlete: row, best: result }, index) => (
                  <div key={row.id} className="flex items-center justify-between gap-2 rounded-lg border bg-card p-3 text-xs">
                    <div>
                      <p className="font-semibold">#{index + 1} · {row.name}</p>
                      <p className="text-muted-foreground">100 m Libre · {formatTime(result.time)}</p>
                    </div>
                    <Button size="sm" variant="outline" className="min-h-[44px]" onClick={() => openAthlete(row.id)}>
                      {result.points} AQUA
                    </Button>
                  </div>
                ))}
              </div>
              <DataTable columns={["Puesto", "Atleta", "Prueba / piscina", "Mejor tiempo", "AQUA", "Reporte individual"]}>
                {ranking.map(({ athlete: row, best: result }, index) => (
                  <tr key={row.id}>
                    <td className="time px-4 py-4 text-accent">{index + 1}</td>
                    <td className="whitespace-nowrap px-4 py-4 font-semibold">{row.name}</td>
                    <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">100 m Libre · 50 m</td>
                    <td className="time px-4 py-4">{formatTime(result.time)}</td>
                    <td className="time px-4 py-4 font-semibold text-primary">{result.points}</td>
                    <td className="px-4 py-4">
                      <Button size="sm" variant="outline" onClick={() => openAthlete(row.id)}>
                        Ver reporte
                        <ArrowRight />
                      </Button>
                    </td>
                  </tr>
                ))}
              </DataTable>
            </section>
          )}

          <footer className="flex flex-wrap items-center justify-between gap-4 border-t pt-6">
            <p className="text-xs text-muted-foreground">Compatible con Meet Manager y Team Manager</p>
            <Button asChild variant="outline">
              <Link to="/request-access">Solicitar acceso / Probar con mi club</Link>
            </Button>
          </footer>
        </main>
      </div>

      <nav aria-label="Paneles de la demo en móvil" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-border bg-card/95 px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur lg:hidden">
        {navigation(true)}
      </nav>
    </div>
  );
}
