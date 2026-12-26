/**
 * [FASE 3] Empaquetador .ZIP con nomenclatura oficial de Hy-Tek Meet Manager:
 * `{TEAM_CODE}-Entries-{MEET_NAME}-{DATE}.zip`
 */

import { assertHyTekExport } from "./export-preflight";
import { packageHyTekZip } from "./export-zip";
import {
  generateHy3File,
  generateHy3FromSchema0050,
  validateHy3ExportInput,
  validateHy3GeneratedOutput,
  type Athlete,
  type EntryRecord,
  type Hytek0050EntryRow,
  type Hytek0050EventRow,
  type Hytek0050MeetRow,
  type Hytek0050RelayRow,
  type Hytek0050RelaySwimmerRow,
  type MeetConfig,
} from "./hy3Generator";

function sanitizeZipToken(raw: string, fallback: string, maxLen: number): string {
  const clean = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, maxLen);
  return clean || fallback;
}

const CP1252_DEC = new TextDecoder("windows-1252");
const CP1252_MAP = (() => {
  const m = new Map<string, number>();
  for (let i = 0; i < 256; i++) {
    m.set(CP1252_DEC.decode(new Uint8Array([i])), i);
  }
  return m;
})();

function encodeWindows1252(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    out[i] = CP1252_MAP.get(ch) ?? (ch.charCodeAt(0) <= 0x7f ? ch.charCodeAt(0) : 0x20);
  }
  return out;
}

/**
 * Nomenclatura oficial: `{TEAM_CODE}-Entries-{MEET_NAME}-{DATE}.zip`
 */
export function buildOfficialHyTekZipFilename(
  teamCode: string,
  meetName: string,
  isoDate?: string | null
): string {
  const team = sanitizeZipToken(teamCode.toUpperCase(), "CLUB", 5);
  const meet = sanitizeZipToken(meetName, "Meet", 32);
  const dateToken = (isoDate || new Date().toISOString().slice(0, 10))
    .replace(/[^0-9]/g, "")
    .slice(0, 8) || "20260101";
  return `${team}-Entries-${meet}-${dateToken}.zip`;
}

/** Nomenclatura estandarizada solicitada: `Inscripciones_[CodigoClub]_[Fecha].zip` */
export function buildInscripcionesZipFilename(
  teamCode: string,
  isoDate?: string | null
): string {
  const team = sanitizeZipToken(teamCode.toUpperCase(), "CLUB", 5);
  const dateToken = (isoDate || new Date().toISOString().slice(0, 10))
    .replace(/[^0-9]/g, "")
    .slice(0, 8) || "20260101";
  return `Inscripciones_${team}_${dateToken}.zip`;
}

/**
 * Empaqueta un archivo `.hy3` en la raíz del `.zip` usando Windows-1252 (sin subcarpetas).
 */
export async function packageHy3AsOfficialZip(params: {
  hy3Content: string;
  teamCode: string;
  meetName: string;
  meetDate?: string | null;
}): Promise<{ zipFile: File; hy3Filename: string; zipFilename: string }> {
  const team = sanitizeZipToken(params.teamCode.toUpperCase(), "CLUB", 5);
  const hy3Filename = `${team}-Entries.hy3`;
  const zipFilename = buildOfficialHyTekZipFilename(team, params.meetName, params.meetDate);

  // Validación previa: si una sola línea falla, no se crea el .zip.
  assertHyTekExport(params.hy3Content, hy3Filename, "hy3");
  const zipFile = await packageHyTekZip(zipFilename, [
    { name: hy3Filename, data: encodeWindows1252(params.hy3Content) },
  ]);

  return {
    zipFile,
    hy3Filename,
    zipFilename,
  };
}

/**
 * Genera el `.hy3` completo desde `MeetConfig` + `EntryRecord[]` y lo descarga/retorna en `.zip`.
 */
export async function exportMeetEntriesToHyTekZip(
  meet: MeetConfig,
  entries: EntryRecord[]
): Promise<{ zipFile: File; hy3Content: string; hy3Filename: string; zipFilename: string }> {
  const preCheck = validateHy3ExportInput(meet, entries);
  if (!preCheck.valid) {
    const first = preCheck.blockingIssues[0];
    throw new Error(
      first
        ? `${preCheck.summaryMessage} (${first.athleteName}: falta ${first.missingFields.join(", ")})`
        : preCheck.summaryMessage
    );
  }
  const hy3Content = generateHy3File(meet, entries);
  const packed = await packageHy3AsOfficialZip({
    hy3Content,
    teamCode: meet.teamCode,
    meetName: meet.name,
    meetDate: meet.startDate,
  });
  return { ...packed, hy3Content };
}

/**
 * Exportación blindada con nombre `Inscripciones_[CodigoClub]_[Fecha].zip`:
 * valida campos obligatorios, codifica en Windows-1252 puro (sin BOM), CRLF, 130 chars + checksum.
 */
export async function exportShieldedEntriesHy3Zip(
  meet: MeetConfig,
  entries: EntryRecord[]
): Promise<{ zipFile: File; hy3Content: string; hy3Filename: string; zipFilename: string }> {
  const preCheck = validateHy3ExportInput(meet, entries);
  if (!preCheck.valid) {
    const first = preCheck.blockingIssues[0];
    throw new Error(
      first
        ? `${preCheck.summaryMessage} (${first.athleteName}: falta ${first.missingFields.join(", ")})`
        : preCheck.summaryMessage
    );
  }
  const hy3Content = generateHy3File(meet, entries);
  const outputCheck = validateHy3GeneratedOutput(hy3Content);
  if (!outputCheck.valid) {
    throw new Error(`Validación HY3 fallida: ${outputCheck.errors[0]}`);
  }
  const team = sanitizeZipToken(meet.teamCode.toUpperCase(), "CLUB", 5);
  const hy3Filename = `Inscripciones_${team}.hy3`;
  const zipFilename = buildInscripcionesZipFilename(team, meet.startDate);
  assertHyTekExport(hy3Content, hy3Filename, "hy3");
  const zipFile = await packageHyTekZip(zipFilename, [
    { name: hy3Filename, data: encodeWindows1252(hy3Content) },
  ]);
  return { zipFile, hy3Content, hy3Filename, zipFilename };
}

/**
 * Genera `.hy3` + `.zip` directamente desde los registros de las tablas Fase 1 (`hytek.*`).
 */
export async function exportModuleEntriesToHyTekZip(params: {
  meet: Hytek0050MeetRow;
  teamCode: string;
  teamName: string;
  events: Hytek0050EventRow[];
  entries: Hytek0050EntryRow[];
  athletesById: Map<string, Athlete> | Record<string, Athlete>;
  relays?: Hytek0050RelayRow[];
  relaySwimmers?: Hytek0050RelaySwimmerRow[];
}): Promise<{ zipFile: File; hy3Content: string; hy3Filename: string; zipFilename: string }> {
  const hy3Content = generateHy3FromSchema0050(params);
  const packed = await packageHy3AsOfficialZip({
    hy3Content,
    teamCode: params.teamCode,
    meetName: params.meet.name,
    meetDate: params.meet.start_date,
  });
  return { ...packed, hy3Content };
}
