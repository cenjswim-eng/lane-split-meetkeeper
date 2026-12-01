/**
 * Núcleo puro de parsers y exportadores Hy-Tek (EV3, HYV, HY3, CL2/SD3, STD).
 * Sin dependencias externas ni alias `@/`, compatible tanto con Vite/React como con Node directo.
 */

export type HyTekCourse = "LCM" | "SCM" | "SCY";
export type HyTekPackageKind = "EV3" | "HYV" | "HY3" | "SD3" | "CL2" | "STD" | "UNKNOWN";

export interface ParsedEv3Header {
  name: string;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  ageUpDate: string | null;
  course: HyTekCourse;
}

export interface ParsedSetupEventItem {
  eventNumber: string;
  distance: number;
  stroke: number; // 1=Free, 2=Back, 3=Breast, 4=Fly, 5=IM, 6=Free Relay, 7=Medley Relay
  gender: "M" | "F" | "X";
  isRelay: boolean;
  roundType: "TIMED_FINALS" | "PRELIMS_FINALS";
  minAge: number | null;
  maxAge: number | null;
  course: HyTekCourse;
  sessionNumber: number;
  entryFee: number | null;
  qualifyingTimesMs: Partial<Record<HyTekCourse, number | null>>;
  minTimeMs: number | null;
  maxTimeMs: number | null;
}

export interface ParsedSetupFileResult {
  format: "EV3" | "HYV";
  meet: ParsedEv3Header;
  events: ParsedSetupEventItem[];
  duplicateEvents: string[];
  warnings: string[];
  errors: string[];
}

export interface ParsedTimeStandardItem {
  name: string;
  standardCode: string | null;
  distance: number;
  stroke: number;
  course: HyTekCourse;
  gender: "M" | "F" | "X";
  minAge: number | null;
  maxAge: number | null;
  minTimeMs: number | null;
  maxTimeMs: number | null;
}

export interface ParsedStdFileResult {
  format: "STD";
  standardSetName: string;
  standards: ParsedTimeStandardItem[];
  warnings: string[];
  errors: string[];
}

export interface HyTekCoreRelayLeg {
  athleteId: string;
  lastName: string;
  firstName: string;
  gender: "M" | "F" | "X";
  order: number;
}

export interface HyTekCoreRelayRecord {
  teamCode: string;
  relayLetter: string;
  eventNumber: string;
  distance: number;
  stroke: 6 | 7;
  gender: "M" | "F" | "X";
  course: HyTekCourse;
  minAge: number | null;
  maxAge: number | null;
  seedTimeMs: number | null;
  finalTimeMs: number | null;
  status: "OK" | "NT" | "DQ" | "NS" | "SCR" | "DNF";
  place: number | null;
  round: "P" | "F" | "S";
  legs: HyTekCoreRelayLeg[];
  splits: { distance: number; cumulativeMs: number }[];
}

export interface HyTekCoreAthleteRecord {
  id: string;
  firstName: string;
  lastName: string;
  middleInitial: string | null;
  preferredName: string | null;
  gender: "M" | "F" | "X";
  birthDate: string | null;
  federationId: string | null;
  teamCode: string;
  lscCode: string | null;
  countryCode: string | null;
  attachedStatus: "A" | "U";
}

export interface HyTekCoreEntryRecord {
  athleteId: string;
  eventNumber: string;
  distance: number;
  stroke: number;
  course: HyTekCourse;
  gender: "M" | "F" | "X";
  minAge: number | null;
  maxAge: number | null;
  seedTimeMs: number | null;
  finalTimeMs: number | null;
  status: "OK" | "NT" | "DQ" | "NS" | "SCR" | "DNF";
  place: number | null;
  round: "P" | "F" | "S";
  splits: { distance: number; cumulativeMs: number }[];
}

export interface ParsedHy3Complete {
  format: "HY3";
  meet: ParsedEv3Header;
  teams: { code: string; name: string; shortName: string | null }[];
  athletes: HyTekCoreAthleteRecord[];
  entries: HyTekCoreEntryRecord[];
  relays: HyTekCoreRelayRecord[];
  duplicateAthletes: string[];
  duplicateTeams: string[];
  checksumErrors: number;
  warnings: string[];
  errors: string[];
}

export interface ParsedSdifComplete {
  format: "SD3" | "CL2";
  meet: ParsedEv3Header;
  teams: { code: string; name: string }[];
  athletes: { key: string; name: string; teamCode: string; birthDate: string | null; gender: "M" | "F" | "X" }[];
  resultsCount: number;
  warnings: string[];
  errors: string[];
}

export function sanitizeHyTekAscii(
  text: string | null | undefined,
  opts: { stripCommas?: boolean; stripSemicolons?: boolean; uppercase?: boolean; maxLength?: number } = {}
): string {
  if (!text) return "";
  let s = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7e]/g, "");
  if (opts.stripCommas) s = s.replace(/,/g, " ");
  if (opts.stripSemicolons) s = s.replace(/;/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  if (opts.uppercase) s = s.toUpperCase();
  if (typeof opts.maxLength === "number" && opts.maxLength >= 0) {
    s = s.slice(0, opts.maxLength).trimEnd();
  }
  return s;
}

/**
 * Algoritmo estándar Hy-Tek (HY3) de checksum de 2 dígitos sobre los primeros 128 caracteres.
 */
export function computeHy3Checksum(line128: string): string {
  const padded = line128.padEnd(128, " ").slice(0, 128);
  let evenSum = 0;
  let oddSum = 0;
  for (let i = 0; i < 128; i++) {
    const code = padded.charCodeAt(i);
    if (i % 2 === 0) evenSum += code;
    else oddSum += 2 * code;
  }
  const value = Math.floor((evenSum + oddSum) / 21) + 205;
  const tens = Math.floor((value % 100) / 10);
  const ones = value % 10;
  return `${ones}${tens}`;
}

export function decodeWindows1252(bytes: Uint8Array | ArrayBuffer): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return new TextDecoder("windows-1252").decode(arr);
}

export function encodeWindows1252Bytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[i] = code <= 0xff ? code : 0x3f;
  }
  return out;
}

export function parseTimeStringToMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const clean = raw
    .trim()
    .toUpperCase()
    .replace(/[LSY]$/i, "");
  if (!clean || ["NT", "NS", "DQ", "SCR", "DNF", "DFS", "0", "0.0", "0.00"].includes(clean)) {
    return null;
  }
  const minSec = /^(\d+):(\d{1,2})\.(\d{1,2})$/.exec(clean);
  if (minSec) {
    const mins = Number(minSec[1]);
    const secs = Number(minSec[2]);
    const centis = Number(minSec[3].padEnd(2, "0"));
    if (secs >= 60) return null;
    return mins * 60_000 + secs * 1000 + centis * 10;
  }
  const secOnly = /^(\d+)\.(\d{1,2})$/.exec(clean);
  if (secOnly) {
    const secs = Number(secOnly[1]);
    const centis = Number(secOnly[2].padEnd(2, "0"));
    return secs * 1000 + centis * 10;
  }
  return null;
}

export function formatMsToHyTekTime(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return "NT";
  const totalCentis = Math.round(ms / 10);
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const secs = totalSeconds % 60;
  const mins = Math.floor(totalSeconds / 60);
  if (mins > 0) {
    return `${mins}:${String(secs).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
  }
  return `${secs}.${String(centis).padStart(2, "0")}`;
}

export function parseMmDdYyyyToIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().replace(/[^0-9]/g, "");
  if (s.length !== 8) return null;
  const mm = Number(s.slice(0, 2));
  const dd = Number(s.slice(2, 4));
  const yyyy = Number(s.slice(4, 8));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 1900 || yyyy > 2100) return null;
  return `${String(yyyy).padStart(4, "0")}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

export function formatIsoToMmDdYyyy(iso: string | null | undefined, withSlashes = false): string {
  if (!iso) return "";
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(iso.trim());
  if (!m) return "";
  const mm = m[2].padStart(2, "0");
  const dd = m[3].padStart(2, "0");
  const yyyy = m[1];
  return withSlashes ? `${mm}/${dd}/${yyyy}` : `${mm}${dd}${yyyy}`;
}

export function parseCourseCode(raw: string | null | undefined): HyTekCourse {
  const c = (raw ?? "").trim().toUpperCase();
  if (c === "S" || c === "SCM" || c === "25M") return "SCM";
  if (c === "Y" || c === "SCY" || c === "25Y") return "SCY";
  return "LCM";
}

function parseGenderCode(raw: string | null | undefined): "M" | "F" | "X" {
  const g = (raw ?? "").trim().toUpperCase();
  if (g === "M" || g === "B" || g === "BOYS") return "M";
  if (g === "F" || g === "G" || g === "W" || g === "GIRLS") return "F";
  return "X";
}

function parseStrokeCode(raw: string | null | undefined, isRelay: boolean): number {
  const s = (raw ?? "").trim().toUpperCase();
  if (isRelay) {
    if (s === "E" || s === "5" || s === "7" || s.includes("MEDLEY") || s.includes("COMB") || s.includes("ESTIL")) {
      return 7;
    }
    return 6;
  }
  if (s === "1" || s === "A" || s.startsWith("FREE") || s.startsWith("LIB")) return 1;
  if (s === "2" || s === "B" || s.startsWith("BACK") || s.startsWith("ESP")) return 2;
  if (s === "3" || s === "C" || s.startsWith("BREAST") || s.startsWith("PEC")) return 3;
  if (s === "4" || s === "D" || s.startsWith("FLY") || s.startsWith("BUTT") || s.startsWith("MAR")) return 4;
  if (s === "5" || s === "E" || s === "IM" || s.startsWith("MEDLEY") || s.startsWith("COMB") || s === "CI") return 5;
  return 1;
}

export function detectHyTekPackageKind(fileName: string, text?: string): HyTekPackageKind {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".ev3")) return "EV3";
  if (lower.endsWith(".hyv")) return "HYV";
  if (lower.endsWith(".hy3")) return "HY3";
  if (lower.endsWith(".sd3")) return "SD3";
  if (lower.endsWith(".cl2")) return "CL2";
  if (lower.endsWith(".std")) return "STD";
  if (text) {
    const first = text.replace(/^\uFEFF/, "").trimStart();
    if (first.startsWith("A1")) return "HY3";
    if (first.startsWith("A0")) return "SD3";
    if (first.includes(";") && /\*>/.test(first)) return "EV3";
  }
  return "UNKNOWN";
}

/**
 * Parser puro para archivos .EV3 (Meet Events) delimitados por `;`
 */
export function parseEv3Text(text: string): ParsedSetupFileResult {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r\n|\n|\r/)
    .map((l) => l.replace(/\*>\s*$/, "").trim())
    .filter(Boolean);

  const errors: string[] = [];
  const warnings: string[] = [];
  if (lines.length < 2) {
    errors.push("El archivo .EV3 debe contener un encabezado y al menos una prueba.");
    return {
      format: "EV3",
      meet: { name: "Torneo sin nombre", location: null, startDate: null, endDate: null, ageUpDate: null, course: "LCM" },
      events: [],
      duplicateEvents: [],
      warnings,
      errors,
    };
  }

  const header = lines[0]!.split(";").map((s) => s.trim());
  const dateSlots = header
    .map((v, idx) => ({ idx, iso: parseMmDdYyyyToIso(v) }))
    .filter((d) => d.iso != null);

  const startDate = dateSlots[0]?.iso ?? null;
  const endDate = dateSlots[1]?.iso ?? startDate;
  const ageUpDate = dateSlots[2]?.iso ?? (startDate ? `${startDate.slice(0, 4)}-12-31` : null);
  const rawCourseToken =
    header.find((v) => ["L", "S", "Y", "LCM", "SCM", "SCY"].includes(v.toUpperCase())) ?? "L";
  const course = parseCourseCode(rawCourseToken);
  const locationCandidate =
    header[1] && !["L", "S", "Y"].includes(header[1].toUpperCase()) && !parseMmDdYyyyToIso(header[1])
      ? header[1]
      : header[9] && !parseMmDdYyyyToIso(header[9])
        ? header[9]
        : null;

  const meet: ParsedEv3Header = {
    name: header[0] || "Torneo EV3",
    location: locationCandidate || null,
    startDate,
    endDate,
    ageUpDate,
    course,
  };

  const events: ParsedSetupEventItem[] = [];
  const seenKeys = new Set<string>();
  const duplicateEvents: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const f = lines[i]!.split(";").map((s) => s.trim());
    if (f.length < 9) {
      warnings.push(`Línea ${i + 1} ignorada: campos insuficientes en .EV3.`);
      continue;
    }

    // Soportar layout oficial MM ([4]='I'/'R', [5]=gender, [8]=distance, [9]=stroke)
    // y layout compacto ([4]='I'/'R', [2]=gender, [5]=distance, [3]=strokeName)
    const isStandardMm =
      ["F", "P", "T", "S"].includes((f[2] ?? "").toUpperCase()) ||
      ["A", "B", "C", "D", "E"].includes((f[9] ?? "").toUpperCase()) ||
      f.length >= 20;

    const eventNumber = f[1] || f[0] || String(i);
    const isRelay = (f[4] ?? "").toUpperCase() === "R";
    const gender = parseGenderCode(isStandardMm ? f[5] : f[2]);
    const distance = Number(isStandardMm ? f[8] : f[5]) || 0;
    const stroke = parseStrokeCode(isStandardMm ? f[9] : f[3], isRelay);
    const minAgeRaw = Number(f[6]);
    const maxAgeRaw = Number(f[7]);
    const minAge = Number.isFinite(minAgeRaw) && minAgeRaw > 0 ? minAgeRaw : null;
    const maxAge = Number.isFinite(maxAgeRaw) && maxAgeRaw > 0 && maxAgeRaw < 99 ? maxAgeRaw : null;
    const sessionRaw = Number(isStandardMm ? f[21] ?? f[10] ?? "1" : f[8] ?? "1");
    const sessionNumber = Number.isFinite(sessionRaw) && sessionRaw >= 1 ? sessionRaw : 1;
    const roundType = (f[3] ?? "") === "2" ? "PRELIMS_FINALS" : "TIMED_FINALS";
    const feeRaw = Number(isStandardMm ? f[14] : f[9]);
    const entryFee = Number.isFinite(feeRaw) && feeRaw > 0 ? feeRaw : null;

    const lcmCut = parseTimeStringToMs(f[16]);
    const scmCut = parseTimeStringToMs(f[18]);
    const scyCut = parseTimeStringToMs(f[20]);
    const rowCourse = f[25] ? parseCourseCode(f[25]) : course;

    const key = `${eventNumber}|${gender}|${minAge ?? 0}|${maxAge ?? 99}`;
    if (seenKeys.has(key)) {
      duplicateEvents.push(eventNumber);
    }
    seenKeys.add(key);

    if (distance <= 0) {
      errors.push(`Prueba ${eventNumber} (fila ${i + 1}): distancia inválida.`);
      continue;
    }

    events.push({
      eventNumber,
      distance,
      stroke,
      gender,
      isRelay,
      roundType,
      minAge,
      maxAge,
      course: rowCourse,
      sessionNumber,
      entryFee,
      qualifyingTimesMs: {
        ...(lcmCut != null ? { LCM: lcmCut } : {}),
        ...(scmCut != null ? { SCM: scmCut } : {}),
        ...(scyCut != null ? { SCY: scyCut } : {}),
      },
      minTimeMs: lcmCut ?? scmCut ?? scyCut ?? null,
      maxTimeMs: null,
    });
  }

  if (duplicateEvents.length > 0) {
    warnings.push(`Pruebas duplicadas detectadas en EV3: ${[...new Set(duplicateEvents)].join(", ")}`);
  }

  return { format: "EV3", meet, events, duplicateEvents, warnings, errors };
}

/**
 * Parser puro para archivos .HYV (Team Manager Event Setup)
 */
export function parseHyvText(text: string): ParsedSetupFileResult {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r\n|\n|\r/)
    .map((l) => l.replace(/\*>\s*$/, "").trim())
    .filter(Boolean);

  const errors: string[] = [];
  const warnings: string[] = [];
  if (lines.length < 2) {
    errors.push("El archivo .HYV debe contener encabezado y al menos una prueba.");
    return {
      format: "HYV",
      meet: { name: "Torneo HYV", location: null, startDate: null, endDate: null, ageUpDate: null, course: "LCM" },
      events: [],
      duplicateEvents: [],
      warnings,
      errors,
    };
  }

  const header = lines[0]!.split(";").map((s) => s.trim());
  const startDate = parseMmDdYyyyToIso(header[1]);
  const endDate = parseMmDdYyyyToIso(header[2]) ?? startDate;
  const ageUpDate = parseMmDdYyyyToIso(header[3]) ?? (startDate ? `${startDate.slice(0, 4)}-12-31` : null);
  const courseToken = header.find((v) => ["L", "S", "Y", "LCM", "SCM", "SCY"].includes(v.toUpperCase())) ?? "L";
  const course = parseCourseCode(courseToken);

  const events: ParsedSetupEventItem[] = [];
  const seen = new Set<string>();
  const duplicateEvents: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const f = lines[i]!.split(";").map((s) => s.trim());
    if (f.length < 8) {
      warnings.push(`Línea ${i + 1} ignorada en .HYV.`);
      continue;
    }
    const eventNumber = f[0] || String(i);
    const roundType = (f[1] ?? "").toUpperCase() === "P" ? "PRELIMS_FINALS" : "TIMED_FINALS";
    const gender = parseGenderCode(f[2]);
    const isRelay = (f[3] ?? "").toUpperCase() === "R";
    const distance = Number(f[4]) || 0;
    const stroke = parseStrokeCode(f[5], isRelay);
    const minAgeRaw = Number(f[6]);
    const maxAgeRaw = Number(f[7]);
    const minAge = Number.isFinite(minAgeRaw) && minAgeRaw > 0 ? minAgeRaw : null;
    const maxAge = Number.isFinite(maxAgeRaw) && maxAgeRaw > 0 && maxAgeRaw < 99 ? maxAgeRaw : null;
    const lcmCut = parseTimeStringToMs(f[9]);
    const scmCut = parseTimeStringToMs(f[13]);
    const scyCut = parseTimeStringToMs(f[15]);
    const sessionNumber = Math.max(1, Number(f[11] ?? f[8] ?? 1) || 1);

    const key = `${eventNumber}|${gender}|${minAge ?? 0}|${maxAge ?? 99}`;
    if (seen.has(key)) duplicateEvents.push(eventNumber);
    seen.add(key);

    if (distance <= 0) {
      errors.push(`Prueba ${eventNumber} (fila ${i + 1}): distancia inválida en HYV.`);
      continue;
    }

    events.push({
      eventNumber,
      distance,
      stroke,
      gender,
      isRelay,
      roundType,
      minAge,
      maxAge,
      course,
      sessionNumber,
      entryFee: null,
      qualifyingTimesMs: {
        ...(lcmCut != null ? { LCM: lcmCut } : {}),
        ...(scmCut != null ? { SCM: scmCut } : {}),
        ...(scyCut != null ? { SCY: scyCut } : {}),
      },
      minTimeMs: lcmCut ?? scmCut ?? scyCut ?? null,
      maxTimeMs: null,
    });
  }

  return {
    format: "HYV",
    meet: {
      name: header[0] || "Torneo HYV",
      location: header[5] || null,
      startDate,
      endDate,
      ageUpDate,
      course,
    },
    events,
    duplicateEvents,
    warnings,
    errors,
  };
}

/**
 * Parser puro para archivos .STD (Estándares de Tiempo / Marcas Mínimas y Máximas Hy-Tek)
 */
export function parseStdText(text: string, fallbackName = "Estándares Hy-Tek"): ParsedStdFileResult {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r\n|\n|\r/)
    .map((l) => l.replace(/\*>\s*$/, "").trim())
    .filter((l) => l && !l.startsWith("#") && !l.startsWith("//"));

  const standards: ParsedTimeStandardItem[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  let setName = fallbackName;

  for (let i = 0; i < lines.length; i++) {
    const f = lines[i]!.split(/[;\t|]/).map((s) => s.trim());
    if (i === 0 && f.length <= 4 && !/^\d+$/.test(f[4] ?? "")) {
      if (f[0]) setName = f[0];
      continue;
    }
    if (f.length < 7) {
      warnings.push(`Fila ${i + 1} ignorada en .STD: faltan columnas.`);
      continue;
    }
    // Formato: standardCode;gender;minAge;maxAge;distance;stroke;course;minTime;maxTime
    const standardCode = f[0] || "STD";
    const gender = parseGenderCode(f[1]);
    const minAge = f[2] && Number(f[2]) > 0 ? Number(f[2]) : null;
    const maxAge = f[3] && Number(f[3]) > 0 && Number(f[3]) < 99 ? Number(f[3]) : null;
    const distance = Number(f[4]) || 0;
    const isRelay = ["R", "6", "7"].includes((f[5] ?? "").toUpperCase());
    const stroke = parseStrokeCode(f[5], isRelay);
    const course = parseCourseCode(f[6]);
    const minTimeMs = parseTimeStringToMs(f[7]);
    const maxTimeMs = parseTimeStringToMs(f[8]);

    if (distance <= 0) {
      errors.push(`Fila ${i + 1} en .STD: distancia inválida.`);
      continue;
    }

    standards.push({
      name: `${setName} · ${standardCode}`,
      standardCode,
      distance,
      stroke,
      course,
      gender,
      minAge,
      maxAge,
      minTimeMs,
      maxTimeMs,
    });
  }

  return { format: "STD", standardSetName: setName, standards, warnings, errors };
}

/**
 * Parser completo de .HY3 (130 chars, validación de checksum, B1/B2/C1/D1/E1/E2/F1/F2/F3/G1)
 */
export function parseHy3Complete(input: string | Uint8Array | ArrayBuffer): ParsedHy3Complete {
  const text = typeof input === "string" ? input : decodeWindows1252(input);
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim().length > 0);
  const strokesMap: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5 };

  const res: ParsedHy3Complete = {
    format: "HY3",
    meet: {
      name: "Torneo HY3",
      location: null,
      startDate: null,
      endDate: null,
      ageUpDate: null,
      course: "LCM",
    },
    teams: [],
    athletes: [],
    entries: [],
    relays: [],
    duplicateAthletes: [],
    duplicateTeams: [],
    checksumErrors: 0,
    warnings: [],
    errors: [],
  };

  const teamSet = new Set<string>();
  const athleteKeys = new Set<string>();
  let currentTeam = "UN";
  let currentAthleteId = "";
  let lastEntry: HyTekCoreEntryRecord | null = null;
  let lastRelay: HyTekCoreRelayRecord | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    if (raw.length > 0 && raw.length < 130) {
      res.warnings.push(`Línea ${i + 1}: longitud ${raw.length} menor a 130 caracteres.`);
    }
    const line = raw.padEnd(130, " ");
    const code = line.slice(0, 2);

    if (raw.length >= 130) {
      const expected = computeHy3Checksum(line.slice(0, 128));
      const actual = line.slice(128, 130);
      if (actual.trim() && actual !== expected) {
        res.checksumErrors += 1;
        res.warnings.push(`Línea ${i + 1} (${code}): checksum inválido (${actual} != ${expected}).`);
      }
    }

    const col = (s: number, w: number) => line.slice(s - 1, s - 1 + w).trim();

    if (code === "B1") {
      res.meet.name = col(3, 45) || res.meet.name;
      res.meet.location = col(48, 45) || null;
      res.meet.startDate = parseMmDdYyyyToIso(col(93, 8));
      res.meet.endDate = parseMmDdYyyyToIso(col(101, 8)) ?? res.meet.startDate;
      res.meet.ageUpDate = parseMmDdYyyyToIso(col(109, 8)) ?? (res.meet.startDate ? `${res.meet.startDate.slice(0, 4)}-12-31` : null);
    } else if (code === "B2") {
      res.meet.course = parseCourseCode(col(99, 1));
    } else if (code === "C1") {
      const teamCode = col(3, 5).toUpperCase() || "UN";
      const name = col(8, 30) || teamCode;
      const shortName = col(38, 16) || null;
      currentTeam = teamCode;
      if (teamSet.has(teamCode)) {
        res.duplicateTeams.push(teamCode);
      } else {
        teamSet.add(teamCode);
        res.teams.push({ code: teamCode, name, shortName });
      }
    } else if (code === "D1") {
      const gender = parseGenderCode(col(3, 1));
      const id = col(4, 5) || String(res.athletes.length + 1);
      const lastName = col(9, 20);
      const firstName = col(29, 20);
      const middleInitial = col(49, 1) || null;
      const preferredName = col(50, 20) || null;
      const federationId = col(70, 14) || null;
      const birthDate = parseMmDdYyyyToIso(col(89, 8));
      const attachedStatus = col(98, 1) === "U" ? "U" : "A";
      const lscCode = col(102, 2) || null;
      const countryCode = col(104, 3) || null;

      currentAthleteId = id;
      lastEntry = null;
      lastRelay = null;

      const dedupKey = `${lastName.toUpperCase()}|${firstName.toUpperCase()}|${birthDate ?? ""}|${currentTeam}`;
      if (athleteKeys.has(dedupKey)) {
        res.duplicateAthletes.push(`${lastName}, ${firstName}`);
      } else {
        athleteKeys.add(dedupKey);
        res.athletes.push({
          id,
          firstName,
          lastName,
          middleInitial,
          preferredName,
          gender,
          birthDate,
          federationId,
          teamCode: currentTeam,
          lscCode,
          countryCode,
          attachedStatus,
        });
      }
    } else if (code === "E1") {
      const distance = Number(col(16, 6)) || 0;
      const stroke = strokesMap[col(22, 1)] ?? 1;
      const minAgeRaw = Number(col(23, 3));
      const maxAgeRaw = Number(col(26, 3));
      const entry: HyTekCoreEntryRecord = {
        athleteId: col(4, 5) || currentAthleteId,
        eventNumber: col(39, 4) || String(res.entries.length + 1),
        distance,
        stroke,
        course: parseCourseCode(col(51, 1) || res.meet.course),
        gender: parseGenderCode(col(14, 1)),
        minAge: minAgeRaw > 0 ? minAgeRaw : null,
        maxAge: maxAgeRaw > 0 && maxAgeRaw < 99 ? maxAgeRaw : null,
        seedTimeMs: parseTimeStringToMs(col(43, 8)),
        finalTimeMs: null,
        status: "NT",
        place: null,
        round: "F",
        splits: [],
      };
      if (entry.seedTimeMs != null) entry.status = "OK";
      res.entries.push(entry);
      lastEntry = entry;
      lastRelay = null;
    } else if (code === "E2" && lastEntry) {
      const roundChar = col(3, 1);
      lastEntry.round = roundChar === "P" ? "P" : roundChar === "S" ? "S" : "F";
      const rawFinal = col(4, 8);
      const dqFlag = col(13, 3).toUpperCase();
      const placeRaw = Number(col(30, 4));
      lastEntry.place = Number.isFinite(placeRaw) && placeRaw > 0 ? placeRaw : null;
      if (dqFlag === "DQ" || rawFinal.toUpperCase() === "DQ") {
        lastEntry.status = "DQ";
        lastEntry.finalTimeMs = null;
      } else if (rawFinal.toUpperCase() === "NS" || rawFinal.toUpperCase() === "DNS") {
        lastEntry.status = "NS";
      } else if (rawFinal.toUpperCase() === "SCR") {
        lastEntry.status = "SCR";
      } else {
        const ms = parseTimeStringToMs(rawFinal);
        lastEntry.finalTimeMs = ms;
        lastEntry.status = ms != null ? "OK" : "NT";
      }
    } else if (code === "F1") {
      const teamCode = col(3, 5).toUpperCase() || currentTeam;
      const relayLetter = col(8, 1).toUpperCase() || "A";
      const gender = parseGenderCode(col(13, 1));
      const distance = Number(col(16, 6)) || 200;
      const strokeChar = col(22, 1).toUpperCase();
      const stroke: 6 | 7 = strokeChar === "E" ? 7 : 6;
      const minAgeRaw = Number(col(23, 3));
      const maxAgeRaw = Number(col(26, 3));
      const relay: HyTekCoreRelayRecord = {
        teamCode,
        relayLetter,
        eventNumber: col(39, 4) || String(res.relays.length + 1),
        distance,
        stroke,
        gender,
        course: parseCourseCode(col(51, 1) || res.meet.course),
        minAge: minAgeRaw > 0 ? minAgeRaw : null,
        maxAge: maxAgeRaw > 0 && maxAgeRaw < 99 ? maxAgeRaw : null,
        seedTimeMs: parseTimeStringToMs(col(43, 8)),
        finalTimeMs: null,
        status: "OK",
        place: null,
        round: "F",
        legs: [],
        splits: [],
      };
      if (relay.seedTimeMs == null) relay.status = "NT";
      res.relays.push(relay);
      lastRelay = relay;
      lastEntry = null;
    } else if (code === "F2" && lastRelay) {
      const roundChar = col(3, 1);
      lastRelay.round = roundChar === "P" ? "P" : roundChar === "S" ? "S" : "F";
      const rawFinal = col(4, 8);
      const dqFlag = col(13, 3).toUpperCase();
      const placeRaw = Number(col(30, 4));
      lastRelay.place = Number.isFinite(placeRaw) && placeRaw > 0 ? placeRaw : null;
      if (dqFlag === "DQ" || rawFinal.toUpperCase() === "DQ") {
        lastRelay.status = "DQ";
        lastRelay.finalTimeMs = null;
      } else {
        const ms = parseTimeStringToMs(rawFinal);
        lastRelay.finalTimeMs = ms;
        lastRelay.status = ms != null ? "OK" : lastRelay.seedTimeMs != null ? "OK" : "NT";
      }
    } else if (code === "F3" && lastRelay) {
      // Hasta 4 nadadores por línea F3 (26 chars por nadador: gender(1)+id(5)+apellido,nombre(20))
      for (let legIdx = 0; legIdx < 4; legIdx++) {
        const base = 2 + legIdx * 26;
        const genderChar = line.slice(base, base + 1).trim();
        const athleteId = line.slice(base + 1, base + 6).trim();
        const legName = line.slice(base + 6, base + 26).trim();
        if (!athleteId && !legName) continue;
        const [ln, fn] = legName.includes(",") ? legName.split(",").map((s) => s.trim()) : [legName, ""];
        lastRelay.legs.push({
          athleteId: athleteId || String(legIdx + 1),
          lastName: ln || legName,
          firstName: fn || "",
          gender: parseGenderCode(genderChar),
          order: lastRelay.legs.length + 1,
        });
      }
    } else if (code === "G1") {
      const target = lastEntry ?? lastRelay;
      if (target) {
        const splitDistBase = target.course === "LCM" ? 50 : 25;
        for (let slot = 0; slot < 10; slot++) {
          const chunk = line.slice(2 + slot * 11, 2 + (slot + 1) * 11);
          if (!chunk.trim()) continue;
          const lapIdx = Number(chunk.slice(0, 3).trim());
          const cumulativeMs = parseTimeStringToMs(chunk.slice(3, 11));
          if (Number.isFinite(lapIdx) && lapIdx > 0 && cumulativeMs != null) {
            target.splits.push({ distance: lapIdx * splitDistBase, cumulativeMs });
          }
        }
      }
    }
  }

  return res;
}

/**
 * Parser ligero SDIF v3 (.SD3 / .CL2 de 160 chars) para vista previa e inspección ZIP
 */
export function parseSdifSummary(input: string | Uint8Array, format: "SD3" | "CL2" = "SD3"): ParsedSdifComplete {
  const text = typeof input === "string" ? input : decodeWindows1252(input);
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim().length > 0);
  const warnings: string[] = [];
  const errors: string[] = [];
  const meet: ParsedEv3Header = {
    name: "Torneo SDIF",
    location: null,
    startDate: null,
    endDate: null,
    ageUpDate: null,
    course: "LCM",
  };
  const teams = new Map<string, string>();
  const athletes = new Map<string, { key: string; name: string; teamCode: string; birthDate: string | null; gender: "M" | "F" | "X" }>();
  let resultsCount = 0;
  let currentTeam = "UN";

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    if (raw.length !== 160) {
      warnings.push(`Línea ${i + 1}: ancho SDIF ${raw.length} (esperado 160).`);
    }
    const code = raw.slice(0, 2);
    if (code === "B1") {
      meet.name = raw.slice(11, 41).trim() || meet.name;
      meet.location = raw.slice(41, 71).trim() || null;
      meet.startDate = parseMmDdYyyyToIso(raw.slice(121, 129));
      meet.endDate = parseMmDdYyyyToIso(raw.slice(129, 137)) ?? meet.startDate;
      meet.course = parseCourseCode(raw.slice(149, 150));
    } else if (code === "C1") {
      currentTeam = raw.slice(11, 17).trim().toUpperCase() || "UN";
      const teamName = raw.slice(17, 47).trim() || currentTeam;
      if (!teams.has(currentTeam)) teams.set(currentTeam, teamName);
    } else if (code === "D0") {
      const name = raw.slice(11, 39).trim();
      const birthDate = parseMmDdYyyyToIso(raw.slice(55, 63));
      const gender = parseGenderCode(raw.slice(65, 66));
      const key = `${name}|${birthDate ?? ""}|${currentTeam}`;
      if (name && !athletes.has(key)) {
        athletes.set(key, { key, name, teamCode: currentTeam, birthDate, gender });
      }
      resultsCount += 1;
    }
  }

  return {
    format,
    meet,
    teams: [...teams.entries()].map(([code, name]) => ({ code, name })),
    athletes: [...athletes.values()],
    resultsCount,
    warnings,
    errors,
  };
}

/**
 * Serializador de archivo .EV3 compatible con Team Manager / Meet Manager
 */
export function buildEv3SetupText(
  meet: { name: string; location?: string | null; startDate: string; endDate?: string | null; ageUpDate?: string | null; course: HyTekCourse },
  events: ParsedSetupEventItem[]
): string {
  const start = formatIsoToMmDdYyyy(meet.startDate, true) || "01/01/2026";
  const end = formatIsoToMmDdYyyy(meet.endDate ?? meet.startDate, true) || start;
  const ageUp = formatIsoToMmDdYyyy(meet.ageUpDate ?? `${meet.startDate.slice(0, 4)}-12-31`, true) || start;
  const courseChar = meet.course === "SCM" ? "S" : meet.course === "SCY" ? "Y" : "L";

  const lines = [
    [
      sanitizeHyTekAscii(meet.name, { stripSemicolons: true, maxLength: 45 }),
      sanitizeHyTekAscii(meet.location ?? "", { stripSemicolons: true, maxLength: 30 }),
      start,
      end,
      ageUp,
      courseChar,
      "0",
      "0",
      "0",
      "SwimLaneCoach",
      "",
      "2.0",
      start,
    ].join(";") + "*>",
  ];

  events.forEach((ev, idx) => {
    const f = Array<string>(30).fill("");
    const evCourse = ev.course === "SCM" ? "S" : ev.course === "SCY" ? "Y" : "L";
    const cutLcm = ev.qualifyingTimesMs.LCM ?? (ev.course === "LCM" ? ev.minTimeMs : null);
    const cutScm = ev.qualifyingTimesMs.SCM ?? (ev.course === "SCM" ? ev.minTimeMs : null);
    const cutScy = ev.qualifyingTimesMs.SCY ?? (ev.course === "SCY" ? ev.minTimeMs : null);
    f[0] = String(idx + 1);
    f[1] = sanitizeHyTekAscii(ev.eventNumber, { stripSemicolons: true, maxLength: 5 }) || String(idx + 1);
    f[2] = "F";
    f[3] = ev.roundType === "PRELIMS_FINALS" ? "2" : "1";
    f[4] = ev.isRelay ? "R" : "I";
    f[5] = ev.gender === "F" ? "G" : ev.gender === "M" ? "B" : "X";
    f[6] = String(ev.minAge ?? 0);
    f[7] = String(ev.maxAge ?? 99);
    f[8] = String(ev.distance);
    f[9] = ev.isRelay ? (ev.stroke === 7 ? "E" : "A") : ("ABCDE"[ev.stroke - 1] ?? "A");
    f[10] = "0";
    f[13] = "N";
    f[14] = String(ev.entryFee ?? 0);
    f[16] = cutLcm != null ? formatMsToHyTekTime(cutLcm) : "";
    f[18] = cutScm != null ? formatMsToHyTekTime(cutScm) : "";
    f[20] = cutScy != null ? formatMsToHyTekTime(cutScy) : "";
    f[21] = String(ev.sessionNumber || 1);
    f[22] = String(idx + 1);
    f[23] = "1";
    f[25] = evCourse;
    f[29] = ev.isRelay ? "4" : "0";
    lines.push(f.join(";") + "*>");
  });

  return lines.join("\r\n") + "\r\n";
}

/**
 * Serializador de archivo .HYV compatible con Team Manager
 */
export function buildHyvSetupText(
  meet: { name: string; location?: string | null; startDate: string; endDate?: string | null; ageUpDate?: string | null; course: HyTekCourse },
  events: ParsedSetupEventItem[]
): string {
  const start = formatIsoToMmDdYyyy(meet.startDate, true) || "01/01/2026";
  const end = formatIsoToMmDdYyyy(meet.endDate ?? meet.startDate, true) || start;
  const ageUp = formatIsoToMmDdYyyy(meet.ageUpDate ?? `${meet.startDate.slice(0, 4)}-12-31`, true) || start;
  const courseChar = meet.course === "SCM" ? "S" : meet.course === "SCY" ? "Y" : "L";

  const lines = [
    [
      sanitizeHyTekAscii(meet.name, { stripSemicolons: true, maxLength: 45 }),
      start,
      end,
      ageUp,
      courseChar,
      sanitizeHyTekAscii(meet.location ?? "", { stripSemicolons: true, maxLength: 30 }),
      "",
      "",
      "SwimLaneCoach",
    ].join(";") + "*>",
  ];

  for (const ev of events) {
    const f = Array<string>(16).fill("");
    f[0] = sanitizeHyTekAscii(ev.eventNumber, { stripSemicolons: true, maxLength: 5 });
    f[1] = ev.roundType === "PRELIMS_FINALS" ? "P" : "F";
    f[2] = ev.gender;
    f[3] = ev.isRelay ? "R" : "I";
    f[4] = String(ev.distance);
    f[5] = String(ev.isRelay ? (ev.stroke === 7 ? 5 : 1) : ev.stroke);
    f[6] = String(ev.minAge ?? 0);
    f[7] = String(ev.maxAge ?? 99);
    f[8] = String(ev.sessionNumber || 1);
    f[9] = ev.qualifyingTimesMs.LCM ? formatMsToHyTekTime(ev.qualifyingTimesMs.LCM) : "";
    f[11] = String(ev.sessionNumber || 1);
    f[13] = ev.qualifyingTimesMs.SCM ? formatMsToHyTekTime(ev.qualifyingTimesMs.SCM) : "";
    f[15] = ev.qualifyingTimesMs.SCY ? formatMsToHyTekTime(ev.qualifyingTimesMs.SCY) : "";
    lines.push(f.join(";") + "*>");
  }

  return lines.join("\r\n") + "\r\n";
}

/**
 * Convención de nombre ZIP para Meet Manager:
 * `SIGLA-Entries-NombreEvento-Fecha.zip` (ASCII limpio)
 */
export function buildMeetEntriesZipFilename(
  clubCode: string,
  meetName: string,
  meetDate?: string | null,
  kind: "Entries" | "Results" | "Events" = "Entries"
): string {
  const sig = sanitizeHyTekAscii(clubCode, { uppercase: true }).replace(/[^A-Z0-9]/g, "").slice(0, 5) || "CLUB";
  const ev = sanitizeHyTekAscii(meetName).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28) || "Meet";
  const dt = (meetDate ?? new Date().toISOString().slice(0, 10)).replace(/[^0-9]/g, "").slice(0, 8) || "20260101";
  return `${sig}-${kind}-${ev}-${dt}.zip`;
}

export interface Hy3ExportBundleInput {
  meet: {
    name: string;
    location?: string | null;
    startDate: string;
    endDate?: string | null;
    ageUpDate?: string | null;
    course: HyTekCourse;
  };
  teams: { code: string; name: string; shortName?: string | null }[];
  athletes: HyTekCoreAthleteRecord[];
  entries: HyTekCoreEntryRecord[];
  relays?: HyTekCoreRelayRecord[];
  mode: "entries" | "results";
}

function toFixedAsciiPreserveAlign(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\r\n\t]/g, " ")
    .replace(/[^\x20-\x7e]/g, "");
}

function makeHy3Record(type: string, fields: [number, number, string][]): string {
  const buf = Array<string>(128).fill(" ");
  buf[0] = type[0] ?? " ";
  buf[1] = type[1] ?? " ";
  for (const [start, width, rawVal] of fields) {
    const val = toFixedAsciiPreserveAlign(rawVal).slice(0, width).padEnd(width, " ");
    for (let i = 0; i < width; i++) {
      buf[start - 1 + i] = val[i] ?? " ";
    }
  }
  const data128 = buf.join("");
  return data128 + computeHy3Checksum(data128);
}

/**
 * Construye archivo .HY3 completo (130 chars + CRLF + checksum de 2 dígitos)
 * Soportando inscripciones (E1), resultados (E2), parciales (G1), DQ y relevos (F1/F2/F3).
 */
export function buildCompleteHy3Text(input: Hy3ExportBundleInput): string {
  const lines: string[] = [];
  const courseChar = input.meet.course === "SCM" ? "S" : input.meet.course === "SCY" ? "Y" : "L";
  const strokeLetter = (stroke: number) => "ABCDE"[stroke - 1] ?? "A";
  const courseCode = (c: HyTekCourse) => (c === "SCM" ? "S" : c === "SCY" ? "Y" : "L");

  lines.push(
    makeHy3Record("A1", [
      [3, 2, "01"],
      [5, 30, "Swim Lane Coach"],
      [35, 10, "2.0"],
      [45, 8, formatIsoToMmDdYyyy(new Date().toISOString().slice(0, 10))],
    ])
  );

  lines.push(
    makeHy3Record("B1", [
      [3, 45, input.meet.name],
      [48, 45, input.meet.location ?? ""],
      [93, 8, formatIsoToMmDdYyyy(input.meet.startDate)],
      [101, 8, formatIsoToMmDdYyyy(input.meet.endDate ?? input.meet.startDate)],
      [109, 8, formatIsoToMmDdYyyy(input.meet.ageUpDate ?? `${input.meet.startDate.slice(0, 4)}-12-31`)],
    ])
  );

  lines.push(makeHy3Record("B2", [[99, 1, courseChar]]));

  let athleteSeq = 0;
  for (const team of input.teams) {
    const teamCode = sanitizeHyTekAscii(team.code, { uppercase: true }).replace(/[^A-Z0-9]/g, "").slice(0, 5) || "UN";
    lines.push(
      makeHy3Record("C1", [
        [3, 5, teamCode],
        [8, 30, team.name],
        [38, 16, team.shortName ?? teamCode],
      ])
    );

    const teamAthletes = input.athletes.filter(
      (a) => sanitizeHyTekAscii(a.teamCode, { uppercase: true }).replace(/[^A-Z0-9]/g, "").slice(0, 5) === teamCode
    );
    const idMap = new Map<string, string>();

    for (const athlete of teamAthletes) {
      athleteSeq += 1;
      const numericId = String(athleteSeq).padStart(5, " ");
      idMap.set(athlete.id, numericId);

      lines.push(
        makeHy3Record("D1", [
          [3, 1, athlete.gender === "F" ? "F" : "M"],
          [4, 5, numericId],
          [9, 20, sanitizeHyTekAscii(athlete.lastName, { stripCommas: true, maxLength: 20 })],
          [29, 20, sanitizeHyTekAscii(athlete.firstName, { stripCommas: true, maxLength: 20 })],
          [49, 1, sanitizeHyTekAscii(athlete.middleInitial ?? "", { uppercase: true, maxLength: 1 })],
          [50, 20, sanitizeHyTekAscii(athlete.preferredName ?? "", { stripCommas: true, maxLength: 20 })],
          [70, 14, sanitizeHyTekAscii(athlete.federationId ?? "", { uppercase: true }).replace(/[^A-Z0-9]/g, "").slice(0, 14)],
          [89, 8, formatIsoToMmDdYyyy(athlete.birthDate)],
          [98, 1, athlete.attachedStatus === "U" ? "U" : "A"],
          [102, 2, sanitizeHyTekAscii(athlete.lscCode ?? "LA", { uppercase: true }).slice(0, 2) || "LA"],
          [104, 3, sanitizeHyTekAscii(athlete.countryCode ?? "VEN", { uppercase: true }).slice(0, 3) || "VEN"],
        ])
      );

      const athEntries = input.entries.filter((e) => e.athleteId === athlete.id);
      for (const e of athEntries) {
        lines.push(
          makeHy3Record("E1", [
            [3, 1, athlete.gender === "F" ? "F" : "M"],
            [4, 5, numericId],
            [14, 1, e.gender === "F" ? "F" : e.gender === "M" ? "M" : athlete.gender],
            [16, 6, String(e.distance).padStart(6, " ")],
            [22, 1, strokeLetter(e.stroke)],
            [23, 3, String(e.minAge ?? 0).padStart(3, " ")],
            [26, 3, String(e.maxAge ?? 99).padStart(3, " ")],
            [39, 4, e.eventNumber],
            [43, 8, e.seedTimeMs != null ? formatMsToHyTekTime(e.seedTimeMs).padStart(8, " ") : "NT".padStart(8, " ")],
            [51, 1, courseCode(e.course)],
          ])
        );

        if (input.mode === "results") {
          const finalStr =
            e.status === "DQ"
              ? "DQ"
              : e.status === "NS"
                ? "NS"
                : e.status === "SCR"
                  ? "SCR"
                  : e.finalTimeMs != null
                    ? formatMsToHyTekTime(e.finalTimeMs)
                    : "NS";
          lines.push(
            makeHy3Record("E2", [
              [3, 1, e.round || "F"],
              [4, 8, finalStr.padStart(8, " ")],
              [12, 1, courseCode(e.course)],
              [13, 3, e.status === "DQ" ? "DQ" : ""],
              [30, 4, e.place != null ? String(e.place).padStart(4, " ") : ""],
            ])
          );

          const step = e.course === "LCM" ? 50 : 25;
          for (let sIdx = 0; sIdx < e.splits.length; sIdx += 10) {
            const batch = e.splits.slice(sIdx, sIdx + 10);
            const splitFields: [number, number, string][] = batch.map((sp, j) => {
              const lapNum = Math.max(1, Math.round(sp.distance / step));
              const t = formatMsToHyTekTime(sp.cumulativeMs);
              return [3 + j * 11, 11, `${String(lapNum).padStart(3, " ")}${t.padStart(8, " ")}`];
            });
            lines.push(makeHy3Record("G1", splitFields));
          }
        }
      }
    }

    const teamRelays = (input.relays ?? []).filter(
      (r) => sanitizeHyTekAscii(r.teamCode, { uppercase: true }).replace(/[^A-Z0-9]/g, "").slice(0, 5) === teamCode
    );
    for (const relay of teamRelays) {
      lines.push(
        makeHy3Record("F1", [
          [3, 5, teamCode],
          [8, 1, relay.relayLetter.slice(0, 1).toUpperCase() || "A"],
          [13, 1, relay.gender],
          [16, 6, String(relay.distance).padStart(6, " ")],
          [22, 1, relay.stroke === 7 ? "E" : "A"],
          [23, 3, String(relay.minAge ?? 0).padStart(3, " ")],
          [26, 3, String(relay.maxAge ?? 99).padStart(3, " ")],
          [39, 4, relay.eventNumber],
          [43, 8, relay.seedTimeMs != null ? formatMsToHyTekTime(relay.seedTimeMs).padStart(8, " ") : "NT".padStart(8, " ")],
          [51, 1, courseCode(relay.course)],
        ])
      );

      if (input.mode === "results") {
        const relayFinal =
          relay.status === "DQ"
            ? "DQ"
            : relay.finalTimeMs != null
              ? formatMsToHyTekTime(relay.finalTimeMs)
              : "NS";
        lines.push(
          makeHy3Record("F2", [
            [3, 1, relay.round || "F"],
            [4, 8, relayFinal.padStart(8, " ")],
            [12, 1, courseCode(relay.course)],
            [13, 3, relay.status === "DQ" ? "DQ" : ""],
            [30, 4, relay.place != null ? String(relay.place).padStart(4, " ") : ""],
          ])
        );
      }

      if (relay.legs.length > 0) {
        const legFields: [number, number, string][] = relay.legs.slice(0, 4).map((leg, j) => {
          const idToken = (idMap.get(leg.athleteId) ?? leg.athleteId).slice(0, 5).padStart(5, " ");
          const legLabel = sanitizeHyTekAscii(`${leg.lastName},${leg.firstName}`, { maxLength: 19 }).padEnd(20, " ");
          return [3 + j * 26, 26, `${leg.gender}${idToken}${legLabel}`];
        });
        lines.push(makeHy3Record("F3", legFields));
      }

      if (input.mode === "results" && relay.splits.length > 0) {
        const step = relay.course === "LCM" ? 50 : 25;
        for (let sIdx = 0; sIdx < relay.splits.length; sIdx += 10) {
          const batch = relay.splits.slice(sIdx, sIdx + 10);
          lines.push(
            makeHy3Record(
              "G1",
              batch.map((sp, j) => {
                const lapNum = Math.max(1, Math.round(sp.distance / step));
                return [3 + j * 11, 11, `${String(lapNum).padStart(3, " ")}${formatMsToHyTekTime(sp.cumulativeMs).padStart(8, " ")}`];
              })
            )
          );
        }
      }
    }
  }

  return lines.join("\r\n") + "\r\n";
}
