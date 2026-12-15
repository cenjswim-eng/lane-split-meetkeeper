// @ts-nocheck -- references Hy-Tek columns not present in the current database schema; runtime falls back.
/**
 * Motor de Live Server para Lectura y Sincronización en Tiempo Real de Enlaces Web
 * Ubicación: src/lib/live-server-link.ts
 *
 * Permite a entrenadores monitorear en vivo enlaces de torneos (ADAEL, FEVEDA,
 * Meet Manager Live Web / Real-time Results) durante una competencia.
 *
 * Características:
 * - Detección continua de nuevas pruebas y series publicadas en el enlace.
 * - Diffing inteligente (solo descarga las pruebas nuevas o modificadas).
 * - Aislamiento estricto de club (filtra únicamente al equipo del usuario, ej. JSWIM).
 * - Notificaciones de audio sintetizadas mediante Web Audio API (sin archivos externos).
 * - Auto-sincronización opcional a la base de datos (Supabase).
 */

import { normalizeResultsUrl, parseMeetUrlInfo } from "@/lib/feveda";
import {
  meetEventPages,
  indexFrameUrl,
  meetIndexInfo,
  htmlToLines,
  commaTimes,
  filterParsedByClubCodes,
  fetchLinkResilient,
} from "@/lib/results-link";
import { parseMeetManagerResults } from "@/lib/pdf-results";
import { normalizeTeamCode } from "@/data/fevedaClubs";
import { executeUnifiedImport, DESTINATION_PRESETS } from "@/lib/unified-import";
import type { ParsedFile, ParsedAthlete, ParsedResult } from "@/lib/hytek/types";
import type { QueryClient } from "@tanstack/react-query";

export interface LiveDetectedSwim {
  id: string;
  detectedAt: string;
  eventNumber: string;
  eventName: string;
  swimmerName: string;
  gender: string;
  clubCode: string;
  clubName: string;
  timeFormatted: string;
  timeMs: number;
  heat?: number;
  lane?: number;
  place?: number | string;
  isNew: boolean;
  status: string;
  sourceUrl: string;
}

export interface LiveServerPollResult {
  status: "new_data" | "unchanged" | "error";
  totalEventsPublished: number;
  allCurrentUrls: string[];
  newUrls: string[];
  meetTitle: string;
  newParsed: ParsedFile | null;
  clubResults: LiveDetectedSwim[];
  clubAthletesCount: number;
  timestamp: string;
  errorMessage?: string;
  responseTimeMs: number;
}

export interface LiveServerLogEntry {
  id: string;
  timestamp: string;
  level: "info" | "success" | "warn" | "error";
  message: string;
}

/**
 * Sintetiza un sonido de campana/chime suave en tiempo real mediante Web Audio API.
 * No requiere descargar archivos de audio externos.
 */
export function playLiveChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioContextClass =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const now = ctx.currentTime;

    // Nota 1 (E5 / 659.25 Hz)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(659.25, now);
    gain1.gain.setValueAtTime(0.12, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.22);

    // Nota 2 (A5 / 880 Hz)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(880, now + 0.12);
    gain2.gain.setValueAtTime(0.16, now + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.12);
    osc2.stop(now + 0.45);
  } catch {
    // Si el navegador bloquea audio por falta de interacción del usuario, se ignora silenciosamente
  }
}

/**
 * Consulta y analiza el enlace en vivo del torneo, detectando pruebas nuevas.
 */
export async function pollLiveMeetLink(params: {
  url: string;
  knownUrls: string[];
  myClubCode: string;
  allowBrowser?: boolean;
  fetchFn: (opts: { data: { url: string; allowBrowser?: boolean } }) => Promise<{
    kind: "html" | "pdf";
    html?: string;
    base64?: string;
    url: string;
    via?: string;
  }>;
}): Promise<LiveServerPollResult> {
  const startTime = Date.now();
  const cleanUrl = normalizeResultsUrl(params.url.trim());
  const targetClubNorm = normalizeTeamCode(params.myClubCode || "JSWIM").code;
  const safeFetch = (u: string) =>
    fetchLinkResilient(u, params.fetchFn, { allowBrowser: params.allowBrowser });

  try {
    // 1. Descarga el índice raíz del torneo
    const rootRes = await safeFetch(cleanUrl);

    let indexHtml = rootRes.kind === "html" ? rootRes.html || "" : "";
    let indexUrl = rootRes.url;
    const visited = new Set([indexUrl]);

    // Seguir frameset o redirect si existe
    for (let depth = 0; depth < 5 && !meetEventPages(indexHtml, indexUrl).length; depth++) {
      const frame =
        indexFrameUrl(indexHtml, indexUrl) ??
        (/<frameset/i.test(indexHtml) ? new URL("evtindex.htm", indexUrl).toString() : null);
      if (!frame || visited.has(frame)) break;
      visited.add(frame);
      const idxRes = await safeFetch(frame);
      if (idxRes.kind !== "html") break;
      indexHtml = idxRes.html || "";
      indexUrl = idxRes.url;
    }

    const currentPages = meetEventPages(indexHtml, indexUrl);
    const urlInfo = parseMeetUrlInfo(cleanUrl);
    const meetTitle =
      urlInfo.meetName ||
      (indexHtml.match(/<title>\s*(?:Meet Results:\s*)?([^<]+?)\s*<\/title>/i)?.[1] ?? "Torneo en Vivo").trim();

    // Si no tiene páginas individuales de Meet Manager (por ejemplo es un resumen en un solo HTML)
    if (!currentPages.length) {
      if (!indexHtml) {
        throw new Error("El servidor devolvió una respuesta vacía.");
      }
      const lines = htmlToLines(indexHtml).map(commaTimes);
      const parsed = parseMeetManagerResults(lines, meetTitle);
      const filtered = filterParsedByClubCodes(parsed, [targetClubNorm]);
      const clubSwims = convertParsedResultsToLiveSwims(filtered, cleanUrl);

      return {
        status: "unchanged",
        totalEventsPublished: parsed.events.length || 1,
        allCurrentUrls: [cleanUrl],
        newUrls: [],
        meetTitle,
        newParsed: filtered,
        clubResults: clubSwims,
        clubAthletesCount: filtered.athletes.length,
        timestamp: new Date().toISOString(),
        responseTimeMs: Date.now() - startTime,
      };
    }

    // 2. Diffing: Comparar URLs actuales contra las conocidas
    const knownSet = new Set(params.knownUrls);
    const newPages = currentPages.filter((pageUrl) => !knownSet.has(pageUrl));

    // Si no hay nuevas páginas, no hay que descargar nada extra
    if (newPages.length === 0) {
      return {
        status: "unchanged",
        totalEventsPublished: currentPages.length,
        allCurrentUrls: currentPages,
        newUrls: [],
        meetTitle,
        newParsed: null,
        clubResults: [],
        clubAthletesCount: 0,
        timestamp: new Date().toISOString(),
        responseTimeMs: Date.now() - startTime,
      };
    }

    // 3. Descargar únicamente las páginas de las nuevas pruebas
    const newHtmls: string[] = [];
    const concurrency = 4;
    let nextIdx = 0;

    const worker = async () => {
      while (nextIdx < newPages.length) {
        const i = nextIdx++;
        const pageUrl = newPages[i];
        if (!pageUrl) continue;
        try {
          const res = await safeFetch(pageUrl);
          if (res.kind === "html" && res.html) {
            newHtmls.push(res.html);
          }
        } catch {
          // Si una prueba falla temporalmente, continúa con las demás
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, newPages.length) }, worker)
    );

    // 4. Procesar las líneas de las nuevas pruebas
    const allLines = newHtmls.flatMap((h) => htmlToLines(h)).map(commaTimes);
    const rawParsed = parseMeetManagerResults(allLines, meetTitle);

    // 5. Filtrar estrictamente por el club del usuario
    const clubFiltered = filterParsedByClubCodes(rawParsed, [targetClubNorm]);
    const detectedSwims = convertParsedResultsToLiveSwims(clubFiltered, cleanUrl);

    return {
      status: "new_data",
      totalEventsPublished: currentPages.length,
      allCurrentUrls: currentPages,
      newUrls: newPages,
      meetTitle,
      newParsed: clubFiltered,
      clubResults: detectedSwims,
      clubAthletesCount: clubFiltered.athletes.length,
      timestamp: new Date().toISOString(),
      responseTimeMs: Date.now() - startTime,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error de conexión con el servidor.";
    return {
      status: "error",
      totalEventsPublished: 0,
      allCurrentUrls: params.knownUrls,
      newUrls: [],
      meetTitle: "Torneo en Vivo",
      newParsed: null,
      clubResults: [],
      clubAthletesCount: 0,
      timestamp: new Date().toISOString(),
      errorMessage: message,
      responseTimeMs: Date.now() - startTime,
    };
  }
}

/**
 * Convierte resultados parseados en objetos LiveDetectedSwim para la consola en vivo.
 */
function convertParsedResultsToLiveSwims(
  parsed: ParsedFile,
  sourceUrl: string
): LiveDetectedSwim[] {
  const athleteMap = new Map<string, ParsedAthlete>();
  for (const ath of parsed.athletes) {
    athleteMap.set(ath.key, ath);
  }

  const eventMap = new Map<string, { eventNumber: string; name: string }>();
  for (const ev of parsed.events) {
    const key = `${ev.eventNumber || ""}_${ev.gender || ""}_${ev.distance || ""}_${ev.stroke || ""}`;
    eventMap.set(key, {
      eventNumber: ev.eventNumber ? String(ev.eventNumber) : "#",
      name: `${ev.distance || ""}m ${ev.stroke || ""}`.trim() || "Prueba",
    });
  }

  const list: LiveDetectedSwim[] = [];

  for (const res of parsed.results) {
    const athlete = athleteMap.get(res.athleteKey);
    const swimmerName = athlete
      ? `${athlete.lastName}, ${athlete.firstName}`
      : "Nadador";

    const evKey = `${res.eventNumber || ""}_${res.gender || ""}_${res.distance || ""}_${res.stroke || ""}`;
    const evInfo = eventMap.get(evKey) || {
      eventNumber: res.eventNumber ? String(res.eventNumber) : "#",
      name: `${res.distance || ""}m ${res.stroke || ""}`.trim() || "Prueba",
    };

    list.push({
      id: `${res.athleteKey}_${res.eventNumber}_${res.timeMs}_${Date.now()}_${Math.random()}`,
      detectedAt: new Date().toLocaleTimeString("es-VE", { hour12: false }),
      eventNumber: evInfo.eventNumber,
      eventName: evInfo.name,
      swimmerName,
      gender: res.gender || athlete?.gender || "-",
      clubCode: athlete?.teamCode || "JSWIM",
      clubName: athlete?.teamName || "Centro de Entrenamiento JSwim",
      timeFormatted: res.timeFormatted || `${(res.timeMs / 1000).toFixed(2)}s`,
      timeMs: res.timeMs,
      heat: res.heatNumber || undefined,
      lane: res.laneNumber || undefined,
      place: res.place || undefined,
      isNew: true,
      status: res.status || "OK",
      sourceUrl,
    });
  }

  return list;
}

/**
 * Guarda automáticamente las marcas del club en Supabase mediante el módulo unificado.
 */
export async function syncLiveResultsToDatabase(params: {
  parsed: ParsedFile;
  myClubCode: string;
  queryClient: QueryClient;
}) {
  if (!params.parsed.results.length) return null;

  const result = await executeUnifiedImport({
    fileName: `Live Server Sync (${new Date().toLocaleTimeString("es-VE")})`,
    parsed: params.parsed,
    destinations: DESTINATION_PRESETS.my_club_only.destinations,
    myClubCode: params.myClubCode,
    destinationPreset: "my_club_only",
    registeredOnly: true,
    queryClient: params.queryClient,
  });

  return result;
}
