/**
 * Componente: Live Server — Lector en Tiempo Real para Enlaces Web de Natación
 * Ubicación: src/components/imports/LiveServerLinkReader.tsx
 *
 * Permite mantener una escucha continua sobre enlaces web de torneos (ADAEL,
 * FEVEDA, Meet Manager Live Web) durante la jornada de competencia.
 *
 * Características:
 * - Ciclo de lectura periódico configurable (30s, 1m, 2m, 5m).
 * - Diffing inteligente (solo descarga pruebas nuevas publicadas).
 * - Notificación visual y sonora en tiempo real al detectar marcas del club.
 * - Auto-sincronización opcional a la base de datos (aislado a JSWIM).
 * - Feed de resultados en vivo y terminal de logs del servidor.
 */

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Radio,
  Play,
  Pause,
  RotateCw,
  Globe,
  Bell,
  Volume2,
  VolumeX,
  Database,
  Building2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Flame,
  Trophy,
  Activity,
  Layers,
  ChevronDown,
  ChevronUp,
  Trash2,
  ShieldCheck,
  Check,
  ExternalLink,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchResultsLink } from "@/lib/results-link.functions";
import {
  pollLiveMeetLink,
  playLiveChime,
  syncLiveResultsToDatabase,
  type LiveDetectedSwim,
  type LiveServerLogEntry,
} from "@/lib/live-server-link";
import { profileQuery } from "@/lib/profile";
import { normalizeTeamCode } from "@/data/fevedaClubs";

interface LiveServerLinkReaderProps {
  initialUrl?: string;
  onSwimsDetected?: (swims: LiveDetectedSwim[]) => void;
  compact?: boolean;
}

export function LiveServerLinkReader({
  initialUrl = "http://www.adael.com.ve/3erEstadalADAEL2026/",
  onSwimsDetected,
  compact = false,
}: LiveServerLinkReaderProps) {
  const qc = useQueryClient();
  const fetchLink = useServerFn(fetchResultsLink);
  const { data: profile } = useQuery(profileQuery);

  // Club del entrenador (por defecto JSWIM)
  const myClubCode = useMemo(() => {
    const raw = profile?.club?.code || profile?.club?.team_code || "JSWIM";
    return normalizeTeamCode(raw).code;
  }, [profile?.club]);

  const myClubName = profile?.club?.name || profile?.club?.full_name || "Centro de Entrenamiento JSwim";

  // Estados del Live Server
  const [isRunning, setIsRunning] = useState(false);
  const [isPollingNow, setIsPollingNow] = useState(false);
  const [targetUrl, setTargetUrl] = useState(initialUrl);
  const [pollIntervalSec, setPollIntervalSec] = useState<number>(60);
  const [countdownSec, setCountdownSec] = useState<number>(60);

  // Configuración de automatización
  const [autoSaveDb, setAutoSaveDb] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [clubOnlyMode, setClubOnlyMode] = useState(true);

  // Datos en vivo acumulados
  const [meetTitle, setMeetTitle] = useState<string>("Torneo en Vivo");
  const [knownUrls, setKnownUrls] = useState<string[]>([]);
  const [totalPublishedEvents, setTotalPublishedEvents] = useState<number>(0);
  const [sessionNewEventsCount, setSessionNewEventsCount] = useState<number>(0);
  const [detectedSwims, setDetectedSwims] = useState<LiveDetectedSwim[]>([]);
  const [logs, setLogs] = useState<LiveServerLogEntry[]>([]);
  const [lastCheckTime, setLastCheckTime] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(false);

  // Referencias para el temporizador
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
  const knownUrlsRef = useRef(knownUrls);
  knownUrlsRef.current = knownUrls;
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const countdownIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Helper para agregar logs a la consola en pantalla
  const addLog = useCallback(
    (level: LiveServerLogEntry["level"], message: string) => {
      const entry: LiveServerLogEntry = {
        id: `${Date.now()}_${Math.random()}`,
        timestamp: new Date().toLocaleTimeString("es-VE", { hour12: false }),
        level,
        message,
      };
      setLogs((prev) => [entry, ...prev.slice(0, 99)]);
    },
    []
  );

  // Función principal de lectura periódica
  const executePollCycle = useCallback(
    async (isManualTrigger = false) => {
      if (!targetUrl.trim() || isPollingNow) return;

      setIsPollingNow(true);
      const pollTimeStr = new Date().toLocaleTimeString("es-VE", { hour12: false });

      if (isManualTrigger) {
        addLog("info", `Comprobando novedades en vivo de ${targetUrl}...`);
      }

      try {
        const result = await pollLiveMeetLink({
          url: targetUrl,
          knownUrls: knownUrlsRef.current,
          myClubCode: clubOnlyMode ? myClubCode : "",
          allowBrowser: false,
          fetchFn: fetchLink as any,
        });

        setLastCheckTime(pollTimeStr);

        if (result.status === "error") {
          addLog("error", `Error de lectura: ${result.errorMessage || "Fallo de respuesta"}`);
          if (isManualTrigger) {
            toast.error(result.errorMessage || "No se pudo conectar con el servidor del torneo.");
          }
          return;
        }

        if (result.meetTitle && result.meetTitle !== "Torneo en Vivo") {
          setMeetTitle(result.meetTitle);
        }

        setTotalPublishedEvents(result.totalEventsPublished);

        // Si se descubrieron URLs de pruebas nuevas
        if (result.status === "new_data" && result.newUrls.length > 0) {
          // Actualizar lista de URLs conocidas
          const updatedKnown = [...new Set([...knownUrlsRef.current, ...result.allCurrentUrls])];
          setKnownUrls(updatedKnown);
          setSessionNewEventsCount((prev) => prev + result.newUrls.length);

          addLog(
            "success",
            `¡Novedad detectada! ${result.newUrls.length} nueva(s) prueba(s) oficializada(s) en el servidor (${result.totalEventsPublished} en total).`
          );

          // Si hay resultados de nadadores de nuestro club
          if (result.clubResults.length > 0) {
            setDetectedSwims((prev) => [...result.clubResults, ...prev]);

            if (soundEnabled) {
              playLiveChime();
            }

            toast.success(
              `📢 ¡Nuevos resultados en vivo! Se detectaron ${result.clubResults.length} marca(s) para tu club (${myClubCode}).`,
              { duration: 6000 }
            );

            // Auto-guardado en Supabase si está activado
            if (autoSaveDb && result.newParsed) {
              try {
                addLog("info", `Guardando automáticamente ${result.clubResults.length} marca(s) de ${myClubCode} en la base de datos...`);
                await syncLiveResultsToDatabase({
                  parsed: result.newParsed,
                  myClubCode,
                  queryClient: qc,
                });
                addLog("success", `¡Marcas guardadas exitosamente en tu cuenta!`);
              } catch (dbErr: any) {
                addLog("warn", `No se pudieron auto-guardar las marcas: ${dbErr?.message}`);
              }
            }

            if (onSwimsDetected) {
              onSwimsDetected(result.clubResults);
            }
          } else {
            addLog("info", `Pruebas revisadas. Ningún nadador de ${myClubCode} en estas series.`);
          }
        } else {
          // Sin cambios
          if (knownUrlsRef.current.length === 0 && result.allCurrentUrls.length > 0) {
            // Primera lectura inicial: registrar todas las pruebas ya existentes
            setKnownUrls(result.allCurrentUrls);
            addLog(
              "info",
              `Conexión inicial establecida: ${result.allCurrentUrls.length} prueba(s) registradas como base.`
            );
            if (result.clubResults.length > 0) {
              setDetectedSwims(result.clubResults);
              addLog("info", `Se encontraron ${result.clubResults.length} marcas iniciales de ${myClubCode}.`);
            }
          } else {
            addLog("info", `Sin nuevas pruebas. El servidor mantiene ${result.totalEventsPublished} eventos publicados.`);
          }
        }
      } catch (err: any) {
        addLog("error", `Excepción en ciclo de lectura: ${err?.message || "Error desconocido"}`);
      } finally {
        setIsPollingNow(false);
        setCountdownSec(pollIntervalSec);
      }
    },
    [
      targetUrl,
      isPollingNow,
      clubOnlyMode,
      myClubCode,
      soundEnabled,
      autoSaveDb,
      pollIntervalSec,
      addLog,
      fetchLink,
      qc,
      onSwimsDetected,
    ]
  );

  // Manejo del temporizador cuando el Live Server está activo
  useEffect(() => {
    if (!isRunning) {
      if (timerRef.current) clearInterval(timerRef.current);
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
      return;
    }

    // Iniciar con un ciclo inmediato si no había leído antes
    executePollCycle();

    // Cuenta regresiva segundo a segundo para la interfaz visual
    countdownIntervalRef.current = setInterval(() => {
      setCountdownSec((prev) => {
        if (prev <= 1) {
          executePollCycle();
          return pollIntervalSec;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    };
  }, [isRunning, pollIntervalSec, executePollCycle]);

  // Controles de Inicio / Detención
  const handleToggleLiveServer = () => {
    if (isRunning) {
      setIsRunning(false);
      addLog("warn", "Live Server pausado por el usuario.");
      toast.info("Live Server en pausa.");
    } else {
      if (!targetUrl.trim()) {
        toast.error("Ingresa la dirección web del torneo para iniciar el Live Server.");
        return;
      }
      setIsRunning(true);
      setCountdownSec(pollIntervalSec);
      addLog("success", `Live Server iniciado. Monitoreando cada ${pollIntervalSec}s: ${targetUrl}`);
      toast.success(`🟢 Live Server activado. Leyendo enlace en tiempo real.`);
    }
  };

  const handleManualCheck = () => {
    executePollCycle(true);
  };

  const handleClearFeed = () => {
    setDetectedSwims([]);
    toast.info("Feed en vivo reiniciado.");
  };

  const handleClearLogs = () => {
    setLogs([]);
  };

  return (
    <Card className="border-2 border-emerald-500/30 bg-gradient-to-b from-card via-card to-emerald-500/5 shadow-md">
      {/* ENCABEZADO CON ESTADO EN VIVO */}
      <CardHeader className="pb-3 border-b border-border/60">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex h-3 w-3 relative">
                {isRunning && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                )}
                <span
                  className={`relative inline-flex rounded-full h-3 w-3 ${
                    isRunning
                      ? isPollingNow
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                      : "bg-muted-foreground/40"
                  }`}
                ></span>
              </span>
              <CardTitle className="text-xl font-bold uppercase tracking-tight flex items-center gap-2">
                <Radio className={`h-5 w-5 ${isRunning ? "text-emerald-500 animate-pulse" : "text-muted-foreground"}`} />
                Live Server — Lectura en Vivo de Link
              </CardTitle>
            </div>
            <CardDescription className="text-xs">
              Monitorea en tiempo real enlaces de torneos oficiales (ADAEL, FEVEDA, Meet Manager) y detecta al instante marcas de tu equipo.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isRunning ? (
              <Badge
                variant="default"
                className="bg-emerald-600 text-white hover:bg-emerald-600 text-xs py-1 px-3 gap-1.5 shadow-sm font-semibold"
              >
                <span className="animate-pulse">●</span> LIVE SERVER ACTIVO
              </Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground text-xs py-1 px-3">
                DETENIDO
              </Badge>
            )}

            <Button
              onClick={handleToggleLiveServer}
              size="sm"
              variant={isRunning ? "destructive" : "default"}
              className={`gap-1.5 text-xs font-semibold shadow-sm transition-all ${
                !isRunning ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""
              }`}
            >
              {isRunning ? (
                <>
                  <Pause className="h-3.5 w-3.5" /> Pausar Live Server
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" /> Activar Live Server
                </>
              )}
            </Button>

            <Button
              onClick={handleManualCheck}
              disabled={isPollingNow}
              size="sm"
              variant="outline"
              title="Comprobar novedades ahora mismo"
              className="gap-1.5 text-xs font-medium"
            >
              <RotateCw className={`h-3.5 w-3.5 ${isPollingNow ? "animate-spin text-emerald-500" : ""}`} />
              <span className="hidden sm:inline">Comprobar Ahora</span>
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {/* BARRA DE URL Y ACCESOS RÁPIDOS */}
        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Globe className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="https://www.adael.com.ve/3erEstadalADAEL2026/index.htm"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                disabled={isRunning}
                className="pl-9 text-xs font-mono"
              />
            </div>

            <div className="flex items-center gap-2">
              <div className="w-36">
                <Select
                  value={String(pollIntervalSec)}
                  onValueChange={(val) => {
                    const sec = Number(val);
                    setPollIntervalSec(sec);
                    setCountdownSec(sec);
                  }}
                  disabled={isRunning}
                >
                  <SelectTrigger className="text-xs h-9">
                    <SelectValue placeholder="Frecuencia" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30">Cada 30 seg (Rápido)</SelectItem>
                    <SelectItem value="60">Cada 1 min (Recomendado)</SelectItem>
                    <SelectItem value="120">Cada 2 min</SelectItem>
                    <SelectItem value="300">Cada 5 min</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Atajos de 1 Clic para ADAEL y Torneos 2026 */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
            <span className="text-[11px] text-muted-foreground font-semibold flex items-center gap-1">
              <Trophy className="h-3 w-3 text-amber-500" /> Atajos:
            </span>
            <button
              type="button"
              onClick={() => {
                const u = "http://www.adael.com.ve/3erEstadalADAEL2026/";
                setTargetUrl(u);
                if (!isRunning) toast.info("Enlace del 3er Estadal ADAEL 2026 seleccionado.");
              }}
              className="text-[11px] px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 transition-colors font-medium"
            >
              🛡️ 3er Estadal ADAEL 2026
            </button>
            <button
              type="button"
              onClick={() => {
                const u = "https://natacionvenezuela.com/2026/lara/";
                setTargetUrl(u);
              }}
              className="text-[11px] px-2 py-0.5 rounded border border-primary/30 bg-primary/10 hover:bg-primary/20 text-primary transition-colors font-medium"
            >
              🏊 I Estadal Lara 2026
            </button>
            <button
              type="button"
              onClick={() => {
                const u = "https://natacionvenezuela.com/2026/occidente/";
                setTargetUrl(u);
              }}
              className="text-[11px] px-2 py-0.5 rounded border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 transition-colors font-medium"
            >
              🌊 Regional Occidente 2026
            </button>
          </div>
        </div>

        {/* AJUSTES DE AUTOMATIZACIÓN Y EXCLUSIVIDAD DE CLUB */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg border bg-muted/30 text-xs">
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <Switch
              id="live-club-only"
              checked={clubOnlyMode}
              onCheckedChange={setClubOnlyMode}
            />
            <Label htmlFor="live-club-only" className="cursor-pointer space-y-0.5">
              <div className="font-semibold flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                Exclusivo para {myClubCode}
              </div>
              <p className="text-[10px] text-muted-foreground">Ignora nadadores de clubes rivales</p>
            </Label>
          </div>

          <div className="flex items-center justify-between sm:justify-start gap-3">
            <Switch
              id="live-auto-save"
              checked={autoSaveDb}
              onCheckedChange={setAutoSaveDb}
            />
            <Label htmlFor="live-auto-save" className="cursor-pointer space-y-0.5">
              <div className="font-semibold flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-emerald-600" />
                Auto-guardar en base de datos
              </div>
              <p className="text-[10px] text-muted-foreground">Sincroniza marcas nuevas en tu club</p>
            </Label>
          </div>

          <div className="flex items-center justify-between sm:justify-start gap-3">
            <Switch
              id="live-sound"
              checked={soundEnabled}
              onCheckedChange={setSoundEnabled}
            />
            <Label htmlFor="live-sound" className="cursor-pointer space-y-0.5">
              <div className="font-semibold flex items-center gap-1.5">
                {soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5 text-amber-600" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 text-muted-foreground" />
                )}
                Aviso sonoro en vivo
              </div>
              <p className="text-[10px] text-muted-foreground">Chime al terminar serie de tu club</p>
            </Label>
          </div>
        </div>

        {/* METRICAS EN VIVO Y ESTADO DE CICLO */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg border bg-card p-3 space-y-1">
            <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
              <Layers className="h-3.5 w-3.5 text-sky-500" /> Pruebas en Servidor
            </span>
            <div className="text-2xl font-bold font-mono">
              {totalPublishedEvents > 0 ? totalPublishedEvents : "—"}
            </div>
            <span className="text-[10px] text-muted-foreground">Publicadas en el enlace</span>
          </div>

          <div className="rounded-lg border bg-card p-3 space-y-1">
            <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
              <Flame className="h-3.5 w-3.5 text-amber-500" /> Pruebas Nuevas (Sesión)
            </span>
            <div className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400">
              +{sessionNewEventsCount}
            </div>
            <span className="text-[10px] text-muted-foreground">Detectadas en vivo</span>
          </div>

          <div className="rounded-lg border bg-card p-3 space-y-1">
            <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5 text-emerald-500" /> Marcas de {myClubCode}
            </span>
            <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {detectedSwims.length}
            </div>
            <span className="text-[10px] text-muted-foreground">Nadadores de tu equipo</span>
          </div>

          <div className="rounded-lg border bg-card p-3 space-y-1">
            <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-purple-500" /> Próxima Sincronización
            </span>
            <div className="text-2xl font-bold font-mono text-purple-600 dark:text-purple-400">
              {isRunning ? `${countdownSec}s` : "Pausado"}
            </div>
            <span className="text-[10px] text-muted-foreground truncate">
              {lastCheckTime ? `Última: ${lastCheckTime}` : "En espera de inicio"}
            </span>
          </div>
        </div>

        {/* FEED EN TIEMPO REAL DE RESULTADOS DETECTADOS */}
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-500" />
              <h3 className="text-sm font-bold uppercase tracking-wider">
                Feed en Vivo de Tu Club ({myClubCode})
              </h3>
              {detectedSwims.length > 0 && (
                <Badge variant="secondary" className="text-[10px] font-mono">
                  {detectedSwims.length} marca(s)
                </Badge>
              )}
            </div>

            {detectedSwims.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearFeed}
                className="h-7 text-[11px] text-muted-foreground hover:text-foreground gap-1"
              >
                <Trash2 className="h-3 w-3" /> Limpiar feed
              </Button>
            )}
          </div>

          {detectedSwims.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground space-y-2">
              <p className="text-xs font-medium">
                {isRunning
                  ? `Live Server activo escuchando el enlace. Las nuevas marcas de ${myClubCode} aparecerán aquí automáticamente en cuanto sean subidas a la web oficial.`
                  : `Haz clic en "Activar Live Server" para comenzar el monitoreo continuo de ${myClubCode} sobre el enlace.`}
              </p>
              <div className="text-[11px] text-muted-foreground/75">
                Torneo: <span className="font-semibold text-foreground/80">{meetTitle}</span>
              </div>
            </div>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {detectedSwims.map((swim) => (
                <div
                  key={swim.id}
                  className="flex items-center justify-between p-3 rounded-lg border bg-card hover:border-emerald-500/50 transition-all shadow-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-foreground">
                        {swim.swimmerName}
                      </span>
                      <Badge
                        variant="outline"
                        className="text-[10px] py-0 px-1.5 border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold"
                      >
                        {swim.clubCode}
                      </Badge>
                      <Badge variant="secondary" className="text-[9px] py-0 px-1 font-mono">
                        {swim.gender}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground flex items-center gap-2">
                      <span className="font-medium text-foreground/80">
                        Prueba {swim.eventNumber}: {swim.eventName}
                      </span>
                      {swim.place && <span>· Puesto: #{swim.place}</span>}
                      {swim.heat && <span>· Serie {swim.heat}</span>}
                      {swim.lane && <span>· Carril {swim.lane}</span>}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-mono text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                      {swim.timeFormatted}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {swim.detectedAt} · {swim.status}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* TERMINAL DE LOGS DEL SERVIDOR (PLEGABLE) */}
        <div className="border-t pt-3">
          <button
            type="button"
            onClick={() => setShowLogs(!showLogs)}
            className="flex items-center justify-between w-full text-xs text-muted-foreground hover:text-foreground font-semibold py-1 transition-colors"
          >
            <span className="flex items-center gap-1.5">
              <span className={`inline-block h-2 w-2 rounded-full ${isRunning ? "bg-emerald-500" : "bg-muted-foreground"}`}></span>
              Consola del Servidor en Vivo ({logs.length} eventos registrados)
            </span>
            {showLogs ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showLogs && (
            <div className="mt-2 rounded-lg border bg-neutral-950 p-3 font-mono text-[11px] text-neutral-300 space-y-1 max-h-48 overflow-y-auto">
              <div className="flex items-center justify-between pb-1 border-b border-neutral-800 text-[10px] text-neutral-500">
                <span>CONSOLA HTTP LIVE SERVER</span>
                <button
                  type="button"
                  onClick={handleClearLogs}
                  className="hover:text-neutral-300 underline"
                >
                  Limpiar consola
                </button>
              </div>

              {logs.length === 0 ? (
                <p className="text-neutral-600 italic py-2">Sin actividad registrada aún.</p>
              ) : (
                logs.map((log) => (
                  <div key={log.id} className="flex items-start gap-2 leading-relaxed">
                    <span className="text-neutral-500 shrink-0">[{log.timestamp}]</span>
                    <span
                      className={
                        log.level === "success"
                          ? "text-emerald-400 font-semibold"
                          : log.level === "warn"
                          ? "text-amber-400"
                          : log.level === "error"
                          ? "text-rose-400 font-bold"
                          : "text-neutral-300"
                      }
                    >
                      {log.message}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
