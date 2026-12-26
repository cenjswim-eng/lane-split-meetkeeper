/**
 * Modal de Vista Previa Dry-Run (obligatorio antes de guardar en Supabase)
 * para importaciones de archivos Hy-Tek (.ZIP, .HY3, .SD3, .CL2).
 * Organizado en 3 pestañas: Emparejados automáticamente | Posibles duplicados / Conflictos | Nuevos registros.
 */

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileArchive,
  Link2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
  Waves,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

  const matchedAutomatically = useMemo(
    () =>
      (analysis?.athletes ?? []).filter(
        (a) => a.matchKind === "matched_federation_id" || a.matchKind === "matched_exact_name_dob"
      ),
    [analysis]
  );

  const possibleDuplicates = useMemo(
    () => (analysis?.athletes ?? []).filter((a) => a.matchKind === "possible_duplicate"),
    [analysis]
  );

  const newAthletes = useMemo(
    () => (analysis?.athletes ?? []).filter((a) => a.matchKind === "new_athlete"),
    [analysis]
  );

  const [activeTab, setActiveTab] = useState<"matched" | "conflicts" | "new">(
    possibleDuplicates.length > 0 ? "conflicts" : "matched"
  );

  if (!analysis) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !isImporting) onCancel();
      }}
    >
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            <FileArchive className="size-5 text-primary" />
            Vista Previa Dry-Run (Antes de Guardar)
          </DialogTitle>
          <DialogDescription>
            Archivo: <strong className="text-foreground">{fileName}</strong> · Club activo:{" "}
            <strong className="text-primary">{clubCode}</strong> · Registros: C1 ({analysis.recordCounts.c1}) · D1 (
            {analysis.recordCounts.d1}) · E1 ({analysis.recordCounts.e1}) · E2 ({analysis.recordCounts.e2})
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
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Calendar className="size-3.5" />
                Fechas: {analysis.startDate || "Sin fecha"}{" "}
                {analysis.endDate && analysis.endDate !== analysis.startDate ? `al ${analysis.endDate}` : ""}
              </span>
              {analysis.delegationMatchesCount > 0 && (
                <Badge variant="secondary" className="text-[11px]">
                  {analysis.delegationMatchesCount} cruce(s) por delegación sin alterar club principal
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

          {/* Aviso de deduplicación idempotente */}
          {analysis.duplicateSwimsCount > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-800 dark:text-sky-200">
              <ShieldCheck className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>
                <strong>Importación idempotente:</strong> {analysis.duplicateSwimsCount} marca(s) ya existen exactamente
                igual y se omitirán; se insertarán <strong>{analysis.newSwimsCount}</strong> marca(s) nueva(s).
              </span>
            </div>
          )}

          {/* 3 PESTAÑAS DRY-RUN */}
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as "matched" | "conflicts" | "new")}
            className="space-y-3"
          >
            <TabsList className="grid h-auto w-full grid-cols-1 gap-1 sm:grid-cols-3">
              <TabsTrigger value="matched" className="gap-1.5 py-2 text-xs">
                <Link2 className="size-3.5 text-emerald-600" />
                <span>Emparejados ({matchedAutomatically.length})</span>
              </TabsTrigger>
              <TabsTrigger value="conflicts" className="gap-1.5 py-2 text-xs">
                <Users className="size-3.5 text-amber-600" />
                <span>Posibles duplicados ({possibleDuplicates.length})</span>
              </TabsTrigger>
              <TabsTrigger value="new" className="gap-1.5 py-2 text-xs">
                <UserPlus className="size-3.5 text-primary" />
                <span>Nuevos registros ({newAthletes.length})</span>
              </TabsTrigger>
            </TabsList>

            {/* PESTAÑA 1: EMPAREJADOS AUTOMÁTICAMENTE */}
            <TabsContent value="matched" className="space-y-2">
              {matchedAutomatically.length === 0 ? (
                <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                  No hubo coincidencias automáticas con el roster actual de tu club.
                </p>
              ) : (
                <div className="max-h-64 divide-y overflow-y-auto rounded-lg border">
                  {matchedAutomatically.map((row) => (
                    <div
                      key={row.parsedKey}
                      className="flex flex-col gap-2 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <p className="font-semibold text-foreground">
                          {row.lastName}, {row.firstName}{" "}
                          <span className="font-normal text-muted-foreground">
                            → {row.matchedAthlete?.last_name}, {row.matchedAthlete?.first_name}
                          </span>
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {row.resultCount} prueba(s)/marca(s) · Nac: {row.birthDate || "—"}
                          {row.federationId ? ` · ID: ${row.federationId}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="secondary"
                          className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px]"
                        >
                          Coincidió: {row.matchedFieldLabel}
                        </Badge>
                        {row.competedAsDelegation && (
                          <Badge variant="outline" className="text-[11px]">
                            Delegación: {row.incomingTeamCode}
                          </Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* PESTAÑA 2: POSIBLES DUPLICADOS / CONFLICTOS */}
            <TabsContent value="conflicts" className="space-y-2">
              {possibleDuplicates.length === 0 ? (
                <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                  No se detectaron posibles duplicados ni conflictos de fecha de nacimiento.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {possibleDuplicates.map((row) => {
                    const topCandidate = row.candidateMatches[0]?.athlete;
                    const currentVal = manualSelections[row.parsedKey] ?? (topCandidate ? topCandidate.id : "NEW");
                    return (
                      <div
                        key={row.parsedKey}
                        className="flex flex-col gap-2 rounded-lg border border-amber-500/35 bg-amber-500/5 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="text-xs space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-foreground">
                              {row.lastName}, {row.firstName}{" "}
                              <span className="font-mono text-muted-foreground">({row.birthDate || "Sin DOB"})</span>
                            </p>
                            <Badge variant="outline" className="text-[10px]">
                              {row.matchedFieldLabel}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            Código en archivo: {row.incomingTeamCode || "—"} · {row.resultCount} marca(s)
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
                          className="h-9 rounded-md border bg-background px-2.5 text-xs"
                        >
                          {row.candidateMatches.map((c) => (
                            <option key={c.athlete.id} value={c.athlete.id}>
                              Fusionar con: {c.athlete.last_name}, {c.athlete.first_name} ({Math.round(c.score * 100)}%)
                            </option>
                          ))}
                          <option value="NEW">Crear atleta nuevo</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            {/* PESTAÑA 3: NUEVOS REGISTROS */}
            <TabsContent value="new" className="space-y-2">
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg border bg-card p-2.5">
                  <p className="text-[11px] text-muted-foreground">Atletas nuevos</p>
                  <p className="font-mono text-xl font-bold text-primary">{newAthletes.length}</p>
                </div>
                <div className="rounded-lg border bg-card p-2.5">
                  <p className="text-[11px] text-muted-foreground">Marcas nuevas a insertar</p>
                  <p className="font-mono text-xl font-bold text-foreground">{analysis.newSwimsCount}</p>
                </div>
                <div className="rounded-lg border bg-card p-2.5">
                  <p className="text-[11px] text-muted-foreground">Omitidas (repetidas)</p>
                  <p className="font-mono text-xl font-bold text-muted-foreground">{analysis.duplicateSwimsCount}</p>
                </div>
              </div>
              {newAthletes.length === 0 ? (
                <p className="rounded-lg border border-dashed p-5 text-center text-xs text-muted-foreground">
                  Todos los atletas de este archivo ya existen en tu club o fueron resueltos como posibles duplicados.
                </p>
              ) : (
                <div className="max-h-52 divide-y overflow-y-auto rounded-lg border">
                  {newAthletes.map((row) => (
                    <div key={row.parsedKey} className="flex items-center justify-between gap-2 p-2.5 text-xs">
                      <div>
                        <p className="font-medium text-foreground">
                          {row.lastName}, {row.firstName}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {row.gender || "—"} · Nac: {row.birthDate || "—"} · Equipo: {row.incomingTeamCode || "—"}
                        </p>
                      </div>
                      <Badge variant="outline" className="text-[11px]">
                        {row.resultCount} marca(s)
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>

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

          {/* Barra de Progreso Real */}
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
