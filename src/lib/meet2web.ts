import type { ParsedAthlete, ParsedFile, ParsedResult } from "@/lib/hytek/types";

/** Meet2Web (meet2web.live) publishes each event as server-rendered pages with an embedded data payload. */
export interface Meet2WebMeet { name: string; startDate: string | null; endDate: string | null; course: string; location: string | null }
export interface Meet2WebListAthlete { last: string; first: string; initial: string; abbr: string; age: number | null; gender: string | null }
export interface Meet2WebSwim {
  eventNumber: number | null; gender: string | null; ageGroup: string; distance: string; stroke: string;
  seedTime: string; finalTime: string; position: string; indicator: string; isRelay: boolean;
}
export interface Meet2WebAthleteDetail extends Meet2WebListAthlete { swims: Meet2WebSwim[] }

const HOST = /^(?:www\.)?meet2web\.live$/i;

/** Recognises any Meet2Web event link (event page, results, live, athletes…) and returns its event slug. */
export function parseMeet2WebUrl(raw: string): { slug: string } | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (!HOST.test(u.hostname)) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts[0] !== "eventos") return null;
  const slug = parts[1] === "resultados" ? parts[2] : parts[1];
  if (!slug || !/^[\w.~%-]{1,120}$/.test(slug)) return null;
  return { slug: decodeURIComponent(slug) };
}

/** Path segment Meet2Web uses for one athlete page: Apellido--Nombre[--Inicial]. */
export function meet2webAthletePath(a: { last: string; first: string; initial: string }): string {
  return [a.last, a.first, a.initial].filter(Boolean).join("--");
}

/** Cuts the balanced `[...]` or `{...}` literal that starts at `start`, ignoring brackets inside strings. */
function sliceBalanced(src: string, start: number): string | null {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      for (i++; i < src.length && src[i] !== '"'; i++) if (src[i] === "\\") i++;
    } else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      if (--depth === 0) return src.slice(start, i + 1);
    }
  }
  return null;
}

const fixCode = (chunk: string) =>
  chunk
    .replace(/\$R\[\d+\]=/g, "")
    .replace(/\$R\[\d+\]/g, "null")
    .replace(/!0/g, "true")
    .replace(/!1/g, "false")
    .replace(/void 0/g, "null")
    .replace(/([{,])\s*([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":');

/** Converts the page's serialized object literal into JSON without evaluating any code. */
function literalToJson(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    if (src[i] !== '"') {
      const next = src.indexOf('"', i);
      const end = next === -1 ? src.length : next;
      out += fixCode(src.slice(i, end));
      i = end;
      continue;
    }
    let s = '"';
    let j = i + 1;
    while (j < src.length && src[j] !== '"') {
      if (src[j] === "\\") {
        const n = src[j + 1] ?? "";
        if (n === "x") { s += `\\u00${src.slice(j + 2, j + 4)}`; j += 4; }
        else if (n === "'") { s += "'"; j += 2; }
        else { s += src.slice(j, j + 2); j += 2; }
      } else {
        const code = src.charCodeAt(j);
        s += code < 0x20 ? `\\u${code.toString(16).padStart(4, "0")}` : src[j];
        j++;
      }
    }
    out += `${s}"`;
    i = j + 1;
  }
  return out;
}

function readLiteral(html: string, key: string, open: "[" | "{"): unknown {
  const m = new RegExp(`[,{]${key}:\\$R\\[\\d+\\]=\\${open}`).exec(html);
  if (!m) return null;
  const lit = sliceBalanced(html, m.index + m[0].length - 1);
  if (!lit) return null;
  try { return JSON.parse(literalToJson(lit)); } catch { return null; }
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const isoDate = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : null);
const sex = (v: unknown) => { const g = str(v).toUpperCase(); return g === "M" || g === "F" ? g : null; };
const int = (v: unknown) => { const n = Number.parseInt(str(v), 10); return Number.isFinite(n) ? n : null; };

export function readMeet2WebMeet(html: string): Meet2WebMeet | null {
  const m = readLiteral(html, "meet", "{") as Record<string, unknown> | null;
  if (!m || !str(m["meetName"])) return null;
  const course = str(m["course"]).toUpperCase();
  return {
    name: str(m["meetName"]),
    startDate: isoDate(m["startDate"]),
    endDate: isoDate(m["endDate"]),
    course: course === "SCM" || course === "SCY" ? course : "LCM",
    location: str(m["location"]) || null,
  };
}

const listAthlete = (a: Record<string, unknown>): Meet2WebListAthlete => ({
  last: str(a["last"]), first: str(a["first"]), initial: str(a["initial"]), abbr: str(a["abbr"]).toUpperCase(), age: int(a["age"]), gender: sex(a["gender"]),
});

export function readMeet2WebAthletes(html: string): Meet2WebListAthlete[] {
  const list = readLiteral(html, "athletes", "[");
  if (!Array.isArray(list)) return [];
  return (list as Record<string, unknown>[]).filter((a) => a && typeof a === "object").map(listAthlete).filter((a) => a.last && a.first);
}

export function readMeet2WebAthleteDetail(html: string): Meet2WebAthleteDetail | null {
  const d = readLiteral(html, "detail", "{") as Record<string, unknown> | null;
  if (!d || !str(d["last"])) return null;
  const swims = Array.isArray(d["swims"]) ? (d["swims"] as Record<string, unknown>[]) : [];
  return {
    ...listAthlete(d),
    swims: swims.filter((s) => s && typeof s === "object").map((s) => ({
      eventNumber: int(s["eventNumber"]), gender: sex(s["gender"]), ageGroup: str(s["ageGroup"]), distance: str(s["distance"]), stroke: str(s["stroke"]),
      seedTime: str(s["seedTime"]), finalTime: str(s["finalTime"]), position: str(s["position"]), indicator: str(s["indicator"]), isRelay: s["isRelay"] === true,
    })),
  };
}

/** "1:16.98" / "35,71" / "18:00.33" → integer milliseconds (no floating point). */
export function meet2webTimeMs(raw: string): number | null {
  const m = /^(?:(\d{1,2}):)?(?:(\d{1,2}):)?(\d{1,2})[.,](\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const parts = [m[1], m[2]].filter((x): x is string => x !== undefined).map(Number);
  const minutes = parts.length === 2 ? (parts[0] ?? 0) * 60 + (parts[1] ?? 0) : parts[0] ?? 0;
  const ms = (minutes * 60 + Number(m[3])) * 1000 + Number(m[4]) * 10;
  return ms > 0 ? ms : null;
}

const STROKES: [RegExp, number][] = [
  [/free|libre/i, 1], [/back|espalda|dorso/i, 2], [/breast|pecho/i, 3], [/fly|mariposa/i, 4], [/\bim\b|medley|combinad|\bci\b/i, 5],
];
const strokeCode = (s: string) => STROKES.find(([re]) => re.test(s))?.[1] ?? null;

function ageRange(s: string): { min: number | null; max: number | null } {
  const range = /(\d{1,2})\s*-\s*(\d{1,2})/.exec(s);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const open = /(\d{1,2})\s*(?:\+|años y más|y más|& over)/i.exec(s);
  if (open) return { min: Number(open[1]), max: null };
  const under = /(\d{1,2})\s*(?:años y menos|y menos|& under)/i.exec(s);
  if (under) return { min: null, max: Number(under[1]) };
  return { min: null, max: null };
}

function statusOf(text: string): ParsedResult["status"] | null {
  const t = text.toUpperCase();
  if (/\b(DQ|DSQ|DESC)/.test(t)) return "DQ";
  if (/\b(NS|NP|NSP)\b/.test(t)) return "NS";
  if (/\b(SCR|RET)\b/.test(t)) return "SCR";
  if (/\bDNF\b/.test(t)) return "DNF";
  return null;
}

const athleteOf = (a: Meet2WebListAthlete): ParsedAthlete => ({
  key: `m2w:${meet2webAthletePath(a)}`, tmId: null, federationId: null,
  firstName: a.first, lastName: a.last, birthDate: null, gender: a.gender, teamCode: a.abbr || null,
});

const fileOf = (meet: Meet2WebMeet, athletes: ParsedAthlete[], results: ParsedResult[], warnings: string[] = []): ParsedFile => ({
  format: "PDF",
  meet: { name: meet.name, location: meet.location, startDate: meet.startDate, endDate: meet.endDate, course: meet.course },
  teams: [...new Set(athletes.map((a) => a.teamCode).filter((c): c is string => !!c))].map((code) => ({ code, name: code })),
  athletes, results, warnings,
});

/** Athlete list only (no swims): used to find which registered athletes took part before reading any results. */
export function meet2webRosterFile(meet: Meet2WebMeet, list: Meet2WebListAthlete[]): ParsedFile {
  return fileOf(meet, list.map(athleteOf), []);
}

/** Individual swims of the given athletes. Relay legs are skipped: Meet2Web reports the team time, not the swimmer's. */
export function meet2webToParsedFile(meet: Meet2WebMeet, details: Meet2WebAthleteDetail[]): ParsedFile {
  const athletes: ParsedAthlete[] = [];
  const results: ParsedResult[] = [];
  let skipped = 0;
  for (const d of details) {
    const a = athleteOf(d);
    athletes.push(a);
    for (const s of d.swims) {
      if (s.isRelay) continue;
      const distance = int(s.distance), stroke = strokeCode(s.stroke);
      const finalMs = meet2webTimeMs(s.finalTime);
      const status = finalMs ? "OK" : statusOf(`${s.finalTime} ${s.indicator} ${s.position}`);
      if (!distance || !stroke || !status) { skipped++; continue; }
      const ages = ageRange(s.ageGroup);
      results.push({
        athleteKey: a.key, eventNumber: s.eventNumber === null ? null : String(s.eventNumber), distance, stroke,
        gender: s.gender ?? d.gender, minAge: ages.min, maxAge: ages.max, seedMs: meet2webTimeMs(s.seedTime), finalMs,
        course: meet.course, place: finalMs ? int(s.position) : null, isDq: status === "DQ", status, round: "F", splits: [],
      });
    }
  }
  return fileOf(meet, athletes, results, skipped ? [`${skipped} nados sin tiempo final se omitieron.`] : []);
}

/* ---------- Texto copiado de una prueba de Meet2Web (para eventos con acceso de pago) ---------- */

const TEAM_LINE = /^([A-Z0-9ÑÁÉÍÓÚ][A-Z0-9ÑÁÉÍÓÚ .&-]{1,9}?)\s*\|\s*(\d{1,3})\s*años?/i;
const EVENT_LINE = /^Prueba\s*#\s*(\d+)\s*(.*)$/i;
const TIME_AT_START = /^((?:\d{1,2}:){0,2}\d{1,2}[.,]\d{2})(?!\d)/;

export const isMeet2WebText = (text: string) => /Prueba\s*#\s*\d+/i.test(text) && /\|\s*\d{1,3}\s*años?/i.test(text);

/** Reads the result cards the coach copies from a Meet2Web event page (Prueba #N, name, "CLUB | 14 años", time). */
export function parseMeet2WebText(text: string, meetName: string, course: string): ParsedFile {
  const lines = text.split(/\r?\n|\t/).map((l) => l.replace(/\u00a0/g, " ").trim()).filter(Boolean);
  const athletes = new Map<string, ParsedAthlete>();
  const results: ParsedResult[] = [];
  let ev: { number: string; distance: number; stroke: number; gender: string | null; min: number | null; max: number | null } | null = null;
  let relay = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const e = EVENT_LINE.exec(line);
    if (e) {
      const title = e[2] || lines[i + 1] || "";
      relay = /relevo|relay|4\s*x/i.test(title);
      const dist = /(\d{2,4})\s*m\b/i.exec(title);
      const stroke = strokeCode(title);
      const ages = ageRange(title);
      ev = dist && stroke && !relay
        ? { number: e[1] ?? "", distance: Number(dist[1]), stroke, gender: /^\s*fem/i.test(title) ? "F" : /^\s*masc/i.test(title) ? "M" : null, min: ages.min, max: ages.max }
        : null;
      continue;
    }
    const team = TEAM_LINE.exec(line);
    if (!team || !ev || relay) continue;
    const nameLine = lines[i - 1] ?? "";
    const [last, first] = nameLine.split(",").map((p) => p.trim());
    if (!last || !first) continue;
    const placeLine = lines[i - 2] ?? "";
    let finalMs: number | null = null, seedMs: number | null = null, status: ParsedResult["status"] | null = null;
    for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
      const l = lines[j] ?? "";
      if (EVENT_LINE.test(l) || TEAM_LINE.test(l)) break;
      const seed = /^Inicial:\s*(\S+)/i.exec(l);
      if (seed) { seedMs = meet2webTimeMs(seed[1] ?? ""); continue; }
      const t = TIME_AT_START.exec(l);
      if (t && finalMs === null) { finalMs = meet2webTimeMs(t[1] ?? ""); continue; }
      if (finalMs === null && !status && l.length <= 6) status = statusOf(l) ?? null;
    }
    if (!finalMs && !status) continue;
    const code = (team[1] ?? "").trim().toUpperCase();
    const initial = /\s([A-ZÑ])$/.exec(first)?.[1] ?? "";
    const firstName = initial ? first.slice(0, -2).trim() : first;
    const key = `m2w:${meet2webAthletePath({ last, first: firstName, initial })}|${code}`;
    if (!athletes.has(key)) athletes.set(key, { key, tmId: null, federationId: null, firstName, lastName: last, birthDate: null, gender: ev.gender, teamCode: code });
    results.push({
      athleteKey: key, eventNumber: ev.number || null, distance: ev.distance, stroke: ev.stroke, gender: ev.gender, minAge: ev.min, maxAge: ev.max,
      seedMs, finalMs, course, place: finalMs && /^\d{1,3}$/.test(placeLine) ? Number(placeLine) : null,
      isDq: status === "DQ", status: finalMs ? "OK" : status ?? "NS", round: "F", splits: [],
    });
  }
  return fileOf({ name: meetName, startDate: null, endDate: null, course, location: null }, [...athletes.values()], results);
}
