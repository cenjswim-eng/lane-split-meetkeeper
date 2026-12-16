import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardList, Copy, Loader2, Sparkles, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ShareSummary } from "@/components/share-summary";
import { analyzeClub } from "@/lib/club-analysis.functions";
import { clubAnalysisDigest, clubAnalysisText, hasEnoughClubData, type ClubAnalysis, type ClubAnalysisRosterAthlete } from "@/lib/club-analysis";
import { attendanceSummary, localAttendanceDate } from "@/lib/attendance";
import { loadAttendance } from "@/lib/attendance-data";
import { dashboardSummary, type DashboardResult, type DashboardStandard } from "@/lib/dashboard-summary";
import type { ClubGeneralSummary } from "@/lib/hytek/clubSummary";

interface Props {
  summary: ClubGeneralSummary;
  athletes: readonly ClubAnalysisRosterAthlete[];
  results: DashboardResult[];
  standards: DashboardStandard[];
}

const ATTENDANCE_DAYS = 90;

function Areas({ title, icon, items }: { title: string; icon: React.ReactNode; items: ClubAnalysis["mejoras_resultados"] }) {
  if (!items.length) return null;
  return (
    <section className="space-y-3">
      <h4 className="flex items-center gap-2 text-base font-semibold">{icon}{title}</h4>
      <ul className="grid gap-3 lg:grid-cols-2">
        {items.map((item, i) => (
          <li key={i} className="min-w-0 rounded-lg border p-4">
            <p className="font-medium">{item.titulo}</p>
            <p className="mt-1 text-sm text-muted-foreground">{item.evidencia}</p>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
              {item.acciones.map((action, j) => <li key={j}>{action}</li>)}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ClubAiAnalysis({ summary, athletes, results, standards }: Props) {
  const analyze = useServerFn(analyzeClub);
  const [analysis, setAnalysis] = useState<ClubAnalysis | null>(null);
  const rosterIds = useMemo(() => new Set(athletes.map((a) => a.id)), [athletes]);
  const scopedResults = useMemo(() => results.filter((r) => rosterIds.has(r.athlete_id)), [results, rosterIds]);
  const hasData = athletes.some((a) => a.is_active) || scopedResults.length > 0;

  const run = useMutation({
    mutationFn: async () => {
      const today = localAttendanceDate();
      const start = new Date(`${today}T12:00:00Z`);
      start.setUTCDate(start.getUTCDate() - ATTENDANCE_DAYS);
      const from = start.toISOString().slice(0, 10);
      // Attendance is optional context: a failed read must not block the analysis.
      const rows = await loadAttendance(from, today).catch(() => []);
      const counted = attendanceSummary(rows.filter((row) => rosterIds.has(row.athlete_id)));
      const marks = dashboardSummary(scopedResults, standards);
      const digest = clubAnalysisDigest(summary, {
        roster: athletes,
        athleteIdsWithResults: new Set(scopedResults.map((r) => r.athlete_id)),
        standards: standards.length ? { bestMarks: marks.bestCount, qualifying: marks.qualifiedCount } : null,
        attendance: { from, to: today, total: counted.total, attended: counted.attended, absent: counted.absent, late: counted.late, excused: counted.excused },
        today,
      });
      if (!hasEnoughClubData(digest)) throw new Error("Aún no hay atletas ni resultados suficientes para analizar.");
      const response = await analyze({ data: digest });
      if (!response.ok) throw new Error(response.error);
      return response.analysis;
    },
    onSuccess: (value) => setAnalysis(value),
    onError: (error) => toast.error(error instanceof Error ? error.message : "No se pudo generar el análisis."),
  });

  const shareText = analysis ? clubAnalysisText(summary.scopeLabel, analysis) : "";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Sparkles className="size-5 shrink-0 text-primary" aria-hidden="true" />Análisis del club con IA</CardTitle>
        <CardDescription>
          Recibe un diagnóstico de qué mejorar y en qué trabajar, tanto en los resultados como en el funcionamiento del club, según el club y la competencia elegidos arriba.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Button className="h-11" onClick={() => run.mutate()} disabled={run.isPending || !hasData}>
            {run.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
            {run.isPending ? "Analizando el club…" : analysis ? "Generar de nuevo" : "Generar análisis con IA"}
          </Button>
          {analysis && (
            <>
              <Button variant="outline" className="h-11" onClick={() => navigator.clipboard.writeText(shareText).then(() => toast.success("Análisis copiado."), () => toast.error("No se pudo copiar."))}>
                <Copy aria-hidden="true" />Copiar
              </Button>
              <ShareSummary text={shareText} />
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {hasData
            ? "Solo se envían totales del club (cantidades, porcentajes y promedios por categoría y estilo); nunca nombres ni fechas de nacimiento. Cada análisis consume una pequeña cantidad de créditos de IA y no se guarda al salir de la página."
            : "Registra atletas o importa resultados para poder generar el análisis."}
        </p>
        {run.isPending && <p role="status" className="text-sm text-muted-foreground">Esto puede tardar hasta un minuto. No cierres la página.</p>}

        {analysis && (
          <div className="space-y-6 border-t pt-5" data-testid="club-ai-analysis-result">
            <p className="text-sm leading-relaxed">{analysis.resumen}</p>

            {analysis.fortalezas.length > 0 && (
              <section className="space-y-3">
                <h4 className="flex items-center gap-2 text-base font-semibold"><CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />Fortalezas</h4>
                <ul className="grid gap-3 lg:grid-cols-2">
                  {analysis.fortalezas.map((item, i) => (
                    <li key={i} className="min-w-0 rounded-lg border p-4">
                      <p className="font-medium">{item.titulo}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{item.detalle}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <Areas title="Resultados: en qué trabajar" icon={<TrendingUp className="size-4 shrink-0 text-primary" aria-hidden="true" />} items={analysis.mejoras_resultados} />
            <Areas title="Funcionamiento del club" icon={<ClipboardList className="size-4 shrink-0 text-primary" aria-hidden="true" />} items={analysis.mejoras_funcionamiento} />

            {analysis.plan.length > 0 && (
              <section className="space-y-3">
                <h4 className="flex items-center gap-2 text-base font-semibold"><CalendarClock className="size-4 shrink-0 text-primary" aria-hidden="true" />Plan de trabajo</h4>
                <ol className="space-y-2">
                  {analysis.plan.map((step, i) => (
                    <li key={i} className="grid gap-1 rounded-lg border p-3 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]">
                      <span className="font-medium">{step.plazo}</span>
                      <span>{step.accion}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {analysis.datos_faltantes.length > 0 && (
              <section className="space-y-2 rounded-lg border border-dashed p-4">
                <h4 className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle className="size-4 shrink-0" aria-hidden="true" />Datos que faltan para afinar el análisis</h4>
                <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                  {analysis.datos_faltantes.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </section>
            )}

            <p className="text-xs text-muted-foreground">Generado por IA a partir de los datos registrados. Es una orientación: revísalo con tu criterio técnico antes de aplicarlo.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
