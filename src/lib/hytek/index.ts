import JSZip from "jszip";
import { parseHy3 } from "./hy3";
import { parseSdif } from "./sdif";
import type { ParsedFile } from "./types";
import { parseEventSetup } from "./event-setup";
import { extractAllSwimFilesFromZip, MAX_HYTEK_UPLOAD_BYTES } from "../swim-io/encodingAndTime";

export { HyTekSDIFHandler, type SDIFTeamData, type SDIFEntryData, type SDIFParsedResult } from "./hytek-sdif-handler";
export { SwimmerIdentityResolver, type DBSwimmer, type ParsedMeetEntry, type ProcessedMeetResults } from "../hytek-bridge/swimmer-identity-resolver";
export {
  generateHy3File,
  generateHy3FromSchema0050,
  appendHy3Checksum,
  calculateAgeUp,
  type Athlete as Hy3GeneratorAthlete,
  type MeetConfig as Hy3GeneratorMeetConfig,
  type EntryRecord as Hy3GeneratorEntryRecord,
  type Hytek0050MeetRow,
  type Hytek0050EventRow,
  type Hytek0050EntryRow,
  type Hytek0050RelayRow,
  type Hytek0050RelaySwimmerRow,
} from "./hy3Generator";
export {
  resolveAutoSeedTime,
  validateIndividualEntry,
  validateRelayEntry,
  validateEntryBeforeSave,
  evaluateEventsForAthlete,
  validateRelayBeforeSave,
  calculateExactAgeAtDate,
  findBestHistoricalSeedTime,
  parseSeedTimeInput,
  formatSeedTimeDisplay,
  normalizeCourseChar,
  normalizeStrokeChar,
  checkQualifyingStandard,
  getAthleteEntryCounts,
} from "./entryValidator";
export {
  HYTEK_ROSTER_LIMITS,
  normalizeHy3Text,
  normalizeTeamCodeHy3,
  normalizeFederationIdHy3,
  normalizeTeamInput,
  normalizeAthleteInput,
  checkDuplicateAthlete,
  transferAthlete,
  transferAthleteInDb,
  calculateRosterCategory,
} from "./rosterService";
export type { ParsedFile } from "./types";

/** Fixed-width Hy-Tek (.hy3) and SDIF (.sd3, .cl2) records require Windows-1252 decoding (stripping optional BOM) to guarantee 1 byte per char without shifting columns on accents and Ñ. */
export function decodeHytek(bytes: Uint8Array): string {
  let clean = bytes;
  if (clean.length >= 3 && clean[0] === 0xef && clean[1] === 0xbb && clean[2] === 0xbf) {
    clean = clean.subarray(3);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(clean);
  } catch {
    try {
      return new TextDecoder("windows-1252").decode(clean);
    } catch {
      return new TextDecoder("iso-8859-1").decode(clean);
    }
  }
}

export async function readSwimFileText(file: File): Promise<string> {
  return decodeHytek(new Uint8Array(await file.arrayBuffer()));
}

export function validateHytekRawText(name: string, text: string): void {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error(`El archivo "${name}" está vacío y no contiene datos para importar.`);
  }
  const lower = name.toLowerCase();
  if (/\.(ev3|hyv)$/.test(lower)) return;

  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim().length > 0);
  const firstCode = (lines[0] ?? "").slice(0, 2);
  const isHy3 = lower.endsWith(".hy3") || (firstCode === "A1" && !/\.(cl2|sd3)$/.test(lower));
  const isSdif = lower.endsWith(".cl2") || lower.endsWith(".sd3") || firstCode === "A0";

  if (!isHy3 && !isSdif) {
    throw new Error(
      `El archivo "${name}" no contiene encabezados Hy-Tek válidos (A1 para .hy3 o A0 para .sd3/.cl2).`
    );
  }

  const validCodes = isHy3
    ? new Set(["A1", "B1", "B2", "C1", "C2", "C3", "D1", "E1", "E2", "F1", "F2", "F3", "G1", "Z0"])
    : new Set(["A0", "B1", "B2", "C1", "C2", "D0", "D3", "E0", "F0", "G0", "Z0"]);

  const recognizedCount = lines.filter((l) => validCodes.has(l.slice(0, 2))).length;
  if (recognizedCount === 0) {
    throw new Error(
      `El archivo "${name}" está corrupto o no tiene registros estructurales válidos (${isHy3 ? "A1, B1, C1, D1, E1, E2" : "A0, B1, C1, D0"}).`
    );
  }

  if (isHy3 && !lines.some((l) => /^(D1|E1|E2)/.test(l))) {
    throw new Error(
      `El archivo "${name}" no contiene registros de atletas ni pruebas (D1, E1 o E2).`
    );
  }
}

export function detectAndParse(name: string, text: string): ParsedFile | null {
  const lower = name.toLowerCase();
  if (/\.(ev3|hyv)$/.test(lower)) return parseEventSetup(name, text);
  validateHytekRawText(name, text);
  const first = text.trimStart().slice(0, 2);
  if (lower.endsWith(".hy3") || (first === "A1" && !lower.match(/\.(cl2|sd3)$/))) return parseHy3(text);
  if (lower.endsWith(".cl2") || lower.endsWith(".sd3") || first === "A0") return parseSdif(text);
  return null;
}

/** Accepts result/entry files and EV3/HYV setups, directly or inside ZIPs (including nested ZIPs). */
export async function readHytekFile(file: File): Promise<{ name: string; parsed: ParsedFile }[]> {
  if (!/\.(hy3|sd3|cl2|ev3|hyv|zip)$/i.test(file.name)) {
    throw new Error(`Tipo de archivo no permitido ("${file.name}"). Solo se admiten .ZIP, .HY3, .SD3, .CL2, .EV3 o .HYV.`);
  }
  if (file.size === 0) throw new Error(`El archivo "${file.name}" está vacío (0 bytes).`);
  if (file.size > MAX_HYTEK_UPLOAD_BYTES) {
    throw new Error("El archivo supera el límite máximo permitido de 10 MB.");
  }
  const out: { name: string; parsed: ParsedFile }[] = [];

  if (file.name.toLowerCase().endsWith(".zip")) {
    const buffer = await file.arrayBuffer();
    const extracted = extractAllSwimFilesFromZip(new Uint8Array(buffer));
    if (!extracted.length) throw new Error("El ZIP no contiene archivos HY3, CL2, SD3, EV3 o HYV reconocibles.");

    const parseErrors: string[] = [];
    for (const entry of extracted) {
      // MM exports the same setup twice; prefer the richer EV3 partner only.
      if (/\.hyv$/i.test(entry.fileName) && extracted.some(e => e.fileName.toLowerCase() === entry.fileName.replace(/\.hyv$/i, ".ev3").toLowerCase())) continue;
      const text = decodeHytek(entry.bytes);
      try {
        const parsed = detectAndParse(entry.fileName, text);
        if (parsed) out.push({ name: entry.fileName, parsed });
      } catch (err) {
        parseErrors.push(err instanceof Error ? err.message : `Error en ${entry.fileName}`);
      }
    }
    if (!out.length && parseErrors.length > 0) {
      throw new Error(parseErrors[0]!);
    }
  } else {
    const text = await readSwimFileText(file);
    const parsed = detectAndParse(file.name, text);
    if (parsed) out.push({ name: file.name, parsed });
  }

  if (!out.length && /\.zip$/i.test(file.name)) throw new Error("El ZIP no contiene archivos HY3, CL2, SD3, EV3 o HYV reconocibles.");
  return out;
}
