/**
 * Modal de Vista Previa Pre-Flight (obligatorio antes de guardar en Supabase)
 * para importaciones de archivos Hy-Tek (.ZIP, .HY3, .SD3, .CL2).
 */

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileArchive,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Users,
  Waves,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { HytekPreflightAnalysis } from "@/lib/hytek/hytekImportShield";

interface HytekImportPreflightModalProps {
  open: boolean;
  fileName: string;
  analysis: HytekPreflightAnalysis | null;
  clubCode: string;
  isImporting: boolean;
  progress: number | null;
  statusStage: string;
  onConfirm: (manualSelections: Record<string, string | "NEW">) => Promise<void> | void;
  onCancel: () => void;
}

const COURSE_LABEL: Record<HytekPreflightAnalysis["course"], string> = {
  LCM: "50 metros (LCM · Olímpica)",
  SCM: "25 metros (SCM · Piscina Corta)",
  SCY: "25 yardas (SCY)",
};

export function HytekImportPreflightModal({
  open,
  fileName,
  analysis,
  clubCode,
  isImporting,
  progress,
  statusStage,
  onConfirm,
  onCancel,
}: HytekImportPreflightModalProps) {
  const [manualSelections, setManualSelections] = useState<Record<string, string | "NEW">>({});
  const [showWarnings, setShowWarnings] = useState(false);

  const possibleDuplicates = useMemo(
    () => (analysis?.athletes ?? []).filter((a) => a.matchKind === "possible_duplicate"),
    [analysis]
  );

  if (!analysis) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !isImporting) onCancel();
      }}
    >
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            <FileArchive className="size-5 text-primary" />
            Vista Previa Pre-Flight (Antes de Guardar)
          </DialogTitle>
          <DialogDescription>
            Archivo analizado: <strong className="text-foreground">{fileName}</strong> · Club destino:{" "}
            <strong className="text-primary">{clubCode}</strong>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Metadatos del Torneo */}
          <div className="rounded-xl border bg-muted/30 p-4 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Competencia Detectada
                </p>
                <h3 className="text-lg font-bold text-foreground">{analysis.meetName}</h3>
              </div>
              <Badge variant="outline" className="gap-1.5 text-xs">
                <Waves className="size-3.5 text-primary" />
                {COURSE_LABEL[analysis.course]}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Calendar className="size-3.5" />
                Fechas: {analysis.startDate || "Sin fecha"} {analysis.endDate && analysis.endDate !== analysis.startDate ? `al ${analysis.endDate}` : ""}
              </span>
              {analysis.delegationMatchesCount > 0 && (
                <Badge variant="secondary" className="text-[11px]">
                  {analysis.delegationMatchesCount} atleta(s) compitieron por delegación/asociación
                </Badge>
              )}
            </div>
          </div>

          {/* Errores Críticos Bloqueantes */}
          {analysis.hasCriticalErrors && (
            <div className="rounded-xl border border-destructive/50 bg-destructive/10 p-4 space-y-1.5 text-sm">
              <div className="flex items-center gap-2 font-semibold text-destructive">
                <ShieldAlert className="size-4 shrink-0" />
                <span>Errores críticos detectados (no se puede importar)</span>
              </div>
              <ul className="list-disc pl-5 text-xs text-destructive space-y-0.5">
                {analysis.criticalErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Conteos Clave */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border bg-card p-3 text-center">
              <p className="text-[11px] text-muted-foreground">Atletas Nuevos</p>
              <p className="font-mono text-2xl font-bold text-primary">{analysis.newAthletesCount}</p>
            </div>
            <div className="rounded-lg border bg-card p-3 text-center">
              <p className="text-[11px] text-muted-foreground">Existentes (Emparejados)</p>
              <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {analysis.matchedAthletesCount}
              </p>
            </div>
            <div className="rounded-lg border bg-card p-3 text-center">
              <p className="text-[11px] text-muted-foreground">Resultados (E2)</p>
              <p className="font-mono text-2xl font-bold text-foreground">{analysis.e2ResultsCount}</p>
            </div>
            <div className="rounded-lg border bg-card p-3 text-center">
              <p className="text-[11px] text-muted-foreground">Inscripciones (E1)</p>
              <p className="font-mono text-2xl font-bold text-foreground">{analysis.e1EntriesCount}</p>
            </div>
          </div>

          {/* Aviso de deduplicación en re-uploads */}
          {analysis.duplicateSwimsCount > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-800 dark:text-sky-200">
              <ShieldCheck className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>
                <strong>Control Idempotente:</strong> {analysis.duplicateSwimsCount} marca(s) ya existen exactamente igual en la base de datos y se omitirán; se guardarán <strong>{analysis.newSwimsCount}</strong> marca(s) nueva(s) o actualizada(s).
              </span>
            </div>
          )}

          {/* Prioridad 3: Posibles Duplicados por Similitud */}
          {possibleDuplicates.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
                <Users className="size-4 shrink-0" />
                <span>Posibles duplicados detectados por similitud ({possibleDuplicates.length})</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Coincide la fecha de nacimiento y el nombre es muy similar. Elige si deseas vincularlo a tu atleta existente o crear una ficha nueva:
              </p>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {possibleDuplicates.map((row) => {
                  const topCandidate = row.candidateMatches[0]?.athlete;
                  const currentVal = manualSelections[row.parsedKey] ?? (topCandidate ? topCandidate.id : "NEW");
                  return (
                    <div
                      key={row.parsedKey}
                      className="flex flex-col gap-2 rounded-lg border bg-background p-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="text-xs">
                        <p className="font-semibold text-foreground">
                          {row.lastName}, {row.firstName}{" "}
                          <span className="font-mono text-muted-foreground">({row.birthDate || "Sin DOB"})</span>
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Similitud {Math.round(row.similarityScore * 100)}% · Código en archivo: {row.incomingTeamCode || "—"}
                        </p>
                      </div>
                      <select
                        aria-label={`Resolver duplicado ${row.lastName}, ${row.firstName}`}
                        value={currentVal}
                        onChange={(e) =>
                          setManualSelections((prev) => ({
                            ...prev,
                            [row.parsedKey]: e.target.value,
                          }))
                        }
                        className="h-8 rounded-md border bg-background px-2 text-xs"
                      >
                        {row.candidateMatches.map((c) => (
                          <option key={c.athlete.id} value={c.athlete.id}>
                            Vincular a: {c.athlete.last_name}, {c.athlete.first_name} ({Math.round(c.score * 100)}%)
                          </option>
                        ))}
                        <option value="NEW">Crear como atleta nuevo</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Lista Desplegable de Advertencias */}
          {analysis.warnings.length > 0 && (
            <div className="rounded-xl border bg-card">
              <button
                type="button"
                onClick={() => setShowWarnings((w) => !w)}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold"
              >
                <span className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="size-4 shrink-0" />
                  Advertencias detectadas ({analysis.warnings.length})
                </span>
                {showWarnings ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
              </button>
              {showWarnings && (
                <ul className="max-h-44 space-y-1 overflow-y-auto border-t px-4 py-3 text-xs text-muted-foreground">
                  {analysis.warnings.map((w, idx) => (
                    <li key={idx} className="leading-relaxed">
                      • {w}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Barra de Progreso Real durante el guardado */}
          {isImporting && (
            <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3.5">
              <div className="flex items-center justify-between text-xs font-medium">
                <span className="flex items-center gap-2 text-primary">
                  <Loader2 className="size-3.5 animate-spin" />
                  {statusStage || "Guardando resultados de forma segura..."}
                </span>
                <span className="font-mono">{progress ?? 0}%</span>
              </div>
              <Progress value={progress ?? 15} className="h-2" />
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button variant="outline" onClick={onCancel} disabled={isImporting}>
            Cancelar
          </Button>
          <Button
            onClick={() => {
              // Asegurar que los posibles duplicados sin cambio explícito usen el selector visible
              const resolved: Record<string, string | "NEW"> = { ...manualSelections };
              for (const row of possibleDuplicates) {
                if (!(row.parsedKey in resolved) && row.candidateMatches[0]) {
                  resolved[row.parsedKey] = row.candidateMatches[0].athlete.id;
                }
              }
              void onConfirm(resolved);
            }}
            disabled={isImporting || analysis.hasCriticalErrors}
            className="gap-2"
          >
            {isImporting ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
            {isImporting ? "Importando..." : "Confirmar e Importar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
