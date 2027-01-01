import { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import {
  AlertTriangle,
  CheckCircle2,
  FileArchive,
  Flag,
  LockKeyhole,
  Pause,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Timer,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { demoAthletes } from "@/lib/demo-data";
import { aquaPoints, formatTime } from "@/lib/swim";
import { exportToHy3 } from "@/lib/swim-io/exporters";
import { sanitizeImportedText, toSafeImportErrorMessage } from "@/lib/hytek/hytekImportShield";
import { parseUniversalHytekPackage, type HyTekUniversalArchiveResult } from "@/services/hytekParser";

interface DemoLaneState {
  lane: number;
  athleteId: string;
  athleteName: string;
  gender: "F" | "M";
  seedTimeMs: number;
  split50Ms: number | null;
  finishMs: number | null;
  isDq: boolean;
}

function buildInitialDemoLanes(): DemoLaneState[] {
  const seedOrder = [3, 4, 2, 5, 1, 0];
  return [1, 2, 3, 4, 5, 6].map((lane, idx) => {
    const ath = demoAthletes[seedOrder[idx]!]!;
    return {
      lane,
      athleteId: ath.id,
      athleteName: ath.name,
      gender: ath.gender as "F" | "M",
      seedTimeMs: ath.times.at(-1) ?? 64000,
      split50Ms: null,
      finishMs: null,
      isDq: false,
    };
  });
}

function formatLiveClock(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  if (minutes > 0) {
    return `${minutes}:${String(seconds).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
  }
  return `${String(seconds).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

export function DemoMultiLaneStopwatch() {
  const [lanes, setLanes] = useState<DemoLaneState[]>(() => buildInitialDemoLanes());
  const [isRunning, setIsRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const startRef = useRef<number | null>(null);
  const accumulatedRef = useRef(0);

  useEffect(() => {
    if (!isRunning) return;
    startRef.current = performance.now();
    const id = window.setInterval(() => {
      if (startRef.current === null) return;
      setElapsedMs(accumulatedRef.current + (performance.now() - startRef.current));
    }, 33);
    return () => {
      window.clearInterval(id);
    };
  }, [isRunning]);

  function getCurrentElapsed(): number {
    if (!isRunning || startRef.current === null) return accumulatedRef.current;
    return accumulatedRef.current + (performance.now() - startRef.current);
  }

  function handleToggleRun() {
    if (isRunning) {
      const current = getCurrentElapsed();
      accumulatedRef.current = current;
      startRef.current = null;
      setElapsedMs(current);
      setIsRunning(false);
      return;
    }
    setIsRunning(true);
    setSavedSnapshot(null);
  }

  function handleReset() {
    setIsRunning(false);
    startRef.current = null;
    accumulatedRef.current = 0;
    setElapsedMs(0);
    setLanes(buildInitialDemoLanes());
    setSavedSnapshot(null);
  }

  function captureSplit50(laneNumber: number) {
    const nowMs = Math.round(getCurrentElapsed());
    if (nowMs <= 0) {
      toast.info("Inicia el cronómetro primero para capturar parciales.");
      return;
    }
    setLanes((prev) =>
      prev.map((l) => (l.lane === laneNumber && !l.isDq && l.finishMs === null ? { ...l, split50Ms: nowMs } : l))
    );
  }

  function captureFinish(laneNumber: number) {
    const nowMs = Math.round(getCurrentElapsed());
    if (nowMs <= 0) {
      toast.info("Inicia el cronómetro primero para registrar llegadas.");
      return;
    }
    setLanes((prev) => {
      const updated = prev.map((l) =>
        l.lane === laneNumber
          ? { ...l, finishMs: l.finishMs ?? nowMs, isDq: false }
          : l
      );
      if (updated.every((l) => l.finishMs !== null || l.isDq)) {
        accumulatedRef.current = nowMs;
        startRef.current = null;
        setElapsedMs(nowMs);
        setIsRunning(false);
      }
      return updated;
    });
  }

  function toggleDq(laneNumber: number) {
    setLanes((prev) =>
      prev.map((l) =>
        l.lane === laneNumber
          ? { ...l, isDq: !l.isDq, finishMs: !l.isDq ? null : l.finishMs }
          : l
      )
    );
  }

  function fillRealisticDemoHeat() {
    setIsRunning(false);
    startRef.current = null;
    accumulatedRef.current = 64920;
    setElapsedMs(64920);
    const demoSplits = [29100, 29450, 28650, 29800, 30400, 30950];
    const demoFinals = [60840, 61320, 58190, 62150, 63680, 64920];
    setLanes((prev) =>
      prev.map((l, idx) => ({
        ...l,
        split50Ms: demoSplits[idx] ?? 30000,
        finishMs: demoFinals[idx] ?? 62000,
        isDq: false,
      }))
    );
    toast.success("Serie simulada cargada en memoria.");
  }

  const rankingsByLane = useMemo(() => {
    const finishers = lanes
      .filter((l) => !l.isDq && l.finishMs !== null)
      .sort((a, b) => (a.finishMs ?? 0) - (b.finishMs ?? 0));
    const map = new Map<number, number>();
    finishers.forEach((l, idx) => map.set(l.lane, idx + 1));
    return map;
  }, [lanes]);

  function handleDemoSaveHeat() {
    const completed = lanes.filter((l) => l.finishMs !== null || l.isDq).length;
    if (completed === 0) {
      toast.info("Registra al menos un carril antes de simular el guardado.");
      return;
    }
    const label = `${completed}/6 carriles capturados localmente a las ${new Date().toLocaleTimeString("es")}`;
    setSavedSnapshot(label);
    toast.info(
      "Modo Demo (solo lectura): serie validada en memoria local. No se realizó ninguna escritura en Supabase."
    );
  }

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#0057FF]/20 bg-white p-4 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="bg-[#E8F3FC] text-[#0057FF]">
                Cronómetro Multi-Carril · Simulado
              </Badge>
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <LockKeyhole className="size-3.5 text-[#0057FF]" />
                Sin escritura en BD
              </span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-[#061A33]">
              Serie 1 · 100 m Libre (Piscina 50 m)
            </h2>
            <p className="text-xs text-slate-600">
              Prueba la captura táctil de parciales y llegadas en vivo desde el borde de piscina.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-[#061A33] px-5 py-3 text-right text-white">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#0EA5E9]">
              Cronómetro maestro
            </p>
            <p className="font-mono text-3xl font-bold tabular-nums sm:text-4xl">
              {formatLiveClock(elapsedMs)}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5 border-t border-slate-100 pt-4">
          <Button
            type="button"
            onClick={handleToggleRun}
            className="touch-target-pool min-h-[52px] min-w-[160px] flex-1 bg-[#0057FF] text-sm font-bold text-white hover:bg-[#0B63CE] active:scale-95 sm:flex-none"
          >
            {isRunning ? <Pause className="size-4" /> : <Play className="size-4" />}
            {isRunning ? "Pausar cronómetro" : elapsedMs > 0 ? "Reanudar serie" : "Iniciar serie"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleReset}
            className="touch-target-pool min-h-[52px] active:scale-95"
          >
            <RotateCcw className="size-4" />
            Reiniciar
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={fillRealisticDemoHeat}
            className="touch-target-pool min-h-[52px] active:scale-95"
          >
            <Sparkles className="size-4 text-[#0057FF]" />
            Simular llegadas rápidas
          </Button>
          <Button
            type="button"
            variant="default"
            onClick={handleDemoSaveHeat}
            className="touch-target-pool min-h-[52px] bg-[#061A33] text-white hover:bg-[#0B2A52] active:scale-95"
          >
            <Save className="size-4" />
            Guardar serie (Demo)
          </Button>
        </div>

        {savedSnapshot && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
            <span>
              Validación local completada ({savedSnapshot}). Las escrituras a Supabase permanecen bloqueadas en{" "}
              <code>/demo</code>.
            </span>
          </div>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {lanes.map((lane) => {
          const rank = rankingsByLane.get(lane.lane);
          const pts =
            !lane.isDq && lane.finishMs !== null
              ? aquaPoints(lane.finishMs, "LCM", lane.gender, 100, 1)
              : null;

          return (
            <div
              key={lane.lane}
              className={`rounded-xl border bg-white p-4 shadow-xs transition-colors ${
                lane.isDq
                  ? "border-red-300 bg-red-50/40"
                  : lane.finishMs !== null
                  ? "border-[#0057FF]/40 bg-[#F8FBFF]"
                  : "border-slate-200"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-7 items-center justify-center rounded-md bg-[#061A33] font-mono text-xs font-bold tabular-nums text-white">
                      C{lane.lane}
                    </span>
                    <p className="truncate text-sm font-bold text-[#061A33]">{lane.athleteName}</p>
                  </div>
                  <p className="mt-1 font-mono text-xs tabular-nums text-slate-500">
                    Siembra: {formatTime(lane.seedTimeMs)}
                  </p>
                </div>

                {lane.isDq ? (
                  <Badge variant="destructive" className="font-mono">
                    DQ
                  </Badge>
                ) : rank ? (
                  <Badge className="bg-[#0057FF] font-mono tabular-nums text-white">
                    #{rank} · {pts ?? 0} AQUA
                  </Badge>
                ) : null}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-slate-200/80 bg-slate-50 p-2.5">
                <div>
                  <p className="text-[10px] font-semibold uppercase text-slate-500">Parcial 50 m</p>
                  <p className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {lane.split50Ms !== null ? formatLiveClock(lane.split50Ms) : "--.--"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-semibold uppercase text-slate-500">Tiempo final</p>
                  <p className="font-mono text-base font-bold tabular-nums text-[#0057FF]">
                    {lane.isDq
                      ? "DQ"
                      : lane.finishMs !== null
                      ? formatLiveClock(lane.finishMs)
                      : isRunning
                      ? formatLiveClock(elapsedMs)
                      : "--.--"}
                  </p>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => captureSplit50(lane.lane)}
                  disabled={lane.isDq || lane.finishMs !== null}
                  className="touch-target-pool min-h-[48px] px-2 text-xs font-semibold active:scale-95"
                >
                  50 m
                </Button>
                <Button
                  type="button"
                  onClick={() => captureFinish(lane.lane)}
                  disabled={lane.isDq || lane.finishMs !== null}
                  className="touch-target-pool min-h-[48px] bg-[#0057FF] px-2 text-xs font-bold text-white hover:bg-[#0B63CE] active:scale-95"
                >
                  <Flag className="size-3.5" />
                  Llegada
                </Button>
                <Button
                  type="button"
                  variant={lane.isDq ? "destructive" : "outline"}
                  onClick={() => toggleDq(lane.lane)}
                  className="touch-target-pool min-h-[48px] px-2 text-xs font-semibold active:scale-95"
                >
                  DQ
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function splitDemoName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/);
  const firstName = parts[0] ?? "Atleta";
  const lastName = parts.slice(1).join(" ") || "Demo";
  return { firstName, lastName };
}

function normStr(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function DemoHytekDryRunImporter() {
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [archive, setArchive] = useState<HyTekUniversalArchiveResult | null>(null);
  const [confirmedLocal, setConfirmedLocal] = useState(false);

  async function processPackageFile(file: File) {
    setParsing(true);
    setErrorMsg(null);
    setConfirmedLocal(false);
    try {
      const parsed = await parseUniversalHytekPackage(file);
      setArchive(parsed);
      toast.success(`Paquete "${file.name}" analizado en memoria (sin escritura en BD).`);
    } catch (err) {
      setArchive(null);
      setErrorMsg(toSafeImportErrorMessage(err, "No se pudo leer el archivo Hy-Tek."));
    } finally {
      setParsing(false);
    }
  }

  async function handleSamplePackage() {
    const sampleAthletes = demoAthletes.slice(0, 4);
    const meet = {
      name: "Copa Invitacional Horizonte 2026",
      location: "Centro Acuático Demo",
      start_date: "2026-11-14",
      end_date: "2026-11-15",
      course: "LCM",
      age_up_date: "2026-12-31",
    };
    const club = { code: "HORIZ", name: "Club Horizonte" };

    const sampleRows = [
      ...sampleAthletes.map((ath, idx) => {
        const { firstName, lastName } = splitDemoName(ath.name);
        return {
          athlete: {
            first_name: firstName,
            last_name: lastName,
            gender: ath.gender,
            birth_date: ath.birth,
            federation_id: `DEM${1001 + idx}`,
            team_code: "HORIZ",
          },
          event: {
            event_number: ath.gender === "F" ? "1" : "2",
            distance: 100,
            stroke: 1,
            gender: ath.gender,
            min_age: 13,
            max_age: 18,
          },
          seed_time_ms: ath.times.at(-1) ?? 64000,
          seed_course: "LCM",
        };
      }),
      {
        athlete: {
          first_name: "Carlos",
          last_name: "Méndez",
          gender: "M",
          birth_date: "2011-05-19",
          federation_id: "DEM9099",
          team_code: "HORIZ",
        },
        event: {
          event_number: "2",
          distance: 100,
          stroke: 1,
          gender: "M",
          min_age: 13,
          max_age: 18,
        },
        seed_time_ms: 60450,
        seed_course: "LCM",
      },
    ];

    const hy3Blob = exportToHy3(meet, club, sampleRows as never, [club]);
    const hy3Bytes = new Uint8Array(await hy3Blob.arrayBuffer());
    const zip = new JSZip();
    zip.file("HORIZ-Entries-CopaHorizonte-20261114.hy3", hy3Bytes);
    const zipBytes = await zip.generateAsync({ type: "uint8array" });
    const file = new File([zipBytes as BlobPart], "HORIZ-CopaHorizonte-Demo.zip", {
      type: "application/zip",
    });
    await processPackageFile(file);
  }

  const demoNormalizedAthletes = useMemo(
    () =>
      demoAthletes.map((a) => ({
        id: a.id,
        name: a.name,
        norm: normStr(a.name),
      })),
    []
  );

  const previewSummary = useMemo(() => {
    if (!archive) return null;
    const primary = archive.entries.find((e) => e.hy3Data || e.sdifData || e.ev3Setup) ?? archive.entries[0];
    const parsedAthletes =
      primary?.hy3Data?.athletes.map((a) => ({
        name: sanitizeImportedText(`${a.firstName} ${a.lastName}`),
        team: sanitizeImportedText(a.teamCode || primary.hy3Data?.teams[0]?.code || "HORIZ", 12),
        gender: a.gender || "-",
        birthDate: a.birthDate || "-",
      })) ??
      primary?.sdifData?.athletes.map((a) => ({
        name: sanitizeImportedText(a.name),
        team: sanitizeImportedText(a.teamCode || "SDIF", 12),
        gender: a.gender || "-",
        birthDate: a.birthDate || "-",
      })) ??
      [];

    let matched = 0;
    let fresh = 0;
    const athleteRows = parsedAthletes.map((row) => {
      const targetNorm = normStr(row.name);
      const hit = demoNormalizedAthletes.find(
        (d) => d.norm === targetNorm || (targetNorm.length > 4 && d.norm.includes(targetNorm))
      );
      if (hit) matched++;
      else fresh++;
      return {
        ...row,
        matchStatus: hit ? `Emparejado (${hit.name})` : "Atleta nuevo en vista previa",
        isMatched: Boolean(hit),
      };
    });

    const totalEntries = archive.entries.reduce((acc, e) => acc + e.counts.entries, 0);
    const totalEvents = archive.entries.reduce((acc, e) => acc + e.counts.events, 0);
    const totalWarnings = archive.entries.flatMap((e) => e.warnings);

    return {
      primary,
      athleteRows,
      matched,
      fresh,
      totalEntries,
      totalEvents,
      totalWarnings,
    };
  }, [archive, demoNormalizedAthletes]);

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#0057FF]/20 bg-white p-4 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="bg-[#E8F3FC] text-[#0057FF]">
                Importador Pre-Flight .ZIP / .HY3 / .SD3
              </Badge>
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <LockKeyhole className="size-3.5 text-[#0057FF]" />
                Procesamiento 100% en navegador · Cero escrituras en Supabase
              </span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-[#061A33]">
              Prueba la descompresión y deduplicación Hy-Tek sin cuenta
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Sube un paquete real <code>.zip</code>, <code>.hy3</code>, <code>.sd3</code>, <code>.cl2</code> o{" "}
              <code>.ev3</code>, o genera un paquete de ejemplo de Club Horizonte para inspeccionar la vista previa.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <Button
            type="button"
            disabled={parsing}
            onClick={handleSamplePackage}
            className="touch-target-pool min-h-[48px] bg-[#0057FF] font-semibold text-white hover:bg-[#0B63CE]"
          >
            <FileArchive className="size-4" />
            {parsing ? "Procesando..." : "Cargar paquete .ZIP / .HY3 de ejemplo"}
          </Button>

          <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#061A33] shadow-xs transition-colors hover:bg-[#E8F3FC]">
            <Upload className="size-4 text-[#0057FF]" />
            <span>Subir archivo propio (.zip, .hy3, .sd3, .ev3)</span>
            <input
              type="file"
              accept=".zip,.hy3,.sd3,.cl2,.ev3,.hyv,.std"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void processPackageFile(f);
                e.currentTarget.value = "";
              }}
            />
          </label>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {archive && previewSummary && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <p className="text-xs font-semibold uppercase text-[#0057FF]">
                Vista Previa Pre-Flight · {archive.archiveName}
              </p>
              <h3 className="text-base font-bold text-[#061A33]">
                {sanitizeImportedText(previewSummary.primary?.meet?.name || "Archivo Hy-Tek analizado")}
              </h3>
            </div>
            <Badge variant="outline" className="font-mono">
              {previewSummary.primary?.packageKind ?? "HY3"} ·{" "}
              {previewSummary.primary?.meet?.course || "LCM"}
            </Badge>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-medium text-slate-600">Atletas emparejados</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-emerald-700">
                {previewSummary.matched}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-medium text-slate-600">Atletas nuevos</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#0057FF]">
                {previewSummary.fresh}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-medium text-slate-600">Inscripciones / Tiempos</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#061A33]">
                {previewSummary.totalEntries}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-medium text-slate-600">Pruebas detectadas</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#061A33]">
                {previewSummary.totalEvents}
              </p>
            </div>
          </div>

          {previewSummary.athleteRows.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Atleta</th>
                    <th className="px-3 py-2.5">Equipo</th>
                    <th className="px-3 py-2.5">Sexo</th>
                    <th className="px-3 py-2.5">Nacimiento</th>
                    <th className="px-3 py-2.5">Resolución Anti-Duplicado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {previewSummary.athleteRows.slice(0, 20).map((row, i) => (
                    <tr key={`${row.name}-${i}`}>
                      <td className="px-3 py-2 font-semibold text-[#061A33]">{row.name}</td>
                      <td className="px-3 py-2 font-mono">{row.team}</td>
                      <td className="px-3 py-2">{row.gender}</td>
                      <td className="px-3 py-2 font-mono tabular-nums">{row.birthDate}</td>
                      <td className="px-3 py-2">
                        <Badge
                          variant={row.isMatched ? "secondary" : "outline"}
                          className={
                            row.isMatched
                              ? "bg-emerald-100 text-emerald-900"
                              : "border-[#0057FF]/40 text-[#0057FF]"
                          }
                        >
                          {row.matchStatus}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {previewSummary.totalWarnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-semibold">Advertencias detectadas ({previewSummary.totalWarnings.length}):</p>
              <ul className="mt-1 list-disc pl-4">
                {previewSummary.totalWarnings.slice(0, 4).map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <p className="flex items-center gap-1.5 text-xs text-slate-600">
              <LockKeyhole className="size-3.5 text-[#0057FF]" />
              Modo Demo: la importación real en Supabase está deshabilitada.
            </p>
            <Button
              type="button"
              onClick={() => {
                setConfirmedLocal(true);
                toast.info(
                  "Simulación completada: en tu club este botón fusiona emparejados y crea los atletas nuevos en Supabase."
                );
              }}
              className="min-h-[44px] bg-[#061A33] text-white hover:bg-[#0B2A52]"
            >
              <Timer className="size-4" />
              Simular Confirmar Importación (Solo Demo)
            </Button>
          </div>

          {confirmedLocal && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
              <span>
                Importación simulada en memoria ({previewSummary.matched} emparejados, {previewSummary.fresh} nuevos).
                Base de datos real intacta.
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
