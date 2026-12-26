import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  Building2,
  Copy,
  FileSpreadsheet,
  FileText,
  Flame,
  Medal,
  Search,
  Timer,
  TrendingUp,
  Trophy,
  Users,
  Waves,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { downloadFile } from "@/lib/file-delivery";
import { clubSummaryPdf, clubSummaryWorkbookFile } from "@/lib/coach-reports";
import { formatClubSummaryText, type ClubGeneralSummary } from "@/lib/hytek/clubSummary";

interface ClubResultsSummaryPanelProps {
  summary: ClubGeneralSummary;
  compact?: boolean;
  title?: string;
}

export function ClubResultsSummaryPanel({
  summary,
  compact = false,
  title = "Resumen General del Club",
}: ClubResultsSummaryPanelProps) {
  const [athleteQuery, setAthleteQuery] = useState("");
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  const filteredAthletes = useMemo(() => {
    const q = athleteQuery.trim().toLowerCase();
    if (!q) return summary.athletes;
    return summary.athletes.filter(
      (a) =>
        a.athleteName.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        (a.bestEvent || "").toLowerCase().includes(q)
    );
  }, [summary.athletes, athleteQuery]);

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(formatClubSummaryText(summary));
      toast.success("Resumen completo del club copiado al portapapeles.");
    } catch {
      toast.error("No se pudo copiar automáticamente.");
    }
  };

  const handleExportExcel = async () => {
    setIsExportingExcel(true);
    try {
      const file = await clubSummaryWorkbookFile(summary);
      downloadFile(file);
      toast.success("Resumen general del club exportado a Excel.");
    } catch (e: any) {
      toast.error(e?.message || "No se pudo generar el archivo Excel.");
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportPdf = () => {
    try {
      const file = clubSummaryPdf(summary);
      downloadFile(file);
      toast.success("Resumen general del club exportado a PDF.");
    } catch (e: any) {
      toast.error(e?.message || "No se pudo generar el PDF.");
    }
  };

  const savedSeconds = (summary.improvements.totalSavedMs / 1000).toFixed(2);

  return (
    <Card className="border-primary/25 shadow-sm">
      <CardHeader className="pb-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-lg font-bold flex flex-wrap items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              <span>{title}</span>
              <Badge variant="secondary" className="font-mono text-xs text-primary">
                {summary.clubCode}
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              {summary.clubName}
              {summary.associationName ? ` · ${summary.associationName}` : ""}
              {summary.stateName ? ` (${summary.stateName})` : ""}
              {summary.meetNames.length > 0 ? ` · ${summary.meetNames.length} torneo(s)` : ""}
              {summary.courses.length > 0 ? ` · Piscina: ${summary.courses.join(", ")}` : ""}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyText}
              className="h-8 text-xs gap-1.5"
            >
              <Copy className="h-3.5 w-3.5" />
              Copiar Resumen
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportExcel}
              disabled={isExportingExcel}
              className="h-8 text-xs gap-1.5 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportPdf}
              className="h-8 text-xs gap-1.5"
            >
              <FileText className="h-3.5 w-3.5" />
              PDF
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* 1. KPIs Generales del Club */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Atletas del Club</span>
              <Users className="h-3.5 w-3.5 text-primary" />
            </div>
            <p className="mt-1 font-mono text-2xl font-bold">{summary.totals.athletes}</p>
            <p className="text-[11px] text-muted-foreground">
              {summary.totals.femaleAthletes} F · {summary.totals.maleAthletes} M
            </p>
          </div>

          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Marcas Extraídas</span>
              <Waves className="h-3.5 w-3.5 text-sky-500" />
            </div>
            <p className="mt-1 font-mono text-2xl font-bold text-primary">{summary.totals.validResults}</p>
            <p className="text-[11px] text-muted-foreground">
              de {summary.totals.results} · {summary.totals.dqResults} DQ · {summary.totals.ntResults} NT
            </p>
          </div>

          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Mejora vs Sembrado</span>
              <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
            </div>
            <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {summary.improvements.improvementRatePct}%
            </p>
            <p className="text-[11px] text-muted-foreground">
              {summary.improvements.improvedCount}/{summary.improvements.comparableWithSeed} (-{savedSeconds}s)
            </p>
          </div>

          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Medallero</span>
              <Medal className="h-3.5 w-3.5 text-amber-500" />
            </div>
            <p className="mt-1 font-mono text-lg font-bold">
              🥇{summary.medalsAndPoints.gold} 🥈{summary.medalsAndPoints.silver} 🥉{summary.medalsAndPoints.bronze}
            </p>
            <p className="text-[11px] text-muted-foreground">Top 8: {summary.medalsAndPoints.top8} puestos</p>
          </div>

          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Puntos AQUA</span>
              <Trophy className="h-3.5 w-3.5 text-amber-500" />
            </div>
            <p className="mt-1 font-mono text-2xl font-bold text-primary">
              {summary.medalsAndPoints.peakAqua?.points ?? 0}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Prom: {summary.medalsAndPoints.avgAquaPoints} pts
            </p>
          </div>

          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Parciales / Repr.</span>
              <Timer className="h-3.5 w-3.5 text-indigo-500" />
            </div>
            <p className="mt-1 font-mono text-2xl font-bold">{summary.totals.resultsWithSplits}</p>
            <p className="text-[11px] text-muted-foreground">
              C:{summary.representationCounts.club} A:{summary.representationCounts.asociacion} E:{summary.representationCounts.estado}
            </p>
          </div>
        </div>

        {/* 2. Destacados del Club */}
        {(summary.medalsAndPoints.peakAqua || summary.improvements.bestImprovement) && (
          <div className="grid gap-3 md:grid-cols-2">
            {summary.medalsAndPoints.peakAqua && (
              <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                <Award className="h-5 w-5 shrink-0 text-amber-500 mt-0.5" />
                <div>
                  <p className="font-semibold text-foreground">
                    Mejor Marca Técnica (AQUA: {summary.medalsAndPoints.peakAqua.points} pts)
                  </p>
                  <p className="text-muted-foreground mt-0.5">
                    <strong>{summary.medalsAndPoints.peakAqua.athleteName}</strong> ·{" "}
                    {summary.medalsAndPoints.peakAqua.eventLabel} ({summary.medalsAndPoints.peakAqua.course}) —{" "}
                    <span className="font-mono font-semibold text-foreground">
                      {summary.medalsAndPoints.peakAqua.timeFormatted}
                    </span>
                  </p>
                </div>
              </div>
            )}

            {summary.improvements.bestImprovement && (
              <div className="flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
                <Flame className="h-5 w-5 shrink-0 text-emerald-500 mt-0.5" />
                <div>
                  <p className="font-semibold text-foreground">
                    Mayor Progreso vs Tiempo Sembrado (-
                    {(summary.improvements.bestImprovement.savedMs / 1000).toFixed(2)}s)
                  </p>
                  <p className="text-muted-foreground mt-0.5">
                    <strong>{summary.improvements.bestImprovement.athleteName}</strong> ·{" "}
                    {summary.improvements.bestImprovement.eventLabel}:{" "}
                    <span className="font-mono">
                      {summary.improvements.bestImprovement.seedFormatted} →{" "}
                      <strong className="text-emerald-600 dark:text-emerald-400">
                        {summary.improvements.bestImprovement.finalFormatted}
                      </strong>
                    </span>
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. Desglose por Categoría y por Estilo */}
        {!compact && (summary.byCategory.length > 0 || summary.byStroke.length > 0) && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border overflow-x-auto">
              <div className="border-b bg-muted/40 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Desglose por Categoría ({summary.byCategory.length})
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="p-2">Categoría</th>
                    <th className="p-2 text-center">Atletas</th>
                    <th className="p-2 text-center">Marcas</th>
                    <th className="p-2 text-center">Mejoras</th>
                    <th className="p-2 text-center">Podios</th>
                    <th className="p-2 text-right">AQUA Prom.</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {summary.byCategory.map((c) => (
                    <tr key={c.category}>
                      <td className="p-2 font-medium">{c.category}</td>
                      <td className="p-2 text-center font-mono">{c.athletes}</td>
                      <td className="p-2 text-center font-mono">{c.validSwims}/{c.swims}</td>
                      <td className="p-2 text-center font-mono text-emerald-600 dark:text-emerald-400">{c.improvedCount}</td>
                      <td className="p-2 text-center font-mono">{c.gold}/{c.silver}/{c.bronze}</td>
                      <td className="p-2 text-right font-mono font-semibold">{c.avgAqua || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-lg border overflow-x-auto">
              <div className="border-b bg-muted/40 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Desglose por Estilo ({summary.byStroke.length})
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="p-2">Estilo</th>
                    <th className="p-2 text-center">Nados</th>
                    <th className="p-2 text-center">Mejoras</th>
                    <th className="p-2 text-right">AQUA Prom.</th>
                    <th className="p-2">Marca Destacada</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {summary.byStroke.map((s) => (
                    <tr key={s.strokeCode}>
                      <td className="p-2 font-medium">{s.strokeName}</td>
                      <td className="p-2 text-center font-mono">{s.validSwims}/{s.swims}</td>
                      <td className="p-2 text-center font-mono text-emerald-600 dark:text-emerald-400">{s.improvedCount}</td>
                      <td className="p-2 text-right font-mono">{s.avgAqua || "—"}</td>
                      <td className="p-2 text-[11px] text-muted-foreground">
                        {s.fastestTime ? (
                          <span>
                            <strong className="font-mono text-foreground">{s.fastestTime}</strong> · {s.fastestAthlete}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. Resumen Individual por Atleta */}
        {!compact && summary.athletes.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Rendimiento por Atleta del Club ({filteredAthletes.length})
              </h4>
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Filtrar atleta o categoría..."
                  value={athleteQuery}
                  onChange={(e) => setAthleteQuery(e.target.value)}
                  className="h-8 pl-8 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-2 md:hidden">
              {filteredAthletes.map((a) => (
                <div key={a.athleteKey} className="rounded-lg border bg-card p-3 text-xs space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-foreground">{a.athleteName}</p>
                      <p className="text-[11px] text-muted-foreground">{a.gender} · {a.category}</p>
                    </div>
                    <Badge variant="secondary" className="font-mono text-[11px] text-primary">
                      {a.bestAqua > 0 ? `${a.bestAqua} AQUA` : "—"}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>Nados: {a.validSwims}/{a.swims}</span>
                    <span>Podios: {a.gold}/{a.silver}/{a.bronze}</span>
                    {a.bestEvent && <span><strong className="font-mono text-foreground">{a.bestTime}</strong> · {a.bestEvent}</span>}
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden max-h-80 overflow-auto rounded-lg border md:block">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-muted/80 backdrop-blur-xs border-b">
                  <tr className="text-muted-foreground">
                    <th className="p-2">Atleta</th>
                    <th className="p-2 text-center">Sexo</th>
                    <th className="p-2">Categoría</th>
                    <th className="p-2 text-center">Nados</th>
                    <th className="p-2 text-center">Mejoras</th>
                    <th className="p-2 text-center">Podios</th>
                    <th className="p-2 text-right">Mejor AQUA</th>
                    <th className="p-2">Mejor Prueba / Marca</th>
                    <th className="p-2">Representó a</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredAthletes.map((a) => (
                    <tr key={a.athleteKey} className="hover:bg-muted/30">
                      <td className="p-2 font-medium text-foreground">{a.athleteName}</td>
                      <td className="p-2 text-center font-mono">{a.gender}</td>
                      <td className="p-2">{a.category}</td>
                      <td className="p-2 text-center font-mono">
                        {a.validSwims}/{a.swims}
                        {a.dqCount > 0 ? <span className="text-destructive ml-1">({a.dqCount} DQ)</span> : ""}
                      </td>
                      <td className="p-2 text-center font-mono text-emerald-600 dark:text-emerald-400">
                        {a.improvedCount > 0 ? `${a.improvedCount} (-${(a.totalSavedMs / 1000).toFixed(2)}s)` : "0"}
                      </td>
                      <td className="p-2 text-center font-mono">{a.gold}/{a.silver}/{a.bronze}</td>
                      <td className="p-2 text-right font-mono font-bold text-primary">
                        {a.bestAqua > 0 ? a.bestAqua : "—"}
                      </td>
                      <td className="p-2 text-[11px]">
                        {a.bestEvent ? (
                          <span>
                            {a.bestEvent} · <strong className="font-mono">{a.bestTime}</strong>
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="p-2 text-[11px] text-muted-foreground">
                        {a.representedEntities.join(", ") || summary.clubCode}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5. Alertas de Calidad de Datos para el Entrenador */}
        {(summary.dataQuality.missingDobAthletes > 0 ||
          summary.dataQuality.missingFedIdAthletes > 0 ||
          summary.dataQuality.dqEvents.length > 0) && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Observaciones de Auditoría del Club</span>
            </div>
            <p className="text-muted-foreground">
              {summary.dataQuality.missingDobAthletes > 0 &&
                `${summary.dataQuality.missingDobAthletes} atleta(s) sin fecha de nacimiento · `}
              {summary.dataQuality.missingFedIdAthletes > 0 &&
                `${summary.dataQuality.missingFedIdAthletes} atleta(s) sin cédula/ID federativo · `}
              {summary.dataQuality.dqEvents.length > 0 &&
                `${summary.dataQuality.dqEvents.length} descalificación(es) (DQ) detectada(s).`}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
