/**
 * Crawler y Descubridor de Eventos de HY-TEK Meet Manager (Real-Time Results).
 * Explora la URL base, resuelve marcos/framesets, agrupa eventos por jornada (Session),
 * descarga concurrentemente las pruebas (pool de 3-5) y devuelve resultados estructurados.
 */

import { normalizeResultsUrl } from "../feveda.ts";
import {
  decodeHyTekHtml,
  parseHyTekMeetHeader,
  parseHyTekEventPage,
} from "./parser.ts";
import type {
  HyTekWebCrawlResult,
  HyTekWebEvent,
  HyTekWebSession,
  HyTekWebMeetInfo,
  HyTekWebCrawlStats,
  EventRound,
} from "./types.ts";

/** Detecta la URL del marco de índice en un frameset */
export function detectIndexFrameUrl(html: string, base: string): string | null {
  const metaRefresh = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["']?[^"'>]*url=([^"'>\s]+)/i)?.[1];
  if (metaRefresh) {
    try {
      const u = new URL(metaRefresh.replace(/&amp;/g, "&"), base).toString();
      if (u !== base) return u;
    } catch {}
  }
  const frameSrc =
    html.match(/<(?:i?frame)[^>]+src=["']?([^"' >]*(?:evtindex|index|pruebas|events|menu|left)[^"' >]*)/i)?.[1] ??
    html.match(/<(?:i?frame)[^>]+name=["']?(?:left|leftFrame|menu|tree|index|nav)["']?[^>]+src=["']?([^"' >]+)/i)?.[1];
  if (frameSrc) {
    try {
      const u = new URL(frameSrc.replace(/&amp;/g, "&"), base).toString();
      if (u !== base) return u;
    } catch {}
  }
  if (/<frameset/i.test(html)) {
    try {
      const u = new URL("evtindex.htm", base).toString();
      if (u !== base) return u;
    } catch {}
  }
  return null;
}

export interface CrawlerOptions {
  concurrency?: number; // Máximo 3-5
  allowBrowser?: boolean;
  onProgress?: (progress: {
    message: string;
    completed: number;
    total: number;
    currentUrl?: string;
  }) => void;
  fetchFn?: (url: string) => Promise<string>;
}

const NON_EVENT_PATTERNS = [
  /active\.com/i,
  /meet[-_]?mobile/i,
  /lastevt\.html?$/i,
  /evtindex\.html?$/i,
  /index\.html?$/i,
  /main\.html?$/i,
  /header\.html?$/i,
  /footer\.html?$/i,
  /navbar\.html?$/i,
  /banner\.html?$/i,
  /menu\.html?$/i,
  /teams?\.html?$/i,
  /athletes?\.html?$/i,
  /counter/i,
  /^mailto:/i,
  /^javascript:/i,
];

/** Resuelve una URL relativa frente a la URL base */
export function resolveRelativeUrl(href: string, base: string): string | null {
  try {
    const cleanHref = href.replace(/&amp;/g, "&").trim();
    if (!cleanHref || cleanHref.startsWith("#")) return null;
    return new URL(cleanHref, base).toString();
  } catch {
    return null;
  }
}

/** Verifica si una URL corresponde a un archivo de prueba de natación */
export function isEventUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const pathname = u.pathname;
    if (!/\.html?$/i.test(pathname)) return false;
    for (const pat of NON_EVENT_PATTERNS) {
      if (pat.test(pathname) || pat.test(url)) return false;
    }
    // Formato clásico Meet Manager: [FPS]\d{1,4}.htm, o \d{6,8}[FPS]\d{1,4}.htm, o event\d+.htm
    if (/(?:[FPS]\d{1,4}|event\d+|prueba\d+|\b\d{1,4})\.html?$/i.test(pathname)) {
      return true;
    }
    return true;
  } catch {
    return false;
  }
}

/** Extrae la ronda a partir del nombre del archivo o del texto del enlace */
export function detectRoundFromLink(href: string, text: string): EventRound {
  if (/[_/-]P\d{1,4}\.html?$/i.test(href) || /\bP\d{1,4}\.html?$/i.test(href) || /prelim/i.test(text)) {
    return "P";
  }
  if (/timed|series/i.test(text)) {
    return "S";
  }
  return "F";
}

/**
 * Descubre sesiones y enlaces de eventos dentro del HTML del índice.
 */
export function discoverSessionsAndLinks(
  indexHtml: string,
  indexUrl: string
): { sessions: HyTekWebSession[]; allEventUrls: string[] } {
  const sessions: HyTekWebSession[] = [];
  const visitedUrls = new Set<string>();

  // Dividir el HTML por encabezados de Jornada / Session:
  // "<h3>Session 1 - 8:30 AM<br>jueves 13/8/2026</h3>" o "<div class="jornada-title">Jornada 1...</div>"
  const sessionParts = indexHtml.split(
    /(?=<h[2-4][^>]*>(?:Session|Jornada)|<div[^>]*class=["'][^"']*jornada)/i
  );

  let sessionCount = 0;

  for (const part of sessionParts) {
    const sessionMatch = part.match(
      /<(?:h[2-4]|div)[^>]*>([\s\S]*?)<\/(?:h[2-4]|div)>/i
    );
    let sessionName = `Jornada ${sessionCount + 1}`;
    let date: string | null = null;
    let time: string | null = null;

    if (sessionMatch && sessionMatch[1]) {
      const headerText = sessionMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (/session|jornada/i.test(headerText)) {
        sessionCount++;
        sessionName = headerText;
        const dateMatch = headerText.match(/(\d{1,2}[/-]\d{1,2}[/-]\d{4})/);
        if (dateMatch) date = dateMatch[1]!;
        const timeMatch = headerText.match(/(\d{1,2}:\d{2}\s*(?:AM|PM|am|pm)?)/);
        if (timeMatch) time = timeMatch[1]!;
      }
    }

    // Buscar todos los enlaces <a href="..."> dentro de este bloque
    const linkMatches = [...part.matchAll(/<a\b[^>]*href=["']?([^"' >#]+)["']?[^>]*>([\s\S]*?)<\/a>/gi)];
    const eventLinks: HyTekWebSession["eventLinks"] = [];

    for (const match of linkMatches) {
      const rawHref = match[1]!;
      const linkText = match[2]!.replace(/<[^>]+>/g, " ").trim();
      const resolved = resolveRelativeUrl(rawHref, indexUrl);

      if (resolved && isEventUrl(resolved) && !visitedUrls.has(resolved)) {
        visitedUrls.add(resolved);
        const round = detectRoundFromLink(resolved, linkText);
        const eventNumMatch = linkText.match(/#?(\d+[A-Za-z]?)/) || resolved.match(/[FPS](\d{1,4})\.htm/i);
        const eventNumber = eventNumMatch ? eventNumMatch[1]! : String(eventLinks.length + 1);

        eventLinks.push({
          eventNumber,
          url: resolved,
          title: linkText || `Prueba ${eventNumber}`,
          round,
        });
      }
    }

    if (eventLinks.length > 0) {
      sessions.push({
        sessionNumber: sessionCount || sessions.length + 1,
        name: sessionName,
        date,
        time,
        eventLinks,
      });
    }
  }

  // Si no se detectaron sesiones explícitas, agrupar todos los enlaces en una sesión única
  if (sessions.length === 0) {
    const allLinks = [...indexHtml.matchAll(/<a\b[^>]*href=["']?([^"' >#]+)["']?[^>]*>([\s\S]*?)<\/a>/gi)];
    const singleSessionLinks: HyTekWebSession["eventLinks"] = [];

    for (const match of allLinks) {
      const rawHref = match[1]!;
      const linkText = match[2]!.replace(/<[^>]+>/g, " ").trim();
      const resolved = resolveRelativeUrl(rawHref, indexUrl);

      if (resolved && isEventUrl(resolved) && !visitedUrls.has(resolved)) {
        visitedUrls.add(resolved);
        const round = detectRoundFromLink(resolved, linkText);
        const eventNumMatch = linkText.match(/#?(\d+[A-Za-z]?)/) || resolved.match(/[FPS](\d{1,4})\.htm/i);
        const eventNumber = eventNumMatch ? eventNumMatch[1]! : String(singleSessionLinks.length + 1);

        singleSessionLinks.push({
          eventNumber,
          url: resolved,
          title: linkText || `Prueba ${eventNumber}`,
          round,
        });
      }
    }

    if (singleSessionLinks.length > 0) {
      sessions.push({
        sessionNumber: 1,
        name: "Jornada 1",
        date: null,
        time: null,
        eventLinks: singleSessionLinks,
      });
    }
  }

  return {
    sessions,
    allEventUrls: Array.from(visitedUrls),
  };
}

/**
 * Concurrency runner con semáforo limitado a `concurrency` (3 a 5 peticiones simultáneas).
 */
export async function runConcurrentQueue<T, R>(
  items: T[],
  worker: (item: T, index: number) => Promise<R>,
  concurrency = 4
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  const pool = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]!, idx);
    }
  });

  await Promise.all(pool);
  return results;
}

/**
 * Función principal del Crawler:
 * Recibe cualquier URL base de resultados HY-TEK, descubre jornadas y eventos,
 * descarga las pruebas concurrentemente y devuelve los resultados consolidados.
 */
export async function crawlHyTekResults(
  baseUrl: string,
  options?: CrawlerOptions
): Promise<HyTekWebCrawlResult> {
  const concurrency = Math.max(1, Math.min(5, options?.concurrency ?? 4));
  const cleanBase = normalizeResultsUrl(baseUrl.trim());
  const warnings: string[] = [];

  options?.onProgress?.({
    message: "Conectando con la página raíz del torneo...",
    completed: 0,
    total: 1,
    currentUrl: cleanBase,
  });

  // Función de fetch con fallback resiliente
  const safeFetch = async (url: string): Promise<string> => {
    if (options?.fetchFn) {
      return options.fetchFn(url);
    }
    const { fetchLinkResilient } = await import("../results-link.ts");
    const { fetchResultsLink } = await import("../results-link.functions.ts");
    const res = await fetchLinkResilient(url, fetchResultsLink, {
      allowBrowser: options?.allowBrowser ?? false,
    });
    if (res.kind === "html" && res.html) {
      return res.html;
    }
    throw new Error(`No se pudo obtener el contenido HTML de ${url}`);
  };

  // 1. Descargar página raíz
  let rootHtml = "";
  try {
    rootHtml = await safeFetch(cleanBase);
  } catch (err: any) {
    throw new Error(`Error al conectar con ${cleanBase}: ${err?.message || "Servidor inaccesible"}`);
  }

  let indexUrl = cleanBase;
  let indexHtml = rootHtml;

  // 2. Si la página es un frameset, buscar el marco del índice de eventos
  const visitedFrames = new Set<string>([cleanBase]);
  for (let depth = 0; depth < 4; depth++) {
    const frame = detectIndexFrameUrl(indexHtml, indexUrl);
    if (!frame || visitedFrames.has(frame)) break;
    visitedFrames.add(frame);

    try {
      options?.onProgress?.({
        message: "Navegando al índice de pruebas del torneo...",
        completed: 0,
        total: 1,
        currentUrl: frame,
      });
      const fHtml = await safeFetch(frame);
      if (fHtml && fHtml.trim().length > 50) {
        indexHtml = fHtml;
        indexUrl = frame;
      }
    } catch {
      break;
    }
  }

  // 3. Extraer metadatos de la competencia
  const meet = parseHyTekMeetHeader(rootHtml + "\n" + indexHtml);

  // 4. Descubrir sesiones y enlaces a eventos
  const { sessions, allEventUrls } = discoverSessionsAndLinks(indexHtml, indexUrl);

  if (allEventUrls.length === 0) {
    warnings.push("No se encontraron enlaces a pruebas en el índice de resultados.");
    return {
      meet,
      sessions: [],
      events: [],
      warnings,
      stats: {
        totalEvents: 0,
        individualSwims: 0,
        relaySwims: 0,
        totalSplits: 0,
        totalAthletes: 0,
        totalTeams: 0,
      },
      sourceUrl: cleanBase,
      crawledAt: new Date().toISOString(),
    };
  }

  options?.onProgress?.({
    message: `Se encontraron ${allEventUrls.length} pruebas. Descargando resultados...`,
    completed: 0,
    total: allEventUrls.length,
  });

  // 5. Descarga concurrente controlada (3–5 peticiones simultáneas)
  let completedCount = 0;

  const eventResults = await runConcurrentQueue(
    allEventUrls,
    async (eventUrl: string): Promise<HyTekWebEvent | null> => {
      try {
        const rawEventHtml = await safeFetch(eventUrl);
        const decodedHtml = decodeHyTekHtml(rawEventHtml);
        const parsed = parseHyTekEventPage(decodedHtml, {
          defaultCourse: meet.course,
          sourceUrl: eventUrl,
        });

        completedCount++;
        options?.onProgress?.({
          message: `Descargando pruebas: ${completedCount}/${allEventUrls.length}`,
          completed: completedCount,
          total: allEventUrls.length,
          currentUrl: eventUrl,
        });

        return parsed;
      } catch (err: any) {
        // Ignorar 404 o pruebas no disponibles
        completedCount++;
        warnings.push(`No se pudo leer la prueba en ${eventUrl}: ${err?.message || "error"}`);
        return null;
      }
    },
    concurrency
  );

  const events = eventResults.filter((e): e is HyTekWebEvent => e !== null);

  // 6. Calcular estadísticas
  const athleteKeys = new Set<string>();
  const teamCodes = new Set<string>();
  let individualSwims = 0;
  let relaySwims = 0;
  let totalSplits = 0;

  for (const ev of events) {
    if (ev.isRelay) {
      for (const rel of ev.relayResults) {
        relaySwims++;
        teamCodes.add(rel.teamCode);
        totalSplits += rel.splits.length;
        for (const sw of rel.swimmers) {
          athleteKeys.add(`${rel.teamCode}:${sw.lastName.toLowerCase()}_${sw.firstName.toLowerCase()}`);
        }
      }
    } else {
      for (const res of ev.results) {
        individualSwims++;
        teamCodes.add(res.teamCode);
        athleteKeys.add(`${res.teamCode}:${res.lastName.toLowerCase()}_${res.firstName.toLowerCase()}`);
        totalSplits += res.splits.length;
      }
    }
  }

  const stats: HyTekWebCrawlStats = {
    totalEvents: events.length,
    individualSwims,
    relaySwims,
    totalSplits,
    totalAthletes: athleteKeys.size,
    totalTeams: teamCodes.size,
  };

  return {
    meet,
    sessions,
    events,
    warnings,
    stats,
    sourceUrl: cleanBase,
    crawledAt: new Date().toISOString(),
  };
}
