/**
 * Centro Unificado de Importación de Resultados — SwimLaneCoach
 * Ubicación: src/components/imports/UnifiedResultsImportHub.tsx
 *
 * Unifica la subida de archivos (HY3, CL2, SD3, ZIP, PDF, Access), enlaces web
 * oficiales (ADAEL, FEVEDA) y pegado directo de tablas en UN SOLO APARTADO,
 * permitiendo al entrenador destinar los resultados a:
 * - Ranking Estadal y Análisis de Rivales
 * - Mis Atletas y Mi Club Registrado
 * - Circuito Oficial ADAEL / FEVEDA 2026
 */

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { isTrustedExtractorMessage } from "@/lib/link-safety";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  UploadCloud,
  Globe,
  Link2,
  FileText,
  ClipboardPaste,
  Trophy,
  Radio,
  Users,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Building2,
  Sparkles,
  Filter,
  Layers,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Calendar,
  RotateCcw,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

import { profileQuery } from "@/lib/profile";
import { coachQuery } from "@/lib/coach-data";
import type { DBSwimmer, ImportConflictRecord } from "@/lib/hytek-bridge";
import { readHytekFile, type ParsedFile } from "@/lib/hytek";
import { IMPORT_MAX_BYTES, validateImportFile } from "@/lib/import-file-guard";
import { readAccessFile, normalizeAccess, type AccessDatabase, type AccessTimeUnit } from "@/lib/access";
import { readPdfLines } from "@/lib/club-document";
import { parseMeetManagerResults } from "@/lib/pdf-results";
import {
  fetchResultsLink,
  startBrowserBatch,
  browserBatchStatus,
} from "@/lib/results-link.functions";
import {
  htmlToLines,
  commaTimes,
  classifyResultsLinkError,
  meetIndexInfo,
  indexFrameUrl,
  meetEventPages,
  extractAllClubsFromParsed,
  type DetectedMeetClub,
  fetchLinkResilient,
  filterToRoster,
  isFramesetHtml,
} from "@/lib/results-link";
import { captureModuleError } from "@/lib/sentry";
import {
  parseMeet2WebUrl,
  meet2webAthletePath,
  meet2webRosterFile,
  meet2webToParsedFile,
  isMeet2WebText,
  parseMeet2WebText,
  type Meet2WebAthleteDetail,
} from "@/lib/meet2web";
import { openMeet2WebEvent, readMeet2WebAthletePages } from "@/lib/meet2web.functions";
import {
  crawlHyTekResults,
  crawlResultToParsedFile,
  parseHyTekPagesFromRecords,
  parseHyTekDirectInput,
  buildBrowserExtractorScript,
  decodeHyTekHtml,
} from "@/lib/hytek-web";
import {
  isFevedaDirectoryUrl,
  parseFevedaDirectory,
  normalizeResultsUrl,
  parseMeetUrlInfo,
  extractUrlsFromText,
  type FevedaMeet,
} from "@/lib/feveda";
import { FEVEDA_LSCS, normalizeTeamCode } from "@/data/fevedaClubs";
import { getCategoryNameByAge } from "@/lib/state-ranking";
import { formatTime } from "@/lib/swim";
import {
  type ImportDestinations,
  type DestinationPreset,
  DESTINATION_PRESETS,
  executeUnifiedImport,
  resolveImportConflictManually,
  type UnifiedImportResult,
} from "@/lib/unified-import";
import type { RepresentationType } from "@/lib/hytek/representationFilter";
import { buildClubGeneralSummaryFromParsed } from "@/lib/hytek/clubSummary";
import { ClubResultsSummaryPanel } from "@/components/results/ClubResultsSummaryPanel";
import { LiveServerLinkReader } from "@/components/imports/LiveServerLinkReader";
import { HytekImportPreflightModal } from "@/components/imports/HytekImportPreflightModal";
import {
  analyzeParsedHytekForPreflight,
  resolveAthleteLinksMap,
  type ClubRosterAthleteRecord,
  type ExistingMeetResultRecord,
} from "@/lib/hytek/hytekImportShield";
import { useAuthClub } from "@/contexts/AuthClubContext";

interface UnifiedResultsImportHubProps {
  onSuccess?: (result: UnifiedImportResult) => void;
  defaultDestinations?: Partial<ImportDestinations>;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export function UnifiedResultsImportHub({
  onSuccess,
  defaultDestinations,
  title,
  subtitle,
  compact = false,
}: UnifiedResultsImportHubProps) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { club: tenantClub } = useAuthClub();
  const { data: profile } = useQuery(profileQuery);
  const { data: coachData } = useQuery(coachQuery);

  const activeClubId = tenantClub?.id || profile?.club?.id || null;

  // Club y Estado Activo del Entrenador
  const myClubCode = useMemo(() => {
    const raw = tenantClub?.federation_code || profile?.club?.code || "JSWIM";
    return normalizeTeamCode(raw).code;
  }, [tenantClub?.federation_code, profile?.club?.code]);

  const clubScopedAthletes: ClubRosterAthleteRecord[] = useMemo(() => {
    const all = (coachData?.athletes ?? []) as any[];
    const scoped = activeClubId
      ? all.filter((a) => !a.club_id || a.club_id === activeClubId)
      : all;
    return scoped.map((a) => ({
      id: a.id,
      club_id: a.club_id ?? activeClubId,
      first_name: a.first_name ?? "",
      last_name: a.last_name ?? "",
      birth_date: a.birth_date ?? null,
      gender: a.gender ?? null,
      federation_id: a.federation_id ?? null,
      team_code: a.teams?.code || myClubCode,
    }));
  }, [coachData?.athletes, activeClubId, myClubCode]);

  const clubScopedExistingResults: ExistingMeetResultRecord[] = useMemo(() => {
    const rows = (coachData?.results ?? []) as any[];
    return rows.map((r) => ({
      id: r.id,
      athlete_id: r.athlete_id,
      meet_id: r.meet_id,
      meet_name: r.meets?.name ?? null,
      meet_start_date: r.meets?.start_date ?? null,
      distance: r.events?.distance ?? 0,
      stroke: r.events?.stroke ?? 1,
      course: r.course ?? null,
      round: r.round ?? "F",
      final_time_ms: r.final_time_ms ?? null,
      seed_time_ms: r.seed_time_ms ?? null,
    }));
  }, [coachData?.results]);

  // Atletas del club en base de datos para resolución difusa y rescate de siglas (ADAEL, LAR, UNAT)
  const dbSwimmers: DBSwimmer[] = useMemo(() => {
    return clubScopedAthletes.map((a) => ({
      id: a.id,
      full_name: `${a.last_name || ""}, ${a.first_name || ""}`.trim(),
      dob: a.birth_date,
      fed_id: a.federation_id,
      is_club_member: true,
      team_code: a.team_code || myClubCode,
      aliases: [myClubCode, a.team_code].filter((x): x is string => Boolean(x)),
    }));
  }, [clubScopedAthletes, myClubCode]);

  const myClubName = tenantClub?.name || profile?.club?.name || "Mi Club";
  const myClubState = tenantClub?.association || profile?.club?.region_lsc || "Lara";

  // Tab de entrada: archivo | enlace | live-server | texto
  const [inputTab, setInputTab] = useState<"file" | "link" | "live-server" | "paste">("file");

  // Estado del Archivo / Drag & Drop
  const [isDragging, setIsDragging] = useState(false);
  const [isReadingFile, setIsReadingFile] = useState(false);

  // Estado del Enlace Web
  const [linkUrl, setLinkUrl] = useState("");
  // Decisión del dueño: los sitios protegidos se leen solos, sin pedir confirmación.
  const [allowBrowser, setAllowBrowser] = useState(true);
  const [isFetchingLink, setIsFetchingLink] = useState(false);
  const [linkProgressText, setLinkProgressText] = useState<string | null>(null);
  const [fevedaMeets, setFevedaMeets] = useState<FevedaMeet[] | null>(null);
  const [blockedHostError, setBlockedHostError] = useState<{
    message: string;
    targetUrl: string;
    hostname: string;
  } | null>(null);

  // Estado del Pegado de Texto
  const [pastedText, setPastedText] = useState("");
  const [isProcessingText, setIsProcessingText] = useState(false);

  // Datos Parseados Cargados en el Hub
  const [parsedData, setParsedData] = useState<ParsedFile | null>(null);
  const [sourceName, setSourceName] = useState<string>("");
  // Enlaces, tablas pegadas y lectura del navegador: solo atletas ya registrados.
  const [registeredOnly, setRegisteredOnly] = useState(false);
  const [saveGeneralRanking, setSaveGeneralRanking] = useState(true);

  // Edición rápida de la competencia
  const [meetName, setMeetName] = useState("");
  const [meetStartDate, setMeetStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [meetEndDate, setMeetEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [meetCourse, setMeetCourse] = useState<"LCM" | "SCM" | "SCY">("LCM");

  // Destinos de los Resultados: Por defecto EXCLUSIVO para el equipo configurado
  const [selectedPreset, setSelectedPreset] = useState<DestinationPreset>("my_club_only");
  const [destinations, setDestinations] = useState<ImportDestinations>({
    stateRanking: defaultDestinations?.stateRanking ?? false,
    myClub: defaultDestinations?.myClub ?? true,
    officialCircuit: defaultDestinations?.officialCircuit ?? true,
    teamDatabases: defaultDestinations?.teamDatabases ?? false,
  });

  // Filtro de Clubes (Opcional) y Tipo de Representación obligatorio en campeonato
  const [representationType, setRepresentationType] = useState<RepresentationType>("club");
  const [showClubFilter, setShowClubFilter] = useState(false);
  const [selectedClubCodes, setSelectedClubCodes] = useState<Set<string>>(new Set());

  // Proceso de Importación y Modal Pre-Flight obligatorio
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<number | null>(null);
  const [importStatusStage, setImportStatusStage] = useState<string>("");
  const [importSuccessResult, setImportSuccessResult] = useState<UnifiedImportResult | null>(null);
  const [selectedAssociationByConflict, setSelectedAssociationByConflict] = useState<Record<string, string>>({});

  // Server functions para lectura web
  const fetchLink = useServerFn(fetchResultsLink);
  const startBatch = useServerFn(startBrowserBatch);
  const batchStatus = useServerFn(browserBatchStatus);
  const openMeet2Web = useServerFn(openMeet2WebEvent);
  const readMeet2WebPages = useServerFn(readMeet2WebAthletePages);
  // Evento de Meet2Web cuyos resultados vende el organizador (requiere código de acceso)
  const [meet2webLocked, setMeet2webLocked] = useState<{ name: string; url: string } | null>(null);

  const registeredRoster = () =>
    ((coachData?.athletes ?? []) as any[]).map((a) => ({
      id: a.id as string,
      first_name: (a.first_name ?? "") as string,
      last_name: (a.last_name ?? "") as string,
      birth_date: (a.birth_date ?? null) as string | null,
      gender: (a.gender ?? null) as string | null,
      federation_id: (a.federation_id ?? null) as string | null,
      tm_athlete_id: (a.tm_athlete_id ?? null) as string | null,
    }));

  // Meet2Web: lee la lista pública de atletas y abre solo las páginas de los atletas ya registrados.
  const handleMeet2Web = async (slug: string, link: string) => {
    setLinkProgressText("Abriendo el evento en Meet2Web...");
    const opened = await openMeet2Web({ data: { slug } });
    if (opened.locked) {
      setMeet2webLocked({ name: opened.meet?.name ?? "Este evento", url: link });
      toast.info("Este evento de Meet2Web pide un código de acceso para ver los resultados. Sigue los pasos de abajo.");
      return;
    }
    const meet = opened.meet ?? { name: slug, startDate: null, endDate: null, course: "LCM", location: null };
    const roster = registeredRoster();
    if (!roster.length) {
      throw new Error("Aún no tienes atletas registrados. Registra primero a tus atletas para extraer sus resultados.");
    }
    const mine = filterToRoster(meet2webRosterFile(meet, opened.athletes), roster).parsed.athletes;
    if (!mine.length) {
      throw new Error(
        `Meet2Web lista ${opened.athletes.length} nadadores en este evento, pero ninguno coincide con tus atletas registrados. No se guardó nada.`
      );
    }
    const wanted = new Set(mine.map((a) => a.key));
    const paths = opened.athletes.map(meet2webAthletePath).filter((path) => wanted.has(`m2w:${path}`));
    const details: Meet2WebAthleteDetail[] = [];
    let failed = 0;
    for (let i = 0; i < paths.length; i += 20) {
      setLinkProgressText(`Leyendo resultados de tus atletas (${Math.min(i + 20, paths.length)} de ${paths.length})...`);
      const part = await readMeet2WebPages({ data: { slug, paths: paths.slice(i, i + 20) } });
      details.push(...part.details);
      failed += part.failed;
    }
    const parsed = meet2webToParsedFile(meet, details);
    if (!parsed.results.length) {
      throw new Error("Tus atletas aparecen en el evento, pero Meet2Web todavía no publica sus tiempos.");
    }
    setupStagedData(parsed, link, true);
    toast.success(
      `Meet2Web: ${parsed.results.length} resultados de ${details.length} de tus atletas (${opened.athletes.length} nadadores en el evento).`
    );
    if (failed) toast.warning(`No se pudo abrir la página de ${failed} atleta(s). Vuelve a intentarlo para completarlos.`);
  };

  // Recepción automática vía postMessage cuando el usuario ejecuta el extractor en la pestaña oficial
  // Solo se acepta el paquete que envía la pestaña que esta pantalla abrió, y desde ese mismo sitio.
  const extractorTab = useRef<{ win: Window | null; url: string } | null>(null);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const payload = event.data;
      if (!payload || payload.type !== "SWIMLANE_HYTEK_BUNDLE" || !Array.isArray(payload.pages)) {
        return;
      }
      const opened = extractorTab.current;
      if (
        !isTrustedExtractorMessage({
          origin: event.origin,
          fromOpenedTab: !!opened?.win && event.source === opened.win,
          openedUrl: opened?.url,
          meetUrl: payload.meetUrl,
        })
      ) {
        return;
      }
      try {
        const crawl = parseHyTekPagesFromRecords({
          meetUrl: payload.meetUrl || linkUrl || "https://feveda.org/",
          indexHtml: payload.indexHtml,
          pages: payload.pages,
        });
        if (!crawl.events.length) {
          toast.error("El paquete recibido no contiene pruebas con marcas válidas.");
          return;
        }
        const parsed = crawlResultToParsedFile(crawl);
        const urlInfo = parseMeetUrlInfo(payload.meetUrl || linkUrl || "");
        if (urlInfo.meetName) parsed.meet.name = urlInfo.meetName;
        if (urlInfo.year) parsed.meet.startDate = `${urlInfo.year}-01-01`;
        if (urlInfo.course) parsed.meet.course = urlInfo.course;

        setupStagedData(parsed, payload.meetUrl || "Extracción Directa Navegador", true);
        setBlockedHostError(null);
        toast.success(
          `¡Sincronización completa! ${parsed.results.length} resultados de ${parsed.teams.length} clubes (${crawl.events.length} pruebas).`
        );
      } catch (err: any) {
        toast.error(err?.message || "No se pudo procesar el paquete de resultados recibido.");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [linkUrl]);

  // 1. CARGA DE ARCHIVOS (.hy3, .cl2, .sd3, .ev3, .zip, .pdf, .mdb, .htm, .html, .json)
  const handleFileDropOrPick = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || isReadingFile) return;
    setIsReadingFile(true);
    setBlockedHostError(null);
    setImportSuccessResult(null);

    const files = Array.from(fileList);
    const file = files[0];
    try {
      for (const candidate of files) {
        validateImportFile(candidate, {
          allowedExtensions: [".hy3", ".cl2", ".sd3", ".ev3", ".zip", ".pdf", ".mdb", ".htm", ".html", ".json"],
          maxBytes: IMPORT_MAX_BYTES.archiveOrDb,
        });
      }
      // Lote de múltiples archivos .htm / .html o un único .htm / .html / .json
      if (files.every((f) => /\.(html?|json)$/i.test(f.name))) {
        if (files.length === 1 && /\.json$/i.test(file.name)) {
          const text = await file.text();
          const crawl = parseHyTekDirectInput(text, file.name.replace(/\.json$/i, ""));
          if (!crawl) {
            throw new Error("El archivo JSON no contiene un paquete de resultados HY-TEK válido.");
          }
          const parsed = crawlResultToParsedFile(crawl);
          setupStagedData(parsed, file.name);
          toast.success(
            `Paquete cargado: ${parsed.results.length} resultados de ${parsed.teams.length} clubes (${crawl.events.length} pruebas)`
          );
          return;
        }

        const pageRecords = await Promise.all(
          files.map(async (f) => ({
            url: f.name,
            html: decodeHyTekHtml(await f.arrayBuffer()),
          }))
        );
        const crawl = parseHyTekPagesFromRecords({
          fallbackName: file.name.replace(/\.html?$/i, ""),
          pages: pageRecords,
        });
        if (crawl.events.length > 0 && (crawl.stats.individualSwims > 0 || crawl.stats.relaySwims > 0)) {
          const parsed = crawlResultToParsedFile(crawl);
          setupStagedData(parsed, files.length > 1 ? `${files.length} archivos HTM` : file.name);
          toast.success(
            `HTML leído: ${parsed.results.length} resultados de ${parsed.teams.length} clubes (${crawl.events.length} pruebas)`
          );
          return;
        }
        const fallbackLines = pageRecords.flatMap((p) => htmlToLines(p.html)).map(commaTimes);
        const fallbackParsed = parseMeetManagerResults(fallbackLines, file.name.replace(/\.html?$/i, ""));
        if (!fallbackParsed.results.length) {
          throw new Error("No se detectaron marcas de natación en los archivos HTML seleccionados.");
        }
        setupStagedData(fallbackParsed, file.name);
        toast.success(`HTML leído: ${fallbackParsed.results.length} resultados de ${fallbackParsed.teams.length} clubes`);
        return;
      }

      // PDF Meet Manager
      if (/\.pdf$/i.test(file.name)) {
        if (file.size > 15 * 1024 * 1024) throw new Error("El archivo PDF debe pesar menos de 15 MB.");
        const lines = await readPdfLines(file);
        const baseName = file.name.replace(/\.pdf$/i, "");
        const parsed = parseMeetManagerResults(lines, baseName);
        if (!parsed.results.length) {
          throw new Error("No se detectaron marcas individuales en este PDF. Asegúrate de que sea un reporte oficial de Meet Manager.");
        }
        setupStagedData(parsed, file.name);
        toast.success(`PDF leído: ${parsed.results.length} resultados de ${parsed.teams.length} clubes`);
        return;
      }

      // MS Access .mdb
      if (/\.mdb$/i.test(file.name)) {
        const db = await readAccessFile(file);
        const normalized = normalizeAccess(db, "seconds", "LCM");
        if (!normalized.length || !normalized[0].athletes.length) {
          throw new Error("No se encontraron nadadores ni tiempos compatibles en la base de datos Access (.mdb).");
        }
        setupStagedData(normalized[0], file.name);
        toast.success(`Access .mdb leído: ${normalized[0].results.length} resultados`);
        return;
      }

      // Hy-Tek .hy3, .cl2, .sd3, .zip (incluyendo ZIPs anidados)
      setImportStatusStage("Leyendo archivo ZIP / Hy-Tek...");
      const hytekResults = await readHytekFile(file);
      if (!hytekResults.length) {
        throw new Error("Formato no reconocido. Sube un archivo .hy3, .cl2, .sd3, .zip, .pdf o .htm/.json de Meet Manager.");
      }

      // Tomamos el primer archivo de resultados con pruebas
      const chosen = hytekResults.find((r) => r.parsed.results.length > 0) || hytekResults[0];
      setupStagedData(chosen.parsed, chosen.name || file.name);
      // Abrir automáticamente el Modal Pre-Flight obligatorio antes de guardar en Supabase
      setPreflightOpen(true);
      toast.success(`Archivo analizado (${chosen.parsed.athletes.length} atletas). Revisa la vista previa antes de guardar.`);
    } catch (err: any) {
      captureModuleError("hytek-parser", err, { action: "read_hytek_file" });
      const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "";
      const safeMsg = msg
        ? msg.split(/\r?\n/)[0]!.replace(/[A-Za-z]:\\[^\s"']+/g, "[ruta]").replace(/\/(?:Users|home|var|tmp|srv|app)\/[^\s"']+/g, "[ruta]").slice(0, 260)
        : "No se pudo leer el archivo. Revisa el formato.";
      toast.error(safeMsg);
    } finally {
      setIsReadingFile(false);
    }
  };

  // 2. EXTRACCIÓN POR ENLACE WEB (ADAEL / FEVEDA)
  // Descarga en un solo lote todas las pruebas de un sitio protegido (una página por prueba).
  const downloadProtectedBatch = async (pages: string[]): Promise<Map<string, string>> => {
    const found = new Map<string, string>();
    const { id } = await startBatch({ data: { urls: pages } });
    if (!id) return found;
    const keep = (list: { url: string; html: string }[]) => {
      for (const p of list) if (p.html && pages.includes(p.url)) found.set(p.url, p.html);
    };
    // Un torneo de ~140 pruebas tarda varios minutos: esperar hasta 10 y conservar lo ya descargado.
    for (let tries = 0; tries < 200; tries++) {
      await new Promise((r) => setTimeout(r, 3000));
      const st = await batchStatus({ data: { id } });
      setLinkProgressText(`Descargando pruebas protegidas: ${st.completed}/${st.total || pages.length}...`);
      keep(st.pages);
      if (st.status === "failed") break;
      if (st.status !== "completed") continue;
      let nextCursor = st.next;
      while (nextCursor) {
        const page = await batchStatus({ data: { id, next: nextCursor } });
        keep(page.pages);
        nextCursor = page.next;
      }
      break;
    }
    return found;
  };

  const handleFetchLink = async (targetUrl?: string, forceBrowser = false) => {
    const useBrowser = allowBrowser || forceBrowser;
    if (forceBrowser) setAllowBrowser(true);
    const raw = (targetUrl || linkUrl).trim();
    if (!raw) {
      toast.error("Ingresa una URL válida de resultados (ej. adael.com.ve o natacionvenezuela.com).");
      return;
    }

    const cleanLink = normalizeResultsUrl(raw);
    setLinkUrl(cleanLink);
    setBlockedHostError(null);
    setMeet2webLocked(null);
    setFevedaMeets(null);
    setImportSuccessResult(null);
    setIsFetchingLink(true);
    setLinkProgressText("Conectando con el servidor de natación...");

    const safeFetchLink = (u: string) =>
      fetchLinkResilient(u, fetchLink, {
        allowBrowser: useBrowser,
        onProgress: (msg) => setLinkProgressText(msg),
      });

    try {
      const meet2web = parseMeet2WebUrl(cleanLink);
      if (meet2web) {
        await handleMeet2Web(meet2web.slug, cleanLink);
        return;
      }

      // Directorio FEVEDA
      if (isFevedaDirectoryUrl(cleanLink)) {
        setLinkProgressText("Consultando índice de torneos FEVEDA...");
        const res = await safeFetchLink(cleanLink);
        if (res.kind === "html") {
          const meets = parseFevedaDirectory(res.html || "", res.url);
          if (meets.length > 0) {
            setFevedaMeets(meets);
            toast.info(`Se encontraron ${meets.length} campeonatos en FEVEDA. Selecciona uno abajo.`);
            setIsFetchingLink(false);
            setLinkProgressText(null);
            return;
          }
        }
      }

      // Descarga de HTML o PDF con resiliencia multitúnel
      const res = await safeFetchLink(cleanLink);
      const urlInfo = parseMeetUrlInfo(cleanLink);
      const name =
        urlInfo.meetName ||
        decodeURIComponent(new URL(res.url).pathname.split("/").filter(Boolean).pop() ?? "Torneo Oficial").replace(
          /\.(pdf|html?)$/i,
          ""
        ) ||
        "Torneo Oficial";

      let lines: string[] = [];
      let eventParsed: ParsedFile[] | null = null;
      let info: ReturnType<typeof meetIndexInfo> | null = null;

      if (res.kind === "pdf") {
        setLinkProgressText("Extrayendo texto del PDF oficial...");
        const bytes = Uint8Array.from(atob(res.base64 || ""), (c) => c.charCodeAt(0));
        lines = await readPdfLines(new File([bytes], `${name}.pdf`, { type: "application/pdf" }));
      } else {
        // Intento prioritario con el motor especializado de crawling de eventos HY-TEK (reutilizando HTML raíz)
        try {
          // Sitio protegido (p. ej. FEVEDA): localizar el índice y bajar todas las pruebas en un solo lote.
          let crawlRootHtml = res.html || "";
          let crawlRootUrl = res.url;
          let pageCache: Map<string, string> | null = null;
          let indexInfo: ReturnType<typeof meetIndexInfo> | null = null;
          if (res.via === "browser") {
            if (!meetEventPages(crawlRootHtml, crawlRootUrl).length) {
              const frame =
                indexFrameUrl(crawlRootHtml, crawlRootUrl) ??
                (isFramesetHtml(crawlRootHtml) ? new URL("evtindex.htm", crawlRootUrl).toString() : null);
              if (frame) {
                setLinkProgressText("Abriendo el índice de pruebas del torneo...");
                const idx = await safeFetchLink(frame);
                if (idx.kind === "html" && idx.html) {
                  crawlRootHtml = idx.html;
                  crawlRootUrl = frame;
                }
              }
            }
            const protectedPages = meetEventPages(crawlRootHtml, crawlRootUrl);
            if (protectedPages.length) {
              indexInfo = meetIndexInfo(res.html || "", crawlRootHtml);
              setLinkProgressText(`Descargando ${protectedPages.length} pruebas protegidas...`);
              pageCache = await downloadProtectedBatch(protectedPages);
            }
          }
          const cache = pageCache;

          setLinkProgressText("Analizando pruebas y resultados HY-TEK...");
          const crawl = await crawlHyTekResults(cleanLink, {
            allowBrowser: useBrowser,
            prefetchedRootHtml: crawlRootHtml,
            prefetchedRootUrl: crawlRootUrl,
            onProgress: (p) => setLinkProgressText(p.message),
            ...(cache && cache.size
              ? {
                  fetchFn: async (u: string) => {
                    const cached = cache.get(u);
                    if (cached) return cached;
                    const r = await safeFetchLink(u);
                    if (r.kind === "html" && r.html) return r.html;
                    throw new Error("Prueba sin contenido");
                  },
                }
              : {}),
          });

          if (crawl.events.length > 0 && (crawl.stats.individualSwims > 0 || crawl.stats.relaySwims > 0)) {
            const parsed = crawlResultToParsedFile(crawl);
            if (urlInfo.meetName) parsed.meet.name = urlInfo.meetName;
            if (urlInfo.year) parsed.meet.startDate = `${urlInfo.year}-01-01`;
            if (urlInfo.course) parsed.meet.course = urlInfo.course;
            // El índice oficial trae el nombre y las fechas reales del torneo
            if (indexInfo?.title) parsed.meet.name = indexInfo.title;
            if (indexInfo?.startDate) {
              parsed.meet.startDate = indexInfo.startDate;
              parsed.meet.endDate = indexInfo.endDate ?? indexInfo.startDate;
            }

            setupStagedData(parsed, cleanLink, true);
            toast.success(
              `Campeonato importado: ${parsed.results.length} resultados de ${parsed.teams.length} clubes (${crawl.events.length} pruebas)`
            );
            return;
          }
        } catch {
          // Continuar con el lector recursivo por páginas si el crawler especializado no completó
        }

        // Meet Manager web results: seguir recursivamente hasta encontrar el marco con las pruebas
        let indexHtml = res.html || "";
        let indexUrl = res.url;
        let protectedSite = res.via === "browser";
        const visited = new Set([indexUrl]);

        for (let depth = 0; depth < 5 && !meetEventPages(indexHtml, indexUrl).length; depth++) {
          const frame =
            indexFrameUrl(indexHtml, indexUrl) ??
            (isFramesetHtml(indexHtml) ? new URL("evtindex.htm", indexUrl).toString() : null);
          if (!frame || visited.has(frame)) break;
          visited.add(frame);
          setLinkProgressText("Siguiendo estructura de pruebas del torneo...");
          const idx = await safeFetchLink(frame);
          if (idx.kind !== "html") break;
          indexHtml = idx.html || "";
          indexUrl = idx.url;
          protectedSite ||= idx.via === "browser";
        }

        const pages = meetEventPages(indexHtml, indexUrl);
        if (pages.length) {
          info = meetIndexInfo(res.html || "", indexHtml);
          const htmls: string[] = new Array(pages.length).fill("");
          let done = 0;
          let next = 0;
          setLinkProgressText(`Extrayendo ${pages.length} pruebas del campeonato (0/${pages.length})...`);

          if (protectedSite) {
            try {
              const got = await downloadProtectedBatch(pages);
              pages.forEach((u, i) => {
                const h = got.get(u);
                if (h) htmls[i] = h;
              });
            } catch {
              // fallback a descarga concurrente
            }
          }

          // Descarga directa mediante pool de workers concurrentes (para ADAEL, Natación Venezuela, etc.)
          if (htmls.some((h) => !h)) {
            const worker = async () => {
              while (next < pages.length) {
                const i = next++;
                if (htmls[i]) continue;
                for (let attempt = 0; attempt < 3 && !htmls[i]; attempt++) {
                  const pageUrl = pages[i];
                  if (!pageUrl) break;
                  try {
                    const r = await safeFetchLink(pageUrl);
                    if (r.kind === "html" && r.html) {
                      htmls[i] = r.html;
                    }
                  } catch {
                    // reintentar
                  }
                }
                setLinkProgressText(`Descargando pruebas: ${++done}/${pages.length}...`);
              }
            };
            await Promise.all(Array.from({ length: 6 }, worker));
          }

          const validHtmls = htmls.filter(Boolean);
          if (validHtmls.length === 0) {
            throw new Error("No se pudo descargar ninguna prueba del campeonato.");
          }

          lines = validHtmls.flatMap((h) => htmlToLines(h));
        } else if (!lines.length) {
          lines = htmlToLines(res.html || "");
          info = meetIndexInfo(res.html || "", res.html || "");
        }
      }

      setLinkProgressText("Normalizando tiempos y categorías...");
      lines = lines.map(commaTimes);
      const parsed = parseMeetManagerResults(lines, name);

      if (!parsed.results.length) {
        throw new Error("No se reconocieron tiempos de natación en la dirección web indicada.");
      }

      if (urlInfo.meetName) parsed.meet.name = urlInfo.meetName;
      if (urlInfo.year) parsed.meet.startDate = `${urlInfo.year}-01-01`;
      if (urlInfo.course) parsed.meet.course = urlInfo.course;

      setupStagedData(parsed, cleanLink, true);
      toast.success(`Enlace procesado: ${parsed.results.length} resultados de ${parsed.teams.length} clubes`);
    } catch (err: any) {
      const msg = err?.message || "Error al conectar con el servidor.";
      const issue = classifyResultsLinkError(msg);
      const isProtectionBlock =
        Boolean(issue) ||
        /cloudflare|antibot|verificaci[oó]n|lectura directa|403|530|navegador personal/i.test(msg);

      let host = "el servidor";
      try {
        host = new URL(cleanLink).hostname;
      } catch {}

      if (isProtectionBlock) {
        setBlockedHostError({
          message: msg,
          targetUrl: cleanLink,
          hostname: host,
        });
        if (issue === "credits") setAllowBrowser(false);
        toast.info(
          `${host} exige verificación de navegador (Cloudflare). Usa los pasos rápidos abajo para importar todo el torneo gratis.`
        );
      } else {
        toast.error(msg);
      }
    } finally {
      setIsFetchingLink(false);
      setLinkProgressText(null);
    }
  };

  // Helper común para parsear texto pegado, HTML o JSON completo del extractor HY-TEK
  const parseDirectOrFallback = (rawText: string, fallbackTitle: string, courseFallback: "LCM" | "SCM" | "SCY") => {
    if (isMeet2WebText(rawText)) {
      const m2w = parseMeet2WebText(rawText, fallbackTitle, courseFallback);
      if (m2w.results.length) return { parsed: m2w, eventCount: 0 };
    }
    const crawl = parseHyTekDirectInput(rawText, fallbackTitle);
    if (crawl && crawl.events.length > 0 && (crawl.stats.individualSwims > 0 || crawl.stats.relaySwims > 0)) {
      const parsed = crawlResultToParsedFile(crawl);
      return { parsed, eventCount: crawl.events.length };
    }
    const lines = htmlToLines(rawText).map(commaTimes);
    const parsed = parseMeetManagerResults(lines, fallbackTitle, courseFallback);
    return { parsed, eventCount: 0 };
  };

  // Copiar script extractor para pestaña abierta de feveda.org
  const handleCopyBrowserExtractor = async () => {
    try {
      const script = buildBrowserExtractorScript();
      await navigator.clipboard.writeText(script);
      toast.success(
        "Extractor copiado. En la pestaña de resultados abre la Consola (F12 -> Console), pega (Ctrl+V) y presiona Enter."
      );
    } catch {
      toast.error("No se pudo copiar al portapapeles.");
    }
  };

  // 3. EXTRACCIÓN POR TEXTO PEGADO (Inmune a 530 / Cloudflare)
  const handleProcessPastedText = async () => {
    const raw = pastedText.trim();
    if (!raw) {
      toast.error("Pega primero la tabla, código HTML o paquete JSON de resultados en el área de texto.");
      return;
    }

    setIsProcessingText(true);
    setBlockedHostError(null);
    setImportSuccessResult(null);

    try {
      const title = meetName.trim() || "Competencia Estadal";
      const { parsed, eventCount } = parseDirectOrFallback(raw, title, meetCourse);

      if (!parsed.results.length) {
        throw new Error("No se detectaron nadadores ni marcas válidas en el texto pegado.");
      }

      setupStagedData(parsed, eventCount ? `Paquete HY-TEK (${eventCount} pruebas)` : "Tabla de Texto Pegado", true);
      toast.success(`Texto procesado: ${parsed.results.length} marcas de ${parsed.teams.length} clubes`);
    } catch (err: any) {
      toast.error(err?.message || "Error al procesar el texto.");
    } finally {
      setIsProcessingText(false);
    }
  };

  // Pegar directamente desde portapapeles
  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast.warning("El portapapeles está vacío.");
        return;
      }
      setPastedText(text);
      toast.info("Texto pegado desde el portapapeles. Pulsa «Procesar texto».");
    } catch {
      toast.error("No se pudo acceder al portapapeles automáticamente. Pega con Ctrl+V.");
    }
  };

  // Extracción automática directa del portapapeles en 1 clic (soporta tablas, HTML y JSON completo)
  const handleAutoClipboardExtract = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        toast.error("Tu navegador no permite lectura directa del portapapeles. Pega el texto manualmente con Ctrl+V.");
        setInputTab("paste");
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        toast.warning("El portapapeles está vacío. Copia primero los resultados (Ctrl+A y Ctrl+C) o usa el Extractor Automático.");
        setInputTab("paste");
        return;
      }

      // Evitar procesar el propio script si el usuario aún lo tiene copiado
      if (text.trim().startsWith("(async()=>{")) {
        toast.warning("Aún tienes el script en el portapapeles. Ejecútalo primero en la Consola (F12) de la pestaña de resultados.");
        return;
      }

      setPastedText(text);
      setIsProcessingText(true);

      const urlInfo = parseMeetUrlInfo(linkUrl);
      const title = meetName.trim() || urlInfo.meetName || "Torneo Oficial";
      const course = urlInfo.course || meetCourse || "LCM";
      const { parsed, eventCount } = parseDirectOrFallback(text, title, course);

      if (!parsed.results.length) {
        toast.error("No se detectaron marcas válidas en el portapapeles. Asegúrate de copiar una tabla de resultados o ejecutar el Extractor Automático.");
        setInputTab("paste");
        setIsProcessingText(false);
        return;
      }

      if (urlInfo.meetName && !eventCount) parsed.meet.name = urlInfo.meetName;
      if (urlInfo.year && !eventCount) parsed.meet.startDate = `${urlInfo.year}-01-01`;

      setupStagedData(
        parsed,
        eventCount ? `Extracción Completa (${eventCount} pruebas)` : "Resultados Copiados de Portapapeles",
        true
      );
      setBlockedHostError(null);
      toast.success(`¡Éxito! Se extrajeron ${parsed.results.length} resultados de ${parsed.teams.length} clubes sin usar créditos.`);
    } catch (err: any) {
      toast.error(err?.message || "No se pudo leer del portapapeles. Pega el texto manualmente con Ctrl+V.");
      setInputTab("paste");
    } finally {
      setIsProcessingText(false);
    }
  };

  // Inicializar los datos cargados en el formulario de configuración
  const setupStagedData = (parsed: ParsedFile, source: string, extracted = false) => {
    setRegisteredOnly(extracted);
    setParsedData(parsed);
    setSourceName(source);

    const today = new Date().toISOString().slice(0, 10);
    setMeetName(parsed.meet.name?.trim() || "Competencia Oficial");
    setMeetStartDate(parsed.meet.startDate || today);
    setMeetEndDate(parsed.meet.endDate || parsed.meet.startDate || today);
    setMeetCourse(
      parsed.meet.course === "LCM" || parsed.meet.course === "SCM" || parsed.meet.course === "SCY"
        ? parsed.meet.course
        : "LCM"
    );

    if (extracted) {
      setSelectedPreset("my_club_only");
      setDestinations((prev) => ({ ...prev, stateRanking: false, teamDatabases: false, myClub: true }));
      setSelectedClubCodes(new Set([normalizeTeamCode(myClubCode).code]));
      return;
    }

    // Auto-detección y preselección EXCLUSIVA de nuestro equipo
    const normMyClub = normalizeTeamCode(myClubCode).code;
    const detected = extractAllClubsFromParsed(parsed, myClubCode);
    const foundMyClub = detected.find((c) => c.code === normMyClub);

    if (foundMyClub) {
      setSelectedClubCodes(new Set([normMyClub]));
      toast.success(
        `Detectado tu equipo ${normMyClub} (${foundMyClub.resultCount} marcas, ${foundMyClub.athleteCount} nadadores). Se importará de forma exclusiva.`
      );
    } else if (detected.length === 1) {
      setSelectedClubCodes(new Set([detected[0].code]));
    } else if (detected.length > 0) {
      setSelectedClubCodes(new Set([detected[0].code]));
      toast.info(
        `Se detectaron ${detected.length} equipos. Confirma cuál es tu club para importar únicamente sus resultados.`
      );
    } else {
      setSelectedClubCodes(new Set([normMyClub]));
    }
  };

  // Clubes agrupados y clasificados
  const detectedClubs: DetectedMeetClub[] = useMemo(() => {
    if (!parsedData) return [];
    return extractAllClubsFromParsed(parsedData, myClubCode);
  }, [parsedData, myClubCode]);

  // Desglose de categorías
  const detectedCategories = useMemo(() => {
    if (!parsedData) return [];
    const athMap = new Map(parsedData.athletes.map((a) => [a.key, a]));
    const refYear = Number(meetStartDate.slice(0, 4)) || 2026;
    const counts: Record<string, number> = {};

    for (const r of parsedData.results) {
      if (!r.finalMs || r.finalMs <= 0 || r.isDq) continue;
      const ath = athMap.get(r.athleteKey);
      const birth = ath?.birthDate || `${refYear - 14}-01-01`;
      const birthYear = parseInt(birth.slice(0, 4), 10) || refYear - 14;
      const age = refYear - birthYear;
      const cat = getCategoryNameByAge(age);
      counts[cat] = (counts[cat] || 0) + 1;
    }

    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [parsedData, meetStartDate]);

  // Resumen general completo del club extraído directamente del archivo/enlace cargado
  const previewClubSummary = useMemo(() => {
    if (!parsedData) return null;
    const selectedArr = Array.from(selectedClubCodes);
    const activeCode =
      selectedArr.length === 1
        ? selectedArr[0]
        : !destinations.stateRanking
          ? myClubCode
          : "ALL";
    const clubMeta = detectedClubs.find((c) => c.code === activeCode);
    return buildClubGeneralSummaryFromParsed(
      {
        ...parsedData,
        meet: {
          ...parsedData.meet,
          name: meetName.trim() || parsedData.meet.name || "Torneo Oficial",
          startDate: meetStartDate,
          endDate: meetEndDate || meetStartDate,
          course: meetCourse,
        },
      },
      {
        targetClubCode: activeCode,
        targetClubName: clubMeta?.name || (activeCode === myClubCode ? myClubName : undefined),
        representationType,
        scopeLabel: `Vista Previa · ${meetName.trim() || parsedData.meet.name || "Torneo"}`,
      }
    );
  }, [
    parsedData,
    selectedClubCodes,
    destinations.stateRanking,
    myClubCode,
    myClubName,
    detectedClubs,
    meetName,
    meetStartDate,
    meetEndDate,
    meetCourse,
    representationType,
  ]);

  // Vista previa: cuántos atletas registrados aparecen en lo extraído
  const registeredPreview = useMemo(() => {
    if (!parsedData || !registeredOnly) return null;
    const roster = ((coachData?.athletes ?? []) as any[]).map((a) => ({
      id: a.id as string,
      first_name: (a.first_name ?? "") as string,
      last_name: (a.last_name ?? "") as string,
      birth_date: (a.birth_date ?? null) as string | null,
      gender: (a.gender ?? null) as string | null,
      federation_id: (a.federation_id ?? null) as string | null,
      tm_athlete_id: (a.tm_athlete_id ?? null) as string | null,
    }));
    const total = new Set(parsedData.athletes.map((a) => a.key)).size;
    const r = filterToRoster(parsedData, roster);
    return { found: r.found, results: r.parsed.results.length, names: r.names, others: total - r.parsed.athletes.length, rosterSize: roster.length };
  }, [parsedData, registeredOnly, coachData?.athletes]);

  // Selección de preset
  const handleApplyPreset = (preset: DestinationPreset) => {
    setSelectedPreset(preset);
    if (preset !== "custom") {
      setDestinations(DESTINATION_PRESETS[preset].destinations);
    }
  };

  const handleToggleDestination = (key: keyof ImportDestinations) => {
    setDestinations((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      setSelectedPreset("custom");
      return next;
    });
  };

  // Seleccionar / Deseleccionar clubes
  const handleToggleClub = (code: string) => {
    setSelectedClubCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const handleSelectAllClubs = (select: boolean) => {
    if (select && parsedData) {
      setSelectedClubCodes(new Set(parsedData.teams.map((t) => normalizeTeamCode(t.code).code)));
    } else {
      setSelectedClubCodes(new Set());
    }
  };

  const handleSelectOnlyLaraClubs = () => {
    const laraCodes = new Set<string>();
    detectedClubs.forEach((c) => {
      if (c.state.toLowerCase() === "lara" || c.lsc.toUpperCase() === "ADAEL") {
        laraCodes.add(c.code);
      }
    });
    setSelectedClubCodes(laraCodes);
    toast.info(`Seleccionados ${laraCodes.size} clubes de Lara`);
  };

  const preflightAnalysis = useMemo(() => {
    if (!parsedData) return null;
    return analyzeParsedHytekForPreflight({
      parsed: {
        ...parsedData,
        meet: {
          ...parsedData.meet,
          name: meetName.trim() || parsedData.meet.name || "Torneo Oficial",
          startDate: meetStartDate,
          endDate: meetEndDate || meetStartDate,
          course: meetCourse,
        },
      },
      clubAthletes: clubScopedAthletes,
      existingResults: clubScopedExistingResults,
      activeClubCode: myClubCode,
      activeClubId,
    });
  }, [
    parsedData,
    meetName,
    meetStartDate,
    meetEndDate,
    meetCourse,
    clubScopedAthletes,
    clubScopedExistingResults,
    myClubCode,
    activeClubId,
  ]);

  // 4. CONFIRMAR E IMPORTAR A LOS DESTINOS SELECCIONADOS
  const handleConfirmImport = async (manualLinks?: Record<string, string>) => {
    if (!parsedData) {
      toast.error("Carga primero un archivo, enlace o texto con resultados.");
      return;
    }

    if (!destinations.stateRanking && !destinations.myClub && !destinations.officialCircuit) {
      toast.error("Selecciona al menos un destino para los resultados (Ranking, Club o Circuito).");
      return;
    }

    setIsImporting(true);
    setImportProgress(10);
    setImportStatusStage(`Analizando ${parsedData.athletes.length} atletas y preparando lote atómico...`);

    try {
      const safeParsed: ParsedFile = {
        ...parsedData,
        meet: {
          ...parsedData.meet,
          name: meetName.trim() || parsedData.meet.name || "Torneo Oficial",
          startDate: meetStartDate,
          endDate: meetEndDate || meetStartDate,
          course: meetCourse,
        },
      };

      const result = await executeUnifiedImport({
        fileName: sourceName || "Importacion_Resultados",
        parsed: safeParsed,
        destinations,
        myClubCode,
        clubId: activeClubId ?? undefined,
        selectedClubs: selectedClubCodes,
        dbSwimmers,
        manualLinks,
        registeredOnly,
        saveGeneralRanking,
        rankingCatalog: coachData?.entityMappings ?? [],
        representationType,
        queryClient: qc,
        onProgress: (pct, stage) => {
          setImportProgress(pct);
          setImportStatusStage(stage);
        },
      });

      setPreflightOpen(false);
      setImportSuccessResult(result);
      toast.success("¡Importación completada con éxito!");
      if (onSuccess) onSuccess(result);
    } catch (err: any) {
      captureModuleError("hytek-parser", err, { action: "confirm_import" });
      toast.error(err?.message || "Error al completar la importación.");
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  // Resetear para importar otro torneo
  const handleReset = () => {
    setParsedData(null);
    setSourceName("");
    setImportSuccessResult(null);
    setPastedText("");
    setLinkUrl("");
    setBlockedHostError(null);
  };

  return (
    <div className="space-y-6">
      {/* 1. ENCABEZADO Y CONTEXTO DEL CLUB */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-3xl font-extrabold uppercase tracking-tight text-foreground flex items-center gap-2.5">
            <Layers className="h-7 w-7 text-primary" />
            {title || "Centro de Importación de Resultados"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {subtitle ||
              "Sube archivos Hy-Tek, enlaces oficiales ADAEL/FEVEDA o tablas de texto en un solo apartado y canalízalos a tu club, a sus rankings o al circuito oficial."}
          </p>
        </div>

        {/* Badges de Estado y Club */}
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="gap-1.5 border-primary/30 py-1 text-xs font-semibold text-primary">
            <Building2 className="h-3.5 w-3.5" />
            Mi Club: {myClubCode} ({myClubName})
          </Badge>
          <Badge variant="secondary" className="gap-1.5 py-1 text-xs font-medium">
            <Trophy className="h-3.5 w-3.5 text-amber-500" />
            Estado: {myClubState}
          </Badge>
        </div>
      </div>

      {/* 2. PANTALLA DE ÉXITO CUANDO SE COMPLETA LA IMPORTACIÓN */}
      {importSuccessResult && (
        <Card className="border-2 border-emerald-500/50 bg-emerald-500/5 shadow-md animate-in fade-in-50 duration-300">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-6 w-6" />
              <CardTitle className="text-xl font-bold">¡Resultados Importados y Destinados con Éxito!</CardTitle>
            </div>
            <CardDescription className="text-foreground/80">
              Torneo: <span className="font-semibold text-foreground">{importSuccessResult.meetName}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* KPIs de Resultados y Control Anti-Duplicados */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-lg border bg-card p-3 text-center">
                <span className="text-[11px] text-muted-foreground">Registros Procesados</span>
                <p className="font-mono text-2xl font-bold text-foreground">
                  {importSuccessResult.totalProcessed}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3 text-center">
                <span className="text-[11px] text-muted-foreground">Atletas Nuevos</span>
                <p className="font-mono text-2xl font-bold text-foreground">{importSuccessResult.athletesNew}</p>
              </div>
              <div className="rounded-lg border bg-card p-3 text-center">
                <span className="text-[11px] text-muted-foreground">Vinculados (Anti-Dup.)</span>
                <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                  {importSuccessResult.duplicatesAvoided}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3 text-center">
                <span className="text-[11px] text-muted-foreground">Resultados Nuevos</span>
                <p className="font-mono text-2xl font-bold text-primary">
                  {importSuccessResult.resultsAdded || importSuccessResult.resultsImported}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3 text-center">
                <span className="text-[11px] text-muted-foreground">Actualizados / Omitidos</span>
                <p className="font-mono text-lg font-bold text-foreground pt-1">
                  {importSuccessResult.resultsUpdated} / {importSuccessResult.resultsSkippedDuplicate}
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3 text-center">
                <span className="text-[11px] text-muted-foreground">Cambios de Club</span>
                <p className="font-mono text-2xl font-bold text-indigo-600 dark:text-indigo-400">
                  {importSuccessResult.clubTransfersRecorded}
                </p>
              </div>
            </div>

            {/* Desglose Jerárquico: Federación -> Estado -> Asociación -> Club */}
            {importSuccessResult.hierarchicalSummary && importSuccessResult.hierarchicalSummary.length > 0 && (
              <div className="rounded-md border bg-card p-3 text-xs space-y-2">
                <span className="font-semibold text-muted-foreground uppercase tracking-wider">
                  Jerarquía Federativa Aplicada (Federación → Estado → Asociación → Club):
                </span>
                <div className="flex flex-wrap gap-2">
                  {importSuccessResult.hierarchicalSummary.flatMap((fed) =>
                    fed.states.flatMap((st) =>
                      st.associations.flatMap((assoc) =>
                        assoc.clubs.map((club) => (
                          <Badge
                            key={`${fed.federationCode}-${assoc.associationCode}-${club.clubCode}`}
                            variant="outline"
                            className="gap-1 text-[11px]"
                          >
                            <span>
                              {fed.federationCode} → {st.stateName} → {assoc.associationCode} →{" "}
                              <strong>{club.clubCode}</strong> ({club.resultsCount} marcas)
                            </span>
                            {club.affiliationStatus === "pendiente_de_asignacion" && (
                              <span className="text-amber-600 font-semibold">[Pendiente]</span>
                            )}
                          </Badge>
                        ))
                      )
                    )
                  )}
                </div>
              </div>
            )}

            {/* Cola de Conflictos y Alertas con Botones de Resolución Manual */}
            {importSuccessResult.conflicts && importSuccessResult.conflicts.some((c) => c.status === "pending") && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3.5 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-200">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Alertas y Conflictos Pendientes de Revisión (
                    {importSuccessResult.conflicts.filter((c) => c.status === "pending").length})
                  </span>
                </div>
                <div className="space-y-2">
                  {importSuccessResult.conflicts
                    .filter((c) => c.status === "pending")
                    .map((conflict: ImportConflictRecord) => (
                      <div
                        key={conflict.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border bg-card p-2.5"
                      >
                        <div className="space-y-0.5">
                          <div className="font-medium text-foreground">{conflict.message}</div>
                          {conflict.conflict_type === "birth_date_mismatch" && (
                            <div className="text-[11px] text-muted-foreground">
                              Fecha registrada: <strong>{conflict.existing_value}</strong> vs. Archivo:{" "}
                              <strong>{conflict.incoming_value}</strong>
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {conflict.conflict_type === "birth_date_mismatch" && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                onClick={async () => {
                                  const res = await resolveImportConflictManually({
                                    conflict,
                                    action: "keep_existing",
                                  });
                                  setImportSuccessResult((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          conflicts: prev.conflicts.map((x) =>
                                            x.id === conflict.id ? { ...x, status: res.status } : x
                                          ),
                                        }
                                      : prev
                                  );
                                  toast.success("Se conservó la fecha de nacimiento registrada.");
                                }}
                              >
                                Mantener actual ({conflict.existing_value})
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-[11px]"
                                onClick={async () => {
                                  const res = await resolveImportConflictManually({
                                    conflict,
                                    action: "use_incoming",
                                  });
                                  setImportSuccessResult((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          conflicts: prev.conflicts.map((x) =>
                                            x.id === conflict.id ? { ...x, status: res.status } : x
                                          ),
                                        }
                                      : prev
                                  );
                                  toast.success(`Fecha actualizada a ${conflict.incoming_value}.`);
                                }}
                              >
                                Usar nueva ({conflict.incoming_value})
                              </Button>
                            </>
                          )}
                          {conflict.conflict_type === "pending_club_assignment" && (
                            <>
                              <Select
                                value={selectedAssociationByConflict[conflict.id] || "ADAEL"}
                                onValueChange={(val) =>
                                  setSelectedAssociationByConflict((prev) => ({
                                    ...prev,
                                    [conflict.id]: val,
                                  }))
                                }
                              >
                                <SelectTrigger className="h-7 w-36 text-[11px]">
                                  <SelectValue placeholder="Asociación" />
                                </SelectTrigger>
                                <SelectContent>
                                  {Object.values(FEVEDA_LSCS).map((lsc) => (
                                    <SelectItem key={lsc.code} value={lsc.code} className="text-xs">
                                      {lsc.code} ({lsc.state})
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-[11px]"
                                onClick={async () => {
                                  const assoc = selectedAssociationByConflict[conflict.id] || "ADAEL";
                                  const res = await resolveImportConflictManually({
                                    conflict,
                                    action: "assign_association",
                                    associationCode: assoc,
                                  });
                                  setImportSuccessResult((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          conflicts: prev.conflicts.map((x) =>
                                            x.id === conflict.id ? { ...x, status: res.status } : x
                                          ),
                                        }
                                      : prev
                                  );
                                  toast.success(`Club ${conflict.club_code} asignado a ${assoc}.`);
                                }}
                              >
                                Asignar Asociación
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Resumen de Destinos Aplicados */}
            <div className="rounded-md border bg-card p-3 text-xs space-y-1">
              <span className="font-semibold text-muted-foreground uppercase tracking-wider">Destinos actualizados:</span>
              <div className="flex flex-wrap gap-2 pt-1">
                {importSuccessResult.stateRankingSaved && (
                  <Badge className="bg-primary/10 text-primary border-primary/20">
                    🏆 Rankings y Marcas del Club Actualizados
                  </Badge>
                )}
                {importSuccessResult.myClubSaved && (
                  <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20">
                    🏊 Fichas y Logros de Mi Club Actualizados
                  </Badge>
                )}
                {importSuccessResult.officialCircuitSaved && (
                  <Badge className="bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20">
                    📋 Circuito Oficial ADAEL 2026 ({importSuccessResult.officialCircuitCount} marcas)
                  </Badge>
                )}
                {importSuccessResult.teamDatabasesSynced && (
                  <Badge className="bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20">
                    🏛️ Base de Datos de Equipos ({importSuccessResult.clubsCount} clubes) Sincronizada
                  </Badge>
                )}
              </div>
            </div>

            {importSuccessResult.generalRankingSaved != null && (
              <div data-testid="general-ranking-saved" className="flex flex-wrap items-center gap-2.5 rounded-lg border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-xs">
                <span className="min-w-0 flex-1">
                  <strong>Ranking General:</strong> {importSuccessResult.generalRankingSaved} marcas del torneo guardadas aparte de tu club.
                </span>
                <Link to="/general-ranking" className="font-semibold text-primary underline">Ver ranking</Link>
              </div>
            )}
            {importSuccessResult.generalRankingFailed && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs">
                No se pudo guardar el Ranking General de este torneo. Los resultados de tu club sí se guardaron.
              </div>
            )}

            {/* Aislamiento estricto de club y unificación de perfiles */}
            {importSuccessResult.skippedExternalCount != null && importSuccessResult.skippedExternalCount > 0 && (
              <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  <strong>Aislamiento Estricto de Club Activo:</strong> Se descartaron automáticamente{" "}
                  <strong className="underline">{importSuccessResult.skippedExternalCount} atletas</strong> pertenecientes a otros clubes para proteger tu base de datos contra contaminación de datos externos.
                </span>
              </div>
            )}

            {importSuccessResult.mergedProfiles && importSuccessResult.mergedProfiles.length > 0 && (
              <div className="flex items-center gap-2.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3.5 py-2.5 text-xs text-indigo-900 dark:text-indigo-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <span>
                  <strong>Unificación de Perfiles:</strong> Se rescataron y vincularon{" "}
                  <strong className="underline">{importSuccessResult.mergedProfiles.length} nadadores</strong> de tu club que compitieron bajo siglas de asociación (ej. ADAEL / LARA / UNAT).
                </span>
              </div>
            )}

            {/* RESUMEN GENERAL COMPLETO EXTRAÍDO DE LOS RESULTADOS IMPORTADOS */}
            {importSuccessResult.clubSummary && (
              <ClubResultsSummaryPanel
                summary={importSuccessResult.clubSummary}
                title="Resumen General del Club (Resultados Importados)"
              />
            )}

            {/* BOTONES DE NAVEGACIÓN INMEDIATA A DESTINOS */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              {importSuccessResult.meetId ? (
                <Button asChild size="default" className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm">
                  <Link to="/meets" search={{ meet: importSuccessResult.meetId }}>
                    <Calendar className="h-4 w-4" />
                    Ver torneo cargado
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              ) : null}

              <Button asChild size="default" className="gap-2 bg-primary font-semibold shadow-sm">
                <Link to="/rankings">
                  <Trophy className="h-4 w-4" />
                  Ver Rankings del Club
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>

              <Button asChild variant="outline" size="default" className="gap-2">
                <Link to="/clubs" search={{ tab: "directory" }}>
                  <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Ver Atletas por Club
                </Link>
              </Button>

              <Button asChild variant="outline" size="default" className="gap-2">
                <Link to="/athletes">
                  <Users className="h-4 w-4 text-primary" />
                  Mis Atletas
                </Link>
              </Button>

              <Button asChild variant="outline" size="default" className="gap-2">
                <Link to="/ranking-adael-2026">
                  <Trophy className="h-4 w-4 text-amber-500" />
                  Circuito ADAEL 2026
                </Link>
              </Button>

              <Button variant="ghost" size="default" onClick={handleReset} className="gap-2 ml-auto">
                <RotateCcw className="h-4 w-4" />
                Importar Otro Torneo
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 3. PASO 1: ENTRADA UNIFICADA (Si no hay datos parseados pendientes) */}
      {!parsedData && !importSuccessResult && (
        <Card className="border shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-xl font-bold flex items-center gap-2">
              <UploadCloud className="h-5 w-5 text-primary" />
              1. Elige cómo deseas subir los resultados
            </CardTitle>
            <CardDescription>
              Aceptamos todos los formatos estándar de natación venezolana e internacional.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Tabs value={inputTab} onValueChange={(v) => setInputTab(v as any)} className="space-y-4">
              <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 max-w-2xl h-auto gap-1 p-1">
                <TabsTrigger value="file" className="min-h-10 gap-1.5 px-2 text-xs font-semibold py-2">
                  <FileText className="h-4 w-4 shrink-0" />
                  Subir Archivo
                </TabsTrigger>
                <TabsTrigger value="link" className="min-h-10 gap-1.5 px-2 text-xs font-semibold py-2">
                  <Globe className="h-4 w-4 shrink-0" />
                  Enlace Web
                </TabsTrigger>
                <TabsTrigger
                  value="live-server"
                  className="min-h-10 gap-1.5 px-2 text-xs font-semibold py-2 text-emerald-600 dark:text-emerald-400"
                >
                  <Radio className="h-4 w-4 shrink-0 animate-pulse" />
                  Live Server (En Vivo)
                </TabsTrigger>
                <TabsTrigger value="paste" className="min-h-10 gap-1.5 px-2 text-xs font-semibold py-2">
                  <ClipboardPaste className="h-4 w-4 shrink-0" />
                  Pegar Tabla Gratis
                </TabsTrigger>
              </TabsList>

              {/* TAB 1: SUBIR ARCHIVOS (.hy3, .cl2, .sd3, .ev3, .zip, .pdf, .mdb) */}
              <TabsContent value="file" className="space-y-4">
                <label
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed bg-card/50 p-10 text-center transition-all hover:border-primary hover:bg-muted/40 ${
                    isDragging ? "border-primary bg-primary/5 scale-[1.005]" : "border-muted-foreground/25"
                  }`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    handleFileDropOrPick(e.dataTransfer.files);
                  }}
                >
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary mb-3">
                    <UploadCloud className="h-7 w-7" />
                  </div>
                  <span className="font-display text-xl font-bold uppercase tracking-tight">
                    {isDragging ? "Suelta aquí tu archivo de natación" : "Arrastra o haz clic para subir"}
                  </span>
                  <p className="mt-1.5 text-xs text-muted-foreground max-w-md">
                    Formatos admitidos: <span className="font-semibold text-foreground">.hy3, .cl2, .sd3, .zip</span> (con
                    descompresión recursiva), <span className="font-semibold text-foreground">.pdf</span>,{" "}
                    <span className="font-semibold text-foreground">.htm / .html</span> (uno o varios) o{" "}
                    <span className="font-semibold text-foreground">.json / .mdb</span>.
                  </p>
                  <input
                    type="file"
                    multiple
                    aria-label="Elegir archivo para importar"
                    accept=".hy3,.cl2,.sd3,.ev3,.hyv,.zip,.pdf,.mdb,.htm,.html,.json,application/pdf,text/html,application/json"
                    disabled={isReadingFile}
                    className="hidden"
                    onChange={(e) => {
                      handleFileDropOrPick(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>

                {isReadingFile && (
                  <div className="flex items-center justify-center gap-2 text-sm text-primary py-2 font-medium">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Leyendo y desglosando archivo...</span>
                  </div>
                )}
              </TabsContent>

              {/* TAB 2: ENLACE WEB OFICIAL (ADAEL / FEVEDA) */}
              <TabsContent value="link" className="space-y-4">
                <div className="space-y-3">
                  {/* Banner de Invitación a Live Server si el torneo está en curso */}
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
                    <div className="flex items-center gap-2">
                      <Radio className="h-4 w-4 text-emerald-600 animate-pulse shrink-0" />
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                          ¿El torneo se está disputando en vivo ahora mismo?
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Activa el <strong>Live Server</strong> para escuchar y sincronizar este enlace en tiempo real serie a serie sin dar clics repetitivos.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setInputTab("live-server")}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5 shrink-0 shadow-sm font-semibold"
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Abrir en Live Server
                    </Button>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Link2 className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        placeholder="https://www.adael.com.ve/3erEstadalADAEL2026/index.htm"
                        value={linkUrl}
                        onChange={(e) => setLinkUrl(e.target.value)}
                        disabled={isFetchingLink}
                        className="pl-9 text-xs"
                      />
                    </div>
                    <Button
                      onClick={() => handleFetchLink()}
                      disabled={isFetchingLink || !linkUrl.trim()}
                      className="gap-2 bg-primary font-semibold text-xs shrink-0"
                    >
                      {isFetchingLink ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Conectando...
                        </>
                      ) : (
                        <>
                          <Globe className="h-4 w-4" />
                          Conectar y Extraer
                        </>
                      )}
                    </Button>
                  </div>

                  {/* Atajos Rápidos de 1 Clic con los 7 Torneos Oficiales 2026 */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-foreground/80 uppercase tracking-wider flex items-center gap-1.5">
                        <Trophy className="h-3.5 w-3.5 text-amber-500" />
                        Torneos Oficiales 2026 (Haz clic para extraer al instante):
                      </span>
                      <span className="text-[11px] text-muted-foreground">7 competencias oficiales venezolanas</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const u = "https://natacionvenezuela.com/2026/lara/";
                          setLinkUrl(u);
                          handleFetchLink(u);
                        }}
                        className="flex flex-col text-left p-2.5 rounded-lg border border-primary/20 bg-primary/5 hover:bg-primary/10 transition-all group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs text-primary group-hover:underline">🏊 I Estadal Lara 2026</span>
                          <Badge variant="outline" className="text-[10px] py-0 px-1 border-primary/40 text-primary">Lara</Badge>
                        </div>
                        <span className="text-[11px] text-muted-foreground mt-0.5 truncate">Piscinas Bolivarianas (ADAEL)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const u = "http://www.adael.com.ve/3erEstadalADAEL2026/";
                          setLinkUrl(u);
                          handleFetchLink(u);
                        }}
                        className="flex flex-col text-left p-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10 transition-all group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs text-emerald-700 dark:text-emerald-300 group-hover:underline">🛡️ 3er Estadal ADAEL 2026</span>
                          <Badge variant="outline" className="text-[10px] py-0 px-1 border-emerald-500/40 text-emerald-600">ADAEL</Badge>
                        </div>
                        <span className="text-[11px] text-muted-foreground mt-0.5 truncate">Portal Oficial adael.com.ve</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const u = "https://natacionvenezuela.com/2026/occidente/";
                          setLinkUrl(u);
                          handleFetchLink(u);
                        }}
                        className="flex flex-col text-left p-2.5 rounded-lg border border-sky-500/20 bg-sky-500/5 hover:bg-sky-500/10 transition-all group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs text-sky-700 dark:text-sky-300 group-hover:underline">🌊 Regional Occidente 2026</span>
                          <Badge variant="outline" className="text-[10px] py-0 px-1 border-sky-500/40 text-sky-600">Occidente</Badge>
                        </div>
                        <span className="text-[11px] text-muted-foreground mt-0.5 truncate">FEVEDA / ADAEF (172 pruebas)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const u = "https://natacionvenezuela.com/2026/occidente/";
                          setLinkUrl(u);
                          handleFetchLink(u);
                        }}
                        className="flex flex-col text-left p-2.5 rounded-lg border border-amber-500/20 bg-amber-500/5 hover:bg-amber-500/10 transition-all group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs text-amber-700 dark:text-amber-300 group-hover:underline">🏅 FEVEDA Occidente 2026</span>
                          <Badge variant="outline" className="text-[10px] py-0 px-1 border-amber-500/40 text-amber-600">Oficial</Badge>
                        </div>
                        <span className="text-[11px] text-muted-foreground mt-0.5 truncate">Campeonato Regional Oficial</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const u = "https://natacionvenezuela.com/2026/lara/";
                          setLinkUrl(u);
                          handleFetchLink(u);
                        }}
                        className="flex flex-col text-left p-2.5 rounded-lg border border-purple-500/20 bg-purple-500/5 hover:bg-purple-500/10 transition-all group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs text-purple-700 dark:text-purple-300 group-hover:underline">🏆 FEVEDA Lara 2026</span>
                          <Badge variant="outline" className="text-[10px] py-0 px-1 border-purple-500/40 text-purple-600">Oficial</Badge>
                        </div>
                        <span className="text-[11px] text-muted-foreground mt-0.5 truncate">I Estadal ADAEL Lara</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const u = "http://www.adael.com.ve/3erEstadalADAEL2026/";
                          setLinkUrl(u);
                          handleFetchLink(u);
                        }}
                        className="flex flex-col text-left p-2.5 rounded-lg border border-indigo-500/20 bg-indigo-500/5 hover:bg-indigo-500/10 transition-all group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs text-indigo-700 dark:text-indigo-300 group-hover:underline">🛡️ Circuito ADAEL 2026</span>
                          <Badge variant="outline" className="text-[10px] py-0 px-1 border-indigo-500/40 text-indigo-600">ADAEL</Badge>
                        </div>
                        <span className="text-[11px] text-muted-foreground mt-0.5 truncate">3er Estadal Oficial</span>
                      </button>
                    </div>
                  </div>

                  {/* Detección de múltiples enlaces en el texto pegado */}
                  {extractUrlsFromText(linkUrl).length > 1 && (
                    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-primary">
                          📋 Se detectaron {extractUrlsFromText(linkUrl).length} enlaces en tu texto (haz clic en cualquiera para importar):
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {extractUrlsFromText(linkUrl).map((u, idx) => {
                          const meta = parseMeetUrlInfo(u);
                          return (
                            <Button
                              key={idx}
                              size="sm"
                              variant="secondary"
                              className="h-7 text-xs gap-1.5 border"
                              onClick={() => {
                                setLinkUrl(u);
                                handleFetchLink(u);
                              }}
                            >
                              <span>{meta.meetName || u}</span>
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Toggle para sitios con JS redirect */}
                  <div className="flex items-center gap-2 pt-2 text-xs text-muted-foreground">
                    <Checkbox
                      id="allow-browser-hub"
                      checked={allowBrowser}
                      onCheckedChange={(c) => setAllowBrowser(Boolean(c))}
                    />
                    <label htmlFor="allow-browser-hub" className="cursor-pointer">
                      Leer automáticamente las páginas protegidas, como FEVEDA (consume pocos créditos). Desmárcalo para usar solo la lectura directa y pegar texto, que son gratuitos.
                    </label>
                  </div>

                  {/* Lista de Campeonatos FEVEDA detectados si aplica */}
                  {fevedaMeets && (
                    <div className="rounded-lg border bg-card p-3 space-y-2">
                      <span className="text-xs font-semibold text-muted-foreground">Campeonatos encontrados en FEVEDA:</span>
                      <div className="divide-y max-h-48 overflow-y-auto">
                        {fevedaMeets.map((m, idx) => (
                          <div key={idx} className="flex items-center justify-between py-2 text-xs">
                            <span className="font-medium text-foreground">{(m as any).title ?? (m as any).name}</span>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleFetchLink(m.url)}
                              className="h-6 text-xs"
                            >
                              Extraer
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {meet2webLocked && (
                    <div role="alert" className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3 shadow-xs animate-in fade-in-50">
                      <div className="flex items-center gap-2 font-semibold text-foreground text-sm">
                        <Sparkles className="h-4 w-4 text-primary shrink-0" />
                        <span>Meet2Web pide un código de acceso para este evento</span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        El organizador de <strong>{meet2webLocked.name}</strong> vende el acceso a los resultados, así que no se pueden leer
                        automáticamente. Con tu código de Meet2Web puedes traerlos gratis: abre cada prueba en tu navegador, copia la
                        página y pégala aquí. Solo se guardan las marcas de tus atletas registrados.
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => window.open(meet2webLocked.url, "_blank", "noopener")}
                          className="gap-1.5 font-semibold text-xs"
                        >
                          1. Abrir Meet2Web <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setInputTab("paste" as any)}
                          className="gap-1.5 font-semibold text-xs"
                        >
                          <ClipboardPaste className="h-3.5 w-3.5" />
                          2. Pegar la prueba copiada
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Tarjeta de Extracción Directa en Navegador (para dominios con Cloudflare como feveda.org) */}
                  {blockedHostError && (
                    <div role="alert" className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3 shadow-xs animate-in fade-in-50">
                      <div className="flex items-center gap-2 font-semibold text-foreground text-sm">
                        <Sparkles className="h-4 w-4 text-primary shrink-0" />
                        <span>Lectura Directa en Navegador para {blockedHostError.hostname} (100% Gratuita)</span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        <strong>{blockedHostError.hostname}</strong> tiene activa la verificación antibot de Cloudflare, por lo que requiere abrirse en tu navegador personal. Una vez que cargue el torneo, puedes importar <strong>todas las pruebas de golpe</strong> o pegar una prueba individual:
                      </p>
                      {!allowBrowser && (
                        <div className="rounded-lg border bg-background p-3 space-y-2">
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            <strong className="text-foreground">Opción automática:</strong> el lector de páginas protegidas abre el torneo completo por ti y
                            guarda solo a tus atletas registrados. Usa una pequeña cantidad de créditos de tu espacio de trabajo.
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isFetchingLink}
                            onClick={() => handleFetchLink(blockedHostError.targetUrl, true)}
                            className="gap-1.5 font-semibold text-xs"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Leer el torneo automáticamente
                          </Button>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            extractorTab.current = {
                              win: window.open(blockedHostError.targetUrl, "_blank"),
                              url: blockedHostError.targetUrl,
                            };
                          }}
                          className="gap-1.5 font-semibold text-xs"
                        >
                          1. Abrir {blockedHostError.hostname} <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={handleCopyBrowserExtractor}
                          className="gap-1.5 font-semibold text-xs border"
                        >
                          <Layers className="h-3.5 w-3.5 text-primary" />
                          2. Copiar Extractor Completo (Consola F12)
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={handleAutoClipboardExtract}
                          className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-xs"
                        >
                          <ClipboardPaste className="h-3.5 w-3.5" />
                          3. Importar del Portapapeles (1 Clic)
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <strong>¿Cómo extraer todo el torneo en segundos?</strong> Abre el enlace (Paso 1) → pasa la verificación → presiona <kbd className="rounded bg-muted px-1 py-0.5 font-mono">F12</kbd> → pestaña <strong>Console</strong> → pega el script (Paso 2) y presiona <kbd className="rounded bg-muted px-1 py-0.5 font-mono">Enter</kbd>. Todas las pruebas volverán aquí automáticamente (o descárgalas en <code className="font-mono">resultados-hytek.json</code> y súbelo en «Subir Archivo»).
                      </p>
                    </div>
                  )}

                  {isFetchingLink && linkProgressText && (
                    <div className="flex items-center gap-2 text-xs text-primary font-medium py-1">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>{linkProgressText}</span>
                    </div>
                  )}
                </div>
              </TabsContent>

              {/* TAB 3: LIVE SERVER — LECTURA EN TIEMPO REAL */}
              <TabsContent value="live-server" className="space-y-4">
                <LiveServerLinkReader
                  initialUrl={linkUrl.trim() || "http://www.adael.com.ve/3erEstadalADAEL2026/"}
                />
              </TabsContent>

              {/* TAB 4: PEGAR TABLA DE TEXTO DIRECTO (Inmune a 530) */}
              <TabsContent value="paste" className="space-y-3">
                <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                  <span className="leading-relaxed">
                    Copia los resultados de la página oficial y extráelos al instante sin consumir saldo ni créditos. En el teléfono: «Seleccionar todo» y «Copiar»; en computadora: <kbd className="rounded bg-muted px-1 py-0.5 font-mono">Ctrl+A</kbd> y <kbd className="rounded bg-muted px-1 py-0.5 font-mono">Ctrl+C</kbd>.
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={handleAutoClipboardExtract}
                      className="h-8 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      Extraer del Portapapeles (1 Clic)
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handlePasteFromClipboard}
                      className="h-8 gap-1.5 text-xs"
                    >
                      Pegar en Texto
                    </Button>
                  </div>
                </div>

                <Textarea
                  placeholder={`Ejemplo:\nPrueba 1 50m Libre Femenino 12-13\n1 PEREZ, MARIA        13 HOCAL   30.50\n2 GOMEZ, ANA          12 JSWIM   31.20\n3 SUAREZ, SOFIA       13 PIBOL   32.10`}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  disabled={isProcessingText}
                  rows={8}
                  className="font-mono text-xs"
                />

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-muted-foreground">
                    Procesamiento 100% gratuito en tu navegador: sin límites, sin bloqueos de red y sin consumir saldo.
                  </span>
                  <Button
                    onClick={handleProcessPastedText}
                    disabled={isProcessingText || !pastedText.trim()}
                    className="gap-2 bg-primary font-semibold text-xs"
                  >
                    {isProcessingText ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Procesando...
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4" />
                        Procesar Texto
                      </>
                    )}
                  </Button>
                </div>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      )}

      {/* 4. PASO 2: PREVISUALIZACIÓN Y ELECCIÓN DE DESTINOS (Cuando hay datos listos) */}
      {parsedData && !importSuccessResult && (
        <div className="space-y-6">
          {/* Card A: Ficha Editable de la Competencia */}
          <Card className="border shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-xl font-bold flex items-center gap-2">
                    <Database className="h-5 w-5 text-primary" />
                    2. Datos de la Competencia Detectada
                  </CardTitle>
                  <CardDescription>Origen: {sourceName}</CardDescription>
                </div>
                <Button variant="ghost" size="sm" onClick={handleReset} className="text-xs gap-1.5 text-destructive">
                  <Trash2 className="h-3.5 w-3.5" />
                  Cambiar archivo
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Nombre de la Competencia</label>
                  <Input
                    value={meetName}
                    onChange={(e) => setMeetName(e.target.value)}
                    placeholder="Ej. 3er Campeonato Estadal ADAEL 2026"
                    className="text-xs h-9"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Fecha de Inicio</label>
                  <Input
                    type="date"
                    value={meetStartDate}
                    onChange={(e) => {
                      setMeetStartDate(e.target.value);
                      if (!meetEndDate || meetEndDate < e.target.value) setMeetEndDate(e.target.value);
                    }}
                    className="text-xs h-9"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Tipo de Piscina (Curso)</label>
                  <Select value={meetCourse} onValueChange={(v) => setMeetCourse(v as any)}>
                    <SelectTrigger className="text-xs h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="LCM">50m · LCM (Olímpica)</SelectItem>
                      <SelectItem value="SCM">25m · SCM (Piscina Corta)</SelectItem>
                      <SelectItem value="SCY">25yd · SCY (Yardas)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Indicadores Rápidos Detectados */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 pt-1">
                <div className="rounded-lg bg-muted/40 p-2.5 text-center border">
                  <span className="text-[11px] text-muted-foreground uppercase">Nadadores</span>
                  <p className="font-mono text-xl font-bold text-foreground">{parsedData.athletes.length}</p>
                </div>
                <div className="rounded-lg bg-muted/40 p-2.5 text-center border">
                  <span className="text-[11px] text-muted-foreground uppercase">Marcas con Tiempo</span>
                  <p className="font-mono text-xl font-bold text-primary">
                    {parsedData.results.filter((r) => r.finalMs && r.finalMs > 0).length}
                  </p>
                </div>
                <div className="rounded-lg bg-muted/40 p-2.5 text-center border">
                  <span className="text-[11px] text-muted-foreground uppercase">Clubes Detectados</span>
                  <p className="font-mono text-xl font-bold text-foreground">{parsedData.teams.length}</p>
                </div>
                <div className="rounded-lg bg-muted/40 p-2.5 text-center border">
                  <span className="text-[11px] text-muted-foreground uppercase">Categorías</span>
                  <p className="font-mono text-xl font-bold text-foreground">{detectedCategories.length}</p>
                </div>
              </div>

              {/* Resumen previo completo del club extraído de los resultados detectados */}
              {previewClubSummary && (
                <details className="rounded-lg border bg-muted/20 p-3" open>
                  <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-primary select-none">
                    📊 Resumen Completo del Club Extraído del Archivo ({previewClubSummary.clubCode} · {previewClubSummary.totals.athletes} atletas · {previewClubSummary.totals.validResults} marcas válidas · 🥇{previewClubSummary.medalsAndPoints.gold} 🥈{previewClubSummary.medalsAndPoints.silver} 🥉{previewClubSummary.medalsAndPoints.bronze})
                  </summary>
                  <div className="mt-3">
                    <ClubResultsSummaryPanel
                      summary={previewClubSummary}
                      title="Resumen Pre-Importación del Club"
                    />
                  </div>
                </details>
              )}
            </CardContent>
          </Card>

          {/* Card B: ELECCIÓN DE DESTINOS (¿A dónde deseas destinar los resultados?) */}
          <Card className="border-2 border-primary/30 shadow-md">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-xl font-bold flex items-center gap-2">
                    <Trophy className="h-5 w-5 text-primary" />
                    3. Elige el destino de los resultados
                  </CardTitle>
                  <CardDescription>
                    Marca los módulos donde deseas canalizar y guardar los resultados de este torneo.
                  </CardDescription>
                </div>

                {/* Presets de 1 Clic */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant={selectedPreset === "my_club_only" ? "default" : "outline"}
                    onClick={() => handleApplyPreset("my_club_only")}
                    className="h-7 text-xs font-semibold gap-1"
                  >
                    🏊 Solo Mi Equipo (Recomendado)
                  </Button>
                  <Button
                    size="sm"
                    variant={selectedPreset === "entry_lists" ? "default" : "outline"}
                    onClick={() => handleApplyPreset("entry_lists")}
                    className="h-7 text-xs font-semibold gap-1"
                  >
                    📋 Entry Lists
                  </Button>
                  <Button
                    size="sm"
                    variant={selectedPreset === "all_in_one" ? "default" : "outline"}
                    onClick={() => handleApplyPreset("all_in_one")}
                    className={`h-7 text-xs font-semibold gap-1${registeredOnly ? " hidden" : ""}`}
                  >
                    ⚡ Torneo Completo
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* SELECTOR OBLIGATORIO: TIPO DE REPRESENTACIÓN EN ESTE CAMPEONATO */}
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-sm text-foreground flex items-center gap-2">
                    🏅 Tipo de representación en este campeonato *
                  </span>
                  <Badge variant="outline" className="text-[11px] font-semibold">
                    {representationType === "club"
                      ? "Por Club (por defecto)"
                      : representationType === "asociacion"
                        ? "Por Asociación (protege Club Base)"
                        : "Por Estado (protege Club Base)"}
                  </Badge>
                </div>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  <Select
                    value={representationType}
                    onValueChange={(val) => setRepresentationType(val as RepresentationType)}
                  >
                    <SelectTrigger
                      aria-label="Tipo de representación en este campeonato"
                      className="w-full sm:w-80 h-9 text-xs font-semibold bg-background"
                    >
                      <SelectValue placeholder="Selecciona tipo de representación" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="club">1. Por Club (por defecto)</SelectItem>
                      <SelectItem value="asociacion">2. Por Asociación (ej. ADAEL)</SelectItem>
                      <SelectItem value="estado">3. Por Estado (ej. Lara)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {representationType === "club"
                      ? "Cada código Team/TeamCode se registra como representación por Club."
                      : "El código del archivo se guarda en el resultado como Asociación/Estado sin sobrescribir el Club Base habitual del atleta."}
                  </p>
                </div>
              </div>

              {registeredOnly && registeredPreview && (
                <div data-testid="registered-only-notice" className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-1.5 text-sm">
                  <p className="font-bold text-foreground flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
                    Solo se guardan tus atletas registrados
                  </p>
                  {registeredPreview.rosterSize === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Aún no tienes atletas registrados. Regístralos primero para poder extraer sus resultados.
                    </p>
                  ) : registeredPreview.found === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Ninguno de tus atletas registrados aparece en estos resultados. No se guardará nada.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {registeredPreview.found} de tus atletas encontrados con {registeredPreview.results} resultados: {registeredPreview.names.join(", ")}.
                      {registeredPreview.others > 0 && ` Se descartan ${registeredPreview.others} nadadores que no están registrados en tu club.`}
                    </p>
                  )}
                </div>
              )}

              <label data-testid="general-ranking-option" className="flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-4 text-sm">
                <Checkbox className="mt-0.5" checked={saveGeneralRanking} onCheckedChange={(v) => setSaveGeneralRanking(v === true)} />
                <span className="min-w-0 space-y-1">
                  <span className="block font-bold text-foreground">Guardar también el torneo completo en el Ranking General</span>
                  <span className="block text-xs text-muted-foreground">
                    Las marcas de todos los nadadores del torneo se guardan aparte, para el ranking por asociación y edad. No se crean atletas ni cambia la información de tu club.
                  </span>
                </span>
              </label>

              {/* SELECTOR Y AUDITORÍA DE CLUB A IMPORTAR */}
              <div className={`rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3${registeredOnly ? " hidden" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-sm text-foreground flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-primary" />
                    Equipo a Importar:
                  </span>
                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 text-xs font-semibold">
                    🛡️ Modo Equipo Exclusivo Activado
                  </Badge>
                </div>

                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  <Select
                    value={Array.from(selectedClubCodes)[0] || detectedClubs[0]?.code || "JSWIM"}
                    onValueChange={(val) => {
                      setSelectedClubCodes(new Set([val]));
                      const found = detectedClubs.find((c) => c.code === val);
                      if (found) {
                        toast.info(`Seleccionado ${found.name} (${found.resultCount} marcas, ${found.athleteCount} nadadores).`);
                      }
                    }}
                  >
                    <SelectTrigger className="w-full sm:w-96 h-9 text-xs font-semibold bg-background">
                      <SelectValue placeholder="Selecciona tu equipo" />
                    </SelectTrigger>
                    <SelectContent>
                      {detectedClubs.map((c) => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.code} — {c.name} ({c.athleteCount} nadadores · {c.resultCount} marcas)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <p className="text-xs text-muted-foreground">
                    Solo se guardarán los nadadores y marcas de este equipo. Los datos de los demás clubes se descartan automáticamente para no alterar tu base de datos.
                  </p>
                </div>
              </div>
              {/* TARJETAS DE DESTINO CON CHECKBOX (4 DESTINOS) */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {/* DESTINO 1: RANKING Y MARCAS DEL CLUB */}
                <div
                  onClick={() => handleToggleDestination("stateRanking")}
                  className={`${registeredOnly ? "hidden " : ""}cursor-pointer rounded-xl border-2 p-4 transition-all ${
                    destinations.stateRanking
                      ? "border-primary bg-primary/5 shadow-sm"
                      : "border-muted hover:border-muted-foreground/30 opacity-70"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Trophy className="h-4 w-4 text-primary" />
                        <span className="font-bold text-sm text-foreground">Rankings del Club</span>
                      </div>
                      <Badge variant="outline" className="text-[10px] py-0 border-primary/30 text-primary">
                        Marcas y Mejores Tiempos
                      </Badge>
                    </div>
                    <Checkbox
                      checked={destinations.stateRanking}
                      onCheckedChange={() => handleToggleDestination("stateRanking")}
                    />
                  </div>
                  <p className="mt-2.5 text-xs text-muted-foreground">
                    Actualiza las marcas oficiales, mejores tiempos personales (PB) y clasificación de los nadadores del club.
                  </p>
                </div>

                {/* DESTINO 2: MIS ATLETAS Y MI CLUB */}
                <div
                  onClick={() => handleToggleDestination("myClub")}
                  className={`cursor-pointer rounded-xl border-2 p-4 transition-all ${
                    destinations.myClub
                      ? "border-emerald-500 bg-emerald-500/5 shadow-sm"
                      : "border-muted hover:border-muted-foreground/30 opacity-70"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        <span className="font-bold text-sm text-foreground">Mis Atletas / Mi Club</span>
                      </div>
                      <Badge variant="outline" className="text-[10px] py-0 border-emerald-500/30 text-emerald-600">
                        Marcas Personales (PB)
                      </Badge>
                    </div>
                    <Checkbox
                      checked={destinations.myClub}
                      onCheckedChange={() => handleToggleDestination("myClub")}
                    />
                  </div>
                  <p className="mt-2.5 text-xs text-muted-foreground">
                    Vincula los tiempos a tus atletas registrados ({myClubCode}) para actualizar sus mejores marcas personales e historial.
                  </p>
                </div>

                {/* DESTINO 3: CIRCUITO OFICIAL ADAEL 2026 */}
                <div
                  onClick={() => handleToggleDestination("officialCircuit")}
                  className={`cursor-pointer rounded-xl border-2 p-4 transition-all ${
                    destinations.officialCircuit
                      ? "border-amber-500 bg-amber-500/5 shadow-sm"
                      : "border-muted hover:border-muted-foreground/30 opacity-70"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="h-4 w-4 text-amber-500" />
                        <span className="font-bold text-sm text-foreground">Circuito ADAEL 2026</span>
                      </div>
                      <Badge variant="outline" className="text-[10px] py-0 border-amber-500/30 text-amber-600">
                        Marcas Mínimas
                      </Badge>
                    </div>
                    <Checkbox
                      checked={destinations.officialCircuit}
                      onCheckedChange={() => handleToggleDestination("officialCircuit")}
                    />
                  </div>
                  <p className="mt-2.5 text-xs text-muted-foreground">
                    Registra en el calendario oficial 2026 (<code className="text-[10px]">meets_2026</code>,{" "}
                    <code className="text-[10px]">official_results_2026</code>) para marcas mínimas.
                  </p>
                </div>

                {/* DESTINO 4: BASE DE DATOS DE EQUIPOS Y ATLETAS POR CLUB */}
                <div
                  onClick={() => handleToggleDestination("teamDatabases")}
                  className={`cursor-pointer rounded-xl border-2 p-4 transition-all ${
                    destinations.teamDatabases
                      ? "border-indigo-500 bg-indigo-500/5 shadow-sm"
                      : "border-muted hover:border-muted-foreground/30 opacity-70"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                        <span className="font-bold text-sm text-foreground">Equipos y Rosters</span>
                      </div>
                      <Badge variant="outline" className="text-[10px] py-0 border-indigo-500/30 text-indigo-600">
                        Atletas por Club
                      </Badge>
                    </div>
                    <Checkbox
                      checked={destinations.teamDatabases}
                      onCheckedChange={() => handleToggleDestination("teamDatabases")}
                    />
                  </div>
                  <p className="mt-2.5 text-xs text-muted-foreground">
                    Crea y sincroniza la base de datos de cada club con todos los atletas que lo representan y sus pruebas inscritas.
                  </p>
                </div>
              </div>

              {/* Acordeón Opcional: Filtro y Auditoría de Clubes */}
              <div className={`border-t pt-3${registeredOnly ? " hidden" : ""}`}>
                <button
                  type="button"
                  onClick={() => setShowClubFilter((prev) => !prev)}
                  className="flex w-full items-center justify-between text-xs font-semibold text-muted-foreground hover:text-foreground py-1"
                >
                  <span className="flex items-center gap-1.5">
                    <Filter className="h-3.5 w-3.5" />
                    Inspeccionar y filtrar clubes detectados ({selectedClubCodes.size} de {detectedClubs.length}{" "}
                    seleccionados)
                  </span>
                  {showClubFilter ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {showClubFilter && (
                  <div className="mt-3 space-y-3 rounded-lg border bg-muted/20 p-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleSelectAllClubs(true)}
                        className="h-6 text-[11px]"
                      >
                        Seleccionar Todos
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleSelectOnlyLaraClubs}
                        className="h-6 text-[11px]"
                      >
                        Solo Clubes de Lara
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleSelectAllClubs(false)}
                        className="h-6 text-[11px] text-destructive"
                      >
                        Deseleccionar Todos
                      </Button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 max-h-48 overflow-y-auto pt-1">
                      {detectedClubs.map((club) => {
                        const isChecked = selectedClubCodes.has(club.code);
                        return (
                          <div
                            key={club.code}
                            onClick={() => handleToggleClub(club.code)}
                            className={`flex cursor-pointer items-center justify-between rounded-md border p-2 text-xs transition-colors ${
                              isChecked ? "border-primary/50 bg-primary/5" : "border-muted bg-card opacity-50"
                            }`}
                          >
                            <div className="min-w-0 pr-1">
                              <span className="font-bold text-foreground truncate block">{club.code}</span>
                              <span className="text-[10px] text-muted-foreground truncate block">{club.name}</span>
                            </div>
                            <Checkbox checked={isChecked} onCheckedChange={() => handleToggleClub(club.code)} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Barra de Progreso durante la Importación */}
              {isImporting && importProgress !== null && (
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between text-xs text-primary font-medium">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {importStatusStage || "Importando resultados..."}
                    </span>
                    <span>{importProgress}%</span>
                  </div>
                  <Progress value={importProgress} className="h-2" />
                </div>
              )}

              {/* BOTÓN PRINCIPAL DE ACCIÓN */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
                <Button variant="outline" size="sm" onClick={handleReset} disabled={isImporting} className="text-xs">
                  Cancelar
                </Button>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPreflightOpen(true)}
                    disabled={isImporting}
                    className="gap-1.5 text-xs"
                  >
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    Revisar Pre-Flight
                  </Button>

                  <Button
                    size="lg"
                    onClick={() => void handleConfirmImport()}
                    disabled={isImporting || selectedClubCodes.size === 0 || (registeredOnly && (registeredPreview?.found ?? 0) === 0)}
                    className="gap-2 bg-primary font-bold shadow-md text-sm px-6"
                  >
                    {isImporting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Importando a los destinos...
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4" />
                        Confirmar e Importar al Sistema
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* MODAL PRE-FLIGHT OBLIGATORIO PARA .ZIP / .HY3 / .SD3 / .CL2 */}
      <HytekImportPreflightModal
        key={`${sourceName}-${preflightOpen ? "open" : "closed"}`}
        open={preflightOpen}
        fileName={sourceName || "Archivo Hy-Tek"}
        analysis={preflightAnalysis}
        clubCode={myClubCode}
        isImporting={isImporting}
        progress={importProgress}
        statusStage={importStatusStage}
        onCancel={() => {
          setPreflightOpen(false);
          handleReset();
        }}
        onConfirm={async (manualSelections) => {
          const links = preflightAnalysis
            ? resolveAthleteLinksMap(preflightAnalysis, manualSelections)
            : {};
          await handleConfirmImport(links);
        }}
      />
    </div>
  );
}
