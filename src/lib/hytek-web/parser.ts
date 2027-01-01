/**
 * Parser de Resultados Web de HY-TEK Meet Manager (Real-Time Results).
 * Extrae metadatos, resultados individuales con splits y tiempos de reacción,
 * y relevos completos con 4 atletas, postas, tiempos de despegue y parciales.
 */

import { parseTime } from "../swim.ts";
import { normalizeTeamCode } from "../../data/fevedaClubs.ts";

export function splitFullName(raw: string): { first: string; last: string } {
  const trimmed = raw.trim();
  if (trimmed.includes(",")) {
    const [l, ...rest] = trimmed.split(",");
    return {
      last: l.trim(),
      first: rest.join(",").trim() || "Atleta",
    };
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) {
    return { first: tokens[0] || "Atleta", last: "Desconocido" };
  }
  if (tokens.length === 2) {
    return { first: tokens[0]!, last: tokens[1]! };
  }

  const prefixIdx = tokens.findIndex(
    (t, i) => i > 0 && /^(de|del|la|los|las|san|santa|da|dos|das)$/i.test(t)
  );
  if (prefixIdx > 0) {
    return {
      first: tokens.slice(0, prefixIdx).join(" "),
      last: tokens.slice(prefixIdx).join(" "),
    };
  }

  if (tokens.length === 3) {
    return {
      first: tokens.slice(0, 2).join(" "),
      last: tokens[2]!,
    };
  }

  const mid = Math.floor(tokens.length / 2);
  return {
    first: tokens.slice(0, mid).join(" "),
    last: tokens.slice(mid).join(" "),
  };
}
import type {
  HyTekWebMeetInfo,
  HyTekWebEvent,
  HyTekWebIndividualResult,
  HyTekWebRelayResult,
  HyTekWebRelaySwimmer,
  HyTekWebSplit,
  SwimCourse,
  ResultStatus,
  EventRound,
} from "./types";

const STROKE_KEYWORDS: [RegExp, number, string][] = [
  [/individual medley|\bIM\b|\bCI\b|combinado|medley/i, 5, "Combinado"],
  [/freestyle|\bfree\b|libre/i, 1, "Libre"],
  [/backstroke|\bback\b|espalda|dorso/i, 2, "Espalda"],
  [/breaststroke|\bbreast\b|pecho|braza/i, 3, "Pecho"],
  [/butterfly|\bfly\b|mariposa/i, 4, "Mariposa"],
];

const TIME_RE = String.raw`(?:\d{1,2}:)?\d{1,2}\.\d{2}`;
const STATUS_RE = String.raw`DQ|DSQ|DES|DESC|NS|NP|SCR|BAJ|BAJA|FOR|DFS|DNF|RET`;

/**
 * Detecta si la respuesta HTML/texto recibida es en realidad una página de bloqueo
 * antibot (Cloudflare, Imunify360, LiteSpeed) o un mensaje de error de proxy CORS.
 */
// Solo marcas propias de la pantalla de verificación. Cloudflare inyecta un script
// "/cdn-cgi/challenge-platform/" también en las páginas reales, así que esa ruta no cuenta.
export function isBotChallengeOrProxyError(text: string): boolean {
  if (!text) return true;
  const trimmed = text.trim();
  if (trimmed.length < 40 && /^error\s+code:\s*\d+/i.test(trimmed)) return true;
  if (trimmed.startsWith("{") && /"error"\s*:/i.test(trimmed)) return true;
  return (
    /_cf_chl_opt|<title>\s*(?:Just a moment|One moment, please|Attention Required)/i.test(
      trimmed
    ) ||
    /Performing security verification|Enable JavaScript and cookies to continue|wsidchk/i.test(
      trimmed
    )
  );
}

/**
 * Decodifica buffers crudos detectando ISO-8859-1 / Windows-1252 o UTF-8.
 * Garantiza que caracteres especiales en español (á, é, í, ó, ú, ñ, Ñ) no se corrompan.
 */
export function decodeHyTekHtml(
  input: string | ArrayBuffer | Uint8Array,
  charsetHint?: string
): string {
  if (typeof input === "string") {
    // Si ya es string pero tiene signos de interrogación o errores comunes de doble codificación
    return input;
  }

  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  // 1. Si hay pista explícita de charset
  const hint = (charsetHint || "").toLowerCase();
  if (hint.includes("1252") || hint.includes("iso-8859") || hint.includes("latin1")) {
    return new TextDecoder("windows-1252").decode(bytes);
  }
  if (hint.includes("utf-8")) {
    return new TextDecoder("utf-8").decode(bytes);
  }

  // 2. Inspeccionar los primeros bytes para buscar <meta charset=...>
  const sample = new TextDecoder("ascii", { fatal: false }).decode(bytes.subarray(0, 1500));
  const metaMatch = sample.match(/charset=["']?([a-zA-Z0-9_-]+)/i);
  if (metaMatch && metaMatch[1]) {
    const declared = metaMatch[1].toLowerCase();
    if (declared.includes("1252") || declared.includes("iso-8859") || declared.includes("latin1")) {
      return new TextDecoder("windows-1252").decode(bytes);
    }
    if (declared.includes("utf-8")) {
      return new TextDecoder("utf-8").decode(bytes);
    }
  }

  // 3. Heurística: intentar UTF-8 con fatal=true; si falla por bytes ANSI (> 0x7F aislados), decodificar como windows-1252
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Convierte comas decimales (1:29,14) en puntos decimales (1:29.14) */
export function sanitizeDecimalTimes(text: string): string {
  return text.replace(/(\d),(\d{2})(?!\d)/g, "$1.$2");
}

/** Normaliza tiempo en string a milisegundos enteros */
export function timeStringToMs(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  const clean = sanitizeDecimalTimes(timeStr.trim());
  if (/^(NT|DQ|DSQ|NS|NP|SCR|BAJA|FOR|DFS|DNF)$/i.test(clean)) return null;
  return parseTime(clean);
}

/** Formatea milisegundos a estándar "MM:SS.cc" o "SS.cc" */
export function formatMsToStandard(ms: number | null): string {
  if (ms == null || ms <= 0) return "NT";
  const totalSeconds = ms / 1000;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = (totalSeconds % 60).toFixed(2);
  const paddedSec = seconds.padStart(5, "0");
  if (minutes > 0) {
    return `${minutes}:${paddedSec}`;
  }
  return Number(seconds).toFixed(2);
}

/** Extrae metadatos de la competencia del encabezado de la página */
export function parseHyTekMeetHeader(
  htmlOrText: string,
  fallbackName = "Torneo de Natación"
): HyTekWebMeetInfo {
  const plain = htmlOrText
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&");
  const lines = plain
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let name = fallbackName;
  let location: string | null = null;
  let startDate: string | null = null;
  let endDate: string | null = null;
  let host: string | null = null;
  let course: SwimCourse = "LCM";

  for (let i = 0; i < Math.min(lines.length, 25); i++) {
    const l = lines[i]!;

    // FEVEDA / Host team
    if (/FEVEDA|ADAEL|ilofsea|Meet Manager|Team/i.test(l) && !host && i < 3) {
      host = l.replace(/\s{2,}.*/, "").trim();
    }

    // Fechas en formato D/M/YYYY o DD/MM/YYYY
    const slashMatches = [...l.matchAll(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/g)];
    if (slashMatches.length >= 1) {
      const first = slashMatches[0]!;
      const d1 = first[1]!.padStart(2, "0");
      const m1 = first[2]!.padStart(2, "0");
      const y1 = first[3]!;
      // Determinar si es D/M o M/D según convención venezolana / española
      startDate = `${y1}-${m1}-${d1}`;

      if (slashMatches.length >= 2) {
        const last = slashMatches[slashMatches.length - 1]!;
        const d2 = last[1]!.padStart(2, "0");
        const m2 = last[2]!.padStart(2, "0");
        const y2 = last[3]!;
        endDate = `${y2}-${m2}-${d2}`;
      } else {
        endDate = startDate;
      }

      // Nombre del torneo comúnmente en la misma línea o la anterior
      const candidateName = l.replace(/(\d{1,2})[/-](\d{1,2})[/-](\d{4}).*/, "").replace(/[-–to]+$/, "").trim();
      if (candidateName && candidateName.length > 3) {
        name = candidateName;
      } else if (i > 0 && lines[i - 1]!.length > 4 && !/FEVEDA|Meet Manager/i.test(lines[i - 1]!)) {
        name = lines[i - 1]!;
      }
    }

    // Sede / Complejo de piscinas
    if (/complejo|piscina|valencia|isabelica|caracas|barquisimeto|polideportivo/i.test(l) && !location) {
      location = l;
    }

    // Piscina
    if (/25\s*m|SCM|piscina corta/i.test(l)) course = "SCM";
    else if (/yard|SCY/i.test(l)) course = "SCY";
    else if (/50\s*m|LCM|piscina larga|CL\s*Mts/i.test(l)) course = "LCM";
  }

  return { name, startDate, endDate, location, course, host };
}

/** Parsea el encabezado de un evento específico */
export function parseHyTekEventHeader(line: string): {
  eventNumber: string;
  gender: "M" | "F" | "X";
  minAge: number | null;
  maxAge: number | null;
  ageText: string | null;
  distance: number;
  stroke: number;
  strokeName: string;
  course: SwimCourse | null;
  round: EventRound;
  roundName: "Prelims" | "Finals" | "Timed Finals";
  isRelay: boolean;
} | null {
  const clean = sanitizeDecimalTimes(line).trim();

  // Detección de número de prueba
  const numMatch = clean.match(
    /(?:event|evento|prueba|#)\s*(?:n[°oº]\.?\s*|nro\.?\s*|no\.?\s*)?(\d+[A-Za-z]?)/i
  );
  if (!numMatch) return null;
  const eventNumber = numMatch[1]!;

  const isRelay = /relay|relevo|4x\d{2,3}/i.test(clean);

  // Distancia
  let distance = 0;
  if (isRelay) {
    const relayDist = clean.match(/4x(\d{2,3})/i);
    if (relayDist && relayDist[1]) {
      distance = Number(relayDist[1]) * 4;
    } else {
      const distMatch = clean.match(/\b(200|400|800)\b/);
      distance = distMatch ? Number(distMatch[1]) : 400;
    }
  } else {
    const distMatch = clean.match(/\b(25|50|100|200|400|800|1500)\b/);
    if (!distMatch) return null;
    distance = Number(distMatch[1]);
  }

  // Estilo
  let stroke = 1;
  let strokeName = "Libre";
  if (isRelay) {
    if (/medley|estilos|combinado/i.test(clean)) {
      stroke = 7;
      strokeName = "Relevo Combinado";
    } else {
      stroke = 6;
      strokeName = "Relevo Libre";
    }
  } else {
    const match = STROKE_KEYWORDS.find(([re]) => re.test(clean));
    if (match) {
      stroke = match[1];
      strokeName = match[2];
    }
  }

  // Género
  const gender: "M" | "F" | "X" =
    /women|girls|female|femenino|damas|hembras|\bfem\b|\([Ff]\)/i.test(clean)
      ? "F"
      : /men|boys|male|masculino|varones|caballeros|\bmasc\b|\([Mm]\)/i.test(clean)
      ? "M"
      : "X";

  // Categorías de edad (ej. "10-11", "14 & Over", "14&O", "12-13", "14-18", "Pre-Infantil")
  let minAge: number | null = null;
  let maxAge: number | null = null;
  let ageText: string | null = null;

  const rangeMatch = clean.match(/\b(\d{1,2})\s*[-–]\s*(\d{1,2})\b/);
  if (rangeMatch && rangeMatch[1] && rangeMatch[2]) {
    minAge = Number(rangeMatch[1]);
    maxAge = Number(rangeMatch[2]);
    ageText = `${minAge}-${maxAge}`;
  } else {
    const overMatch = clean.match(/\b(\d{1,2})\s*(?:&|y|\+)\s*(?:over|mayores|más|mas|o)\b/i) || clean.match(/\b(\d{1,2})\s*&O\b/i);
    if (overMatch && overMatch[1]) {
      minAge = Number(overMatch[1]);
      maxAge = null;
      ageText = `${minAge} & Over`;
    } else {
      const underMatch = clean.match(/\b(\d{1,2})\s*(?:&|y)\s*(?:under|menores)\b/i);
      if (underMatch && underMatch[1]) {
        minAge = null;
        maxAge = Number(underMatch[1]);
        ageText = `${maxAge} & Under`;
      }
    }
  }

  // Curso / Piscina
  let course: SwimCourse | null = null;
  if (/\b(SCM|CC)\b|piscina corta|25\s*m|curso corto/i.test(clean)) course = "SCM";
  else if (/\bSCY\b|yard/i.test(clean)) course = "SCY";
  else if (/\b(LCM|CL|LC)\b|piscina larga|50\s*m|curso largo/i.test(clean)) course = "LCM";

  // Ronda (Prelims / Finals / Timed Finals)
  let round: EventRound = "F";
  let roundName: "Prelims" | "Finals" | "Timed Finals" = "Finals";
  if (/prelim|eliminatoria|\bpre\b|\bP\d{3}\b/i.test(clean)) {
    round = "P";
    roundName = "Prelims";
  } else if (/timed finals|series|finales por tiempo/i.test(clean)) {
    round = "S";
    roundName = "Timed Finals";
  }

  return {
    eventNumber,
    gender,
    minAge,
    maxAge,
    ageText,
    distance,
    stroke,
    strokeName,
    course,
    round,
    roundName,
    isRelay,
  };
}

/**
 * Some Meet Manager pages print only lap times (1:09.37 1:14.88 …) instead of running totals.
 * When the values add up to the final time (or go down), they are laps: rebuild the cumulative times.
 */
export function cumulativeSplits(splits: HyTekWebSplit[], finalMs: number | null): HyTekWebSplit[] {
  if (splits.length < 2) return splits;
  const values = splits.map((s) => s.cumulativeMs);
  const sum = values.reduce((a, b) => a + b, 0);
  const last = values[values.length - 1] ?? 0;
  const decreasing = values.some((v, i) => i > 0 && v < (values[i - 1] ?? 0));
  const laps = finalMs ? Math.abs(sum - finalMs) <= 100 && Math.abs(last - finalMs) > 100 : decreasing;
  if (!laps) return splits;
  let total = 0;
  return splits.map((s) => {
    total += s.cumulativeMs;
    return { ...s, lapMs: s.cumulativeMs, cumulativeMs: total };
  });
}

/** Parsea una línea de splits y extrae parciales acumulados y por tramo */
export function parseSplitLine(
  line: string,
  raceDistance: number
): { splits: HyTekWebSplit[]; reactionTime: string | null } {
  const clean = sanitizeDecimalTimes(line).trim();
  const splits: HyTekWebSplit[] = [];

  // Extraer tiempo de reacción si existe al inicio: r:+0.72 o r:-0.05
  let reactionTime: string | null = null;
  const rxMatch = clean.match(/r:([+-]\d+\.\d{2})/i);
  if (rxMatch && rxMatch[1]) {
    reactionTime = `r:${rxMatch[1]}`;
  }

  // Eliminar tiempos de reacción del texto antes de parsear parciales para evitar que "0.72" se tome como split
  const cleanWithoutRx = clean.replace(/r:[+-]?\d+\.\d{2}/gi, " ");

  // Buscar todos los tokens de tiempo con o sin paréntesis de lap time:
  // Ej: "30.80   1:04.20 (33.40)   1:38.10 (33.90)"
  const tokenRegex = /((?:\d{1,2}:)?\d{1,2}\.\d{2})(?:\s*\((?:r:[+-]\d+\.\d{2}\s+)?((?:\d{1,2}:)?\d{1,2}\.\d{2})\))?/g;
  let m: RegExpExecArray | null;

  while ((m = tokenRegex.exec(cleanWithoutRx)) !== null) {
    const cumStr = m[1]!;
    const lapStr = m[2] || null;
    const cumulativeMs = parseTime(cumStr);
    // Un split válido dura al menos 5 segundos (>= 5000 ms) para excluir tiempos de reacción residuales
    if (cumulativeMs != null && cumulativeMs >= 5000) {
      const lapMs = lapStr ? parseTime(lapStr) : null;
      splits.push({
        distance: 0, // Se calcula con la cantidad total
        cumulativeMs,
        lapMs,
        formatted: cumStr,
        splitIndex: splits.length + 1,
      });
    }
  }

  // Asignar distancias equitativas si los parciales dividen la distancia de la prueba
  if (splits.length > 0 && raceDistance > 0) {
    const splitDistance = raceDistance / splits.length;
    for (let i = 0; i < splits.length; i++) {
      splits[i]!.distance = Math.round(splitDistance * (i + 1));
      if (!splits[i]!.lapMs) {
        const prev = i === 0 ? 0 : splits[i - 1]!.cumulativeMs;
        splits[i]!.lapMs = splits[i]!.cumulativeMs - prev;
      }
    }
  }

  return { splits, reactionTime };
}

/** Parsea los atletas integrantes de un relevo en líneas tipo "1) Nombre 16  2) Nombre 15" */
export function parseRelaySwimmers(line: string): HyTekWebRelaySwimmer[] {
  const clean = sanitizeDecimalTimes(line).trim();
  const swimmers: HyTekWebRelaySwimmer[] = [];

  // Regex para detectar "1) r:+0.35 Nombre, Apellido 16"
  const swimmerRegex = /(\d)\)\s*(?:r:([+-]\d+\.\d{2})\s+)?([^0-9,]+(?:,\s*[^0-9]+)?)\s*(\d{1,2})?/g;
  let m: RegExpExecArray | null;

  while ((m = swimmerRegex.exec(clean)) !== null) {
    const order = Number(m[1]) as 1 | 2 | 3 | 4;
    const reactionTime = m[2] ? `r:${m[2]}` : null;
    const rawName = (m[3] || "").trim();
    const age = m[4] ? Number(m[4]) : null;

    if (rawName && rawName.length > 1) {
      const splitted = splitFullName(rawName);
      swimmers.push({
        order,
        name: age !== null ? `${rawName} ${age}` : rawName,
        lastName: splitted.last,
        firstName: splitted.first,
        age,
        reactionTime,
      });
    }
  }

  return swimmers;
}

/**
 * Parsea una página completa de evento HTML de HY-TEK Meet Manager.
 * Soporta tanto formato `<pre>` tradicional como tablas HTML.
 */
export function parseHyTekEventPage(
  html: string,
  options?: { defaultCourse?: SwimCourse; sourceUrl?: string }
): HyTekWebEvent | null {
  // 1. Verificar si la prueba aún no ha sido nadada o no tiene resultados
  if (
    /prueba a[uú]n no nadada|event not swum yet|no results available|no hay resultados disponibles/i.test(
      html
    )
  ) {
    return null;
  }

  // 2. Extraer texto plano con saltos de línea preservados
  const cleanHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h\d|pre|table)>/gi, "\n")
    .replace(/<\/td>/gi, "  ");

  const sanitized = sanitizeDecimalTimes(cleanHtml)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&");

  const lines = sanitized
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  // 3. Buscar encabezado de evento
  let eventHeader: ReturnType<typeof parseHyTekEventHeader> = null;
  let headerIndex = -1;

  for (let i = 0; i < lines.length; i++) {
    const parsed = parseHyTekEventHeader(lines[i]!);
    if (parsed) {
      eventHeader = parsed;
      headerIndex = i;
      break;
    }
  }

  if (!eventHeader) return null;

  // Inferir ronda también desde el nombre del archivo si la cabecera no la explicitó (ej. 261117P003.htm)
  let resolvedRound: EventRound = eventHeader.round;
  let resolvedRoundName = eventHeader.roundName;
  if (resolvedRound === "F" && options?.sourceUrl) {
    const fnMatch = options.sourceUrl.match(/([FPS])\d{2,4}\.html?(?:\?|$)/i);
    if (fnMatch?.[1]?.toUpperCase() === "P") {
      resolvedRound = "P";
      resolvedRoundName = "Prelims";
    } else if (fnMatch?.[1]?.toUpperCase() === "S") {
      resolvedRound = "S";
      resolvedRoundName = "Timed Finals";
    }
  }

  const event: HyTekWebEvent = {
    eventNumber: eventHeader.eventNumber,
    title: lines[headerIndex]!.trim(),
    gender: eventHeader.gender,
    minAge: eventHeader.minAge,
    maxAge: eventHeader.maxAge,
    ageText: eventHeader.ageText,
    distance: eventHeader.distance,
    stroke: eventHeader.stroke,
    strokeName: eventHeader.strokeName,
    course: eventHeader.course ?? options?.defaultCourse ?? "LCM",
    round: resolvedRound,
    roundName: resolvedRoundName,
    isRelay: eventHeader.isRelay,
    results: [],
    relayResults: [],
    sourceUrl: options?.sourceUrl,
    rawHeader: lines[headerIndex]!.trim(),
  };

  const isRelay = eventHeader.isRelay;
  const contentLines = lines.slice(headerIndex + 1);

  if (!isRelay) {
    // ----------------------------------------------------
    // Parseo de Resultados Individuales
    // ----------------------------------------------------
    let currentResult: HyTekWebIndividualResult | null = null;

    for (const line of contentLines) {
      const trimmed = line.trim();

      // Descartar líneas de encabezado de tabla o separadores
      if (/^[=-]{4,}$/.test(trimmed)) continue;
      if (/^(Name|Nombre|Lugar|Place|Team|Equipo|Seed|Finals|Sembrado)/i.test(trimmed)) continue;

      // Detectar líneas independientes de ronda justo debajo del encabezado de prueba
      if (/^(?:Preliminar(?:es)?|Prelims|Eliminatorias)\b/i.test(trimmed)) {
        event.round = "P";
        event.roundName = "Prelims";
        continue;
      }
      if (/^(?:Finales por Tiempo|Timed Finals)\b/i.test(trimmed)) {
        event.round = "S";
        event.roundName = "Timed Finals";
        continue;
      }
      if (/^(?:Final(?:es)?|Finals)\b/i.test(trimmed)) {
        event.round = "F";
        event.roundName = "Finals";
        continue;
      }

      // Detectar sub-encabezados dentro del mismo archivo
      const subHeader = parseHyTekEventHeader(trimmed);
      if (subHeader) {
        // Si hay sub-categoría (ej. 14-15, 16-18) actualizar rangos
        if (subHeader.minAge != null) event.minAge = subHeader.minAge;
        if (subHeader.maxAge != null) event.maxAge = subHeader.maxAge;
        continue;
      }

      // 1. Probar primero si es una nueva línea de resultado individual (con edad obligatoria, luego fallback sin edad)
      const withAgeMatch = trimmed.match(
        new RegExp(
          String.raw`^(\d{1,3}=?|--?|#\d{1,3})\s+` + // Lugar
          String.raw`([^,]+,\s*[^\d]+?)\s+` + // Nombre (Apellido, Nombre)
          String.raw`(\d{1,2}|-{1,2})\s+` + // Edad
          String.raw`([A-Za-z0-9_-]+(?:\s+(?!NT\b)[A-Za-z0-9_-]+)*?)\s+` + // Club / Estado
          String.raw`(?:[xXJ]?(${TIME_RE}|NT)\s+)?` + // Seed (opcional)
          String.raw`[xXJ]?(${TIME_RE}|${STATUS_RE})\b`, // Final o Estado
          "i"
        )
      );
      const withoutAgeMatch = !withAgeMatch
        ? trimmed.match(
            new RegExp(
              String.raw`^(\d{1,3}=?|--?|#\d{1,3})\s+` + // Lugar
              String.raw`([^,]+,\s*[^\d]+?)\s+` + // Nombre (Apellido, Nombre)
              String.raw`([A-Za-z0-9_-]+(?:\s+(?!NT\b)[A-Za-z0-9_-]+)*?)\s+` + // Club / Estado
              String.raw`(?:[xXJ]?(${TIME_RE}|NT)\s+)?` + // Seed (opcional)
              String.raw`[xXJ]?(${TIME_RE}|${STATUS_RE})\b`, // Final o Estado
              "i"
            )
          )
        : null;

      if (withAgeMatch || withoutAgeMatch) {
        const placeRaw = (withAgeMatch ? withAgeMatch[1] : withoutAgeMatch![1])!;
        const isEqual = placeRaw.includes("=");
        const placeNum = parseInt(placeRaw.replace(/[^\d]/g, ""), 10) || null;
        const rawName = (withAgeMatch ? withAgeMatch[2] : withoutAgeMatch![2])!.trim();
        const ageNum = withAgeMatch ? parseInt(withAgeMatch[3]!, 10) || null : null;
        const teamRaw = (withAgeMatch ? withAgeMatch[4] : withoutAgeMatch![3])!.trim();
        const seedStr = ((withAgeMatch ? withAgeMatch[5] : withoutAgeMatch![4]) || "NT").trim();
        const finalStr = (withAgeMatch ? withAgeMatch[6] : withoutAgeMatch![5])!.trim();

        const isDq = /^(DQ|DSQ|DES|DESC)$/i.test(finalStr);
        let status: ResultStatus = "OK";
        if (isDq) status = "DQ";
        else if (/^(NS|NP)$/i.test(finalStr)) status = "NS";
        else if (/^(SCR|BAJ|BAJA)$/i.test(finalStr)) status = "SCR";
        else if (/^DFS$/i.test(finalStr)) status = "DFS";
        else if (/^(DNF|RET)$/i.test(finalStr)) status = "DNF";
        else if (/^NT$/i.test(finalStr)) status = "NT";

        const normTeam = normalizeTeamCode(teamRaw, teamRaw);
        const splitted = splitFullName(rawName);

        currentResult = {
          place: status === "OK" ? placeNum : null,
          isEqual,
          swimmerName: rawName,
          lastName: splitted.last,
          firstName: splitted.first,
          age: ageNum,
          teamCode: normTeam.code,
          seedTime: seedStr !== "NT" ? seedStr : null,
          seedMs: timeStringToMs(seedStr),
          finalTime: status === "OK" ? finalStr : null,
          finalMs: status === "OK" ? timeStringToMs(finalStr) : null,
          status,
          isDq,
          reactionTime: null,
          splits: [],
        };

        event.results.push(currentResult);
        continue;
      }

      // 2. Parciales / splits indentados o tiempo de reacción
      if (currentResult && (/^\s{4,}/.test(line) || /r:[+-]\d+\.\d{2}/i.test(trimmed) || (/\d{1,2}\.\d{2}/.test(trimmed) && trimmed.includes("(")))) {
        const { splits, reactionTime } = parseSplitLine(trimmed, event.distance);
        if (reactionTime && !currentResult.reactionTime) {
          currentResult.reactionTime = reactionTime;
        }
        if (splits.length > 0) {
          currentResult.splits.push(...splits);
        }
        continue;
      }
    }

    // Validar splits finales
    for (const r of event.results) {
      if (r.splits.length > 0) {
        const n = r.splits.length;
        const splitDist = event.distance / n;
        r.splits = cumulativeSplits(r.splits, r.finalMs).map((s, idx) => ({
          ...s,
          distance: Math.round(splitDist * (idx + 1)),
          splitIndex: idx + 1,
        }));
      }
    }
  } else {
    // ----------------------------------------------------
    // Parseo de Relevos
    // ----------------------------------------------------
    let currentRelay: HyTekWebRelayResult | null = null;

    for (const line of contentLines) {
      const trimmed = line.trim();

      if (/^[=-]{4,}$/.test(trimmed)) continue;
      if (/^(Team|Equipo|Seed|Finals|Sembrado)/i.test(trimmed)) continue;

      // Detectar líneas independientes de ronda justo debajo del encabezado de relevo
      if (/^(?:Preliminar(?:es)?|Prelims|Eliminatorias)\b/i.test(trimmed)) {
        event.round = "P";
        event.roundName = "Prelims";
        continue;
      }
      if (/^(?:Finales por Tiempo|Timed Finals)\b/i.test(trimmed)) {
        event.round = "S";
        event.roundName = "Timed Finals";
        continue;
      }
      if (/^(?:Final(?:es)?|Finals)\b/i.test(trimmed)) {
        event.round = "F";
        event.roundName = "Finals";
        continue;
      }

      // Sub-encabezados dentro del mismo archivo
      const subHeader = parseHyTekEventHeader(trimmed);
      if (subHeader) {
        if (subHeader.minAge != null) event.minAge = subHeader.minAge;
        if (subHeader.maxAge != null) event.maxAge = subHeader.maxAge;
        continue;
      }

      // 1. Línea de equipo de relevo
      // Formatos:
      // "  1 HOCAL  'A'  NT  4:30.26"
      // " -- JSWIM  'B'  NT       DQ"
      // "  1 Miranda  'A' 3:58.00 3:55.20"
      const match = trimmed.match(
        new RegExp(
          String.raw`^(\d{1,3}=?|--?)\s+` + // Lugar
          String.raw`([A-Za-z0-9À-ÿ\s.'-]+?)\s+` + // Nombre del equipo
          String.raw`['"]([A-Z])['"]\s+` + // Letra del relevo ('A', 'B')
          String.raw`(${TIME_RE}|NT)\s+` + // Seed
          String.raw`(${TIME_RE}|${STATUS_RE})\b`, // Finals o Estado
          "i"
        )
      );

      if (match) {
        const placeRaw = match[1]!;
        const isEqual = placeRaw.includes("=");
        const placeNum = parseInt(placeRaw.replace(/[^\d]/g, ""), 10) || null;
        const teamName = match[2]!.trim();
        const relayLetter = match[3]!.toUpperCase();
        const seedStr = match[4]!.trim();
        const finalStr = match[5]!.trim();

        const isDq = /^(DQ|DSQ|DES|DESC)$/i.test(finalStr);
        let status: ResultStatus = "OK";
        if (isDq) status = "DQ";
        else if (/^(NS|NP)$/i.test(finalStr)) status = "NS";
        else if (/^(SCR|BAJ|BAJA)$/i.test(finalStr)) status = "SCR";
        else if (/^DFS$/i.test(finalStr)) status = "DFS";
        else if (/^(DNF|RET)$/i.test(finalStr)) status = "DNF";
        else if (/^NT$/i.test(finalStr)) status = "NT";

        const normTeam = normalizeTeamCode(teamName, teamName);

        currentRelay = {
          place: status === "OK" ? placeNum : null,
          isEqual,
          teamName,
          teamCode: normTeam.code,
          relayLetter,
          seedTime: seedStr !== "NT" ? seedStr : null,
          seedMs: timeStringToMs(seedStr),
          finalTime: status === "OK" ? finalStr : null,
          finalMs: status === "OK" ? timeStringToMs(finalStr) : null,
          status,
          isDq,
          swimmers: [],
          splits: [],
        };

        event.relayResults.push(currentRelay);
        continue;
      }

      // 2. Línea de nadadores del relevo (ej. "1) Hong, Marcelo 15  2) Barrios, Cristian 14")
      if (
        currentRelay &&
        /(?:^|\s)[1-4]\)\s*(?:r:[+-]\d+\.\d{2}\s+)?[A-Za-zÀ-ÿ]/i.test(trimmed)
      ) {
        const swimmers = parseRelaySwimmers(trimmed);
        if (swimmers.length > 0) {
          currentRelay.swimmers.push(...swimmers);
        }
        continue;
      }

      // 3. Parciales del relevo
      if (currentRelay && (/^\s{4,}/.test(line) || /\d{1,2}\.\d{2}/.test(trimmed))) {
        const { splits } = parseSplitLine(trimmed, event.distance);
        if (splits.length > 0) {
          currentRelay.splits.push(...splits);
        }
        continue;
      }
    }

    // Validar splits finales de relevos
    for (const rel of event.relayResults) {
      if (rel.splits.length > 0) {
        const n = rel.splits.length;
        const splitDist = event.distance / n;
        rel.splits = cumulativeSplits(rel.splits, rel.finalMs).map((s, idx) => ({
          ...s,
          distance: Math.round(splitDist * (idx + 1)),
          splitIndex: idx + 1,
        }));
      }
    }
  }

  return event;
}
