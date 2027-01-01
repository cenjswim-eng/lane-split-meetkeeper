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
  // A browser-rendered copy turns <frameset> into <div data-original-tag="frameset"> and hides the frame address.
  if (/<frameset|data-original-tag=["']?frameset/i.test(html)) {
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
  prefetchedRootHtml?: string;
  prefetchedRootUrl?: string;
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

  // 1. Descargar página raíz (o usar la ya obtenida para evitar doble descarga)
  let rootHtml = options?.prefetchedRootHtml ?? "";
  let indexUrl = options?.prefetchedRootUrl || cleanBase;
  if (!rootHtml) {
    try {
      rootHtml = await safeFetch(cleanBase);
    } catch (err: any) {
      throw new Error(`Error al conectar con ${cleanBase}: ${err?.message || "Servidor inaccesible"}`);
    }
  }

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
  const stats: HyTekWebCrawlStats = computeCrawlStats(events);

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

export interface FlatHyTekResultado {
  prueba: string;
  ronda: "Prelims" | "Finals" | "Timed Finals";
  posicion: string;
  nadador: string;
  edad: number | null;
  equipo: string;
  tiempoInscripcion: string | null;
  tiempoFinal: string | null;
  estado: string;
  parciales: { distancia: number; acumulado: string; tramoMs: number | null }[];
}

/**
 * Alias de alto nivel (sin cheerio) equivalente a `extraerResultadosHyTek(baseUrl)`.
 * Usa `crawlHyTekResults` con decodificación Windows-1252/UTF-8, concurrencia controlada,
 * soporte de framesets, comas decimales, empates, DQ/NS/SCR/DFS, parciales y relevos.
 */
export async function extraerResultadosHyTek(
  baseUrl: string,
  options?: CrawlerOptions
): Promise<FlatHyTekResultado[]> {
  const crawl = await crawlHyTekResults(baseUrl, options);
  const out: FlatHyTekResultado[] = [];

  for (const ev of crawl.events) {
    for (const r of ev.results) {
      out.push({
        prueba: ev.title,
        ronda: ev.roundName,
        posicion: r.place != null ? `${r.place}${r.isEqual ? "=" : ""}` : "--",
        nadador: r.swimmerName,
        edad: r.age,
        equipo: r.teamCode,
        tiempoInscripcion: r.seedTime,
        tiempoFinal: r.finalTime ?? r.status,
        estado: r.status,
        parciales: r.splits.map((s) => ({
          distancia: s.distance,
          acumulado: s.formatted,
          tramoMs: s.lapMs,
        })),
      });
    }
  }

  return out;
}

function computeCrawlStats(events: HyTekWebEvent[]): HyTekWebCrawlStats {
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

  return {
    totalEvents: events.length,
    individualSwims,
    relaySwims,
    totalSplits,
    totalAthletes: athleteKeys.size,
    totalTeams: teamCodes.size,
  };
}

export interface HyTekPageBundle {
  type?: "SWIMLANE_HYTEK_BUNDLE";
  meetUrl?: string;
  indexHtml?: string;
  pages: { url?: string; html: string }[];
}

/**
 * Procesa un conjunto de páginas HTML/texto ya descargadas (ej. lote JSON exportado desde el
 * navegador verificado del usuario o múltiples archivos `.htm` subidos manualmente).
 */
export function parseHyTekPagesFromRecords(params: {
  meetUrl?: string;
  indexHtml?: string;
  fallbackName?: string;
  pages: { url?: string; html: string }[];
}): HyTekWebCrawlResult {
  const baseUrl = params.meetUrl || "https://feveda.org/";
  const indexHtml = params.indexHtml || "";
  const firstHtml = params.pages[0]?.html || "";
  const meet = parseHyTekMeetHeader(
    `${indexHtml}\n${firstHtml}`,
    params.fallbackName || "Torneo Oficial HY-TEK"
  );

  const sessions = indexHtml
    ? discoverSessionsAndLinks(indexHtml, baseUrl).sessions
    : [];

  const events: HyTekWebEvent[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < params.pages.length; i++) {
    const p = params.pages[i]!;
    if (!p?.html) continue;
    const ev = parseHyTekEventPage(decodeHyTekHtml(p.html), {
      defaultCourse: meet.course,
      sourceUrl: p.url || `${baseUrl}#page-${i + 1}`,
    });
    if (ev && (ev.results.length > 0 || ev.relayResults.length > 0)) {
      events.push(ev);
    }
  }

  return {
    meet,
    sessions,
    events,
    warnings,
    stats: computeCrawlStats(events),
    sourceUrl: baseUrl,
    crawledAt: new Date().toISOString(),
  };
}

/**
 * Intenta analizar texto directo o JSON pegado/subido usando el motor HY-TEK Web:
 * - Paquete JSON `SWIMLANE_HYTEK_BUNDLE`
 * - HTML crudo (`<pre>` o `<table>`) de una o varias páginas
 */
export function parseHyTekDirectInput(
  rawText: string,
  fallbackName = "Torneo Oficial"
): HyTekWebCrawlResult | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. Paquete JSON completo exportado desde la pestaña oficial verificada
  if (trimmed.startsWith("{")) {
    try {
      const parsedJson = JSON.parse(trimmed) as HyTekPageBundle;
      if (Array.isArray(parsedJson?.pages) && parsedJson.pages.length > 0) {
        const res = parseHyTekPagesFromRecords({
          meetUrl: parsedJson.meetUrl,
          indexHtml: parsedJson.indexHtml,
          fallbackName,
          pages: parsedJson.pages,
        });
        if (res.events.length > 0) return res;
      }
    } catch {
      // No es JSON válido
    }
  }

  // 2. Bloques HTML concatenados o página única
  const htmlChunks = trimmed.includes("</html>")
    ? trimmed.split(/<\/html>/i).map((c) => c.trim()).filter(Boolean)
    : [trimmed];

  const res = parseHyTekPagesFromRecords({
    fallbackName,
    pages: htmlChunks.map((html, idx) => ({ url: `pasted-${idx + 1}.htm`, html })),
  });

  return res.events.length > 0 ? res : null;
}

/**
 * Genera el script autoejecutable para consola o marcador del navegador del usuario.
 * Corre en el mismo origen que feveda.org (usando su sesión/cookies ya verificadas),
 * descarga todas las pruebas de `evtindex.htm` y envía el paquete completo a SwimLaneCoach
 * mediante postMessage + portapapeles + archivo JSON descargable.
 */
export function buildBrowserExtractorScript(targetOrigin?: string): string {
  const resolvedOrigin = targetOrigin || (typeof window !== "undefined" ? window.location.origin : "https://swimlanecoach.app");
  const safeOrigin = JSON.stringify(resolvedOrigin);
  return `(async()=>{try{const d=document,dec=b=>{let t=new TextDecoder('utf-8').decode(b);return t.includes('\\uFFFD')?new TextDecoder('windows-1252').decode(b):t};let iUrl=location.href,iHtml=d.documentElement.outerHTML;const f=[...d.querySelectorAll('frame,iframe')].find(x=>/evtindex|index|menu|left/i.test((x.name||'')+(x.src||'')));if(f){iUrl=new URL(f.getAttribute('src'),location.href).href;const r=await fetch(iUrl,{credentials:'same-origin'});iHtml=dec(await r.arrayBuffer());}else if(!/[FPS]\\d{3,4}\\.htm/i.test(iHtml)){try{const u=new URL('evtindex.htm',location.href).href;const r=await fetch(u,{credentials:'same-origin'});if(r.ok){iUrl=u;iHtml=dec(await r.arrayBuffer());}}catch{}}const doc=new DOMParser().parseFromString(iHtml,'text/html');const urls=[...new Set([...doc.querySelectorAll('a[href]')].map(a=>{try{return new URL(a.getAttribute('href'),iUrl).href}catch{return null}}).filter(u=>u&&/\\.html?$/i.test(new URL(u).pathname)&&!/(lastevt|evtindex|index|main|active\\.com|meet-mobile)/i.test(u)))];if(!urls.length){alert('No se encontraron pruebas en esta página. Abre primero el índice del torneo (evtindex.htm).');return;}const b=d.createElement('div');b.style.cssText='position:fixed;top:16px;right:16px;z-index:999999;background:#0f172a;color:#fff;padding:14px 18px;border-radius:12px;font:600 13px system-ui;box-shadow:0 10px 25px rgba(0,0,0,.3)';d.body.appendChild(b);const pages=[];for(let i=0;i<urls.length;i+=4){const batch=urls.slice(i,i+4);await Promise.all(batch.map(async u=>{try{const r=await fetch(u,{credentials:'same-origin'});if(!r.ok)return;pages.push({url:u,html:dec(await r.arrayBuffer())});}catch{}}));b.textContent='SwimLaneCoach: extrayendo '+Math.min(i+4,urls.length)+'/'+urls.length+' pruebas...';}const bundle={type:'SWIMLANE_HYTEK_BUNDLE',meetUrl:iUrl,indexHtml:iHtml,pages};const json=JSON.stringify(bundle);let sent=false;try{if(window.opener){window.opener.postMessage(bundle,${safeOrigin});sent=true;}}catch{}try{await navigator.clipboard.writeText(json);}catch{}const a=d.createElement('a');a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));a.download='resultados-hytek.json';a.click();b.style.background='#059669';b.textContent=sent?'¡Listo! '+pages.length+' pruebas enviadas a SwimLaneCoach.':'¡Listo! '+pages.length+' pruebas copiadas y descargadas (resultados-hytek.json).';setTimeout(()=>b.remove(),8000);}catch(e){alert('Error al extraer: '+(e&&e.message||e));}})();`;
}
