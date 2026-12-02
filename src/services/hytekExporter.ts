import JSZip from "jszip";
import {
  buildCompleteHy3Text,
  buildEv3SetupText,
  buildHyvSetupText,
  buildMeetEntriesZipFilename,
  computeHy3Checksum,
  encodeWindows1252Bytes,
  sanitizeHyTekAscii,
  type Hy3ExportBundleInput,
  type HyTekCourse,
  type ParsedSetupEventItem,
} from "@/lib/hytek-bridge/hytek-core";
import { entriesPdf, resultsPdf, type ReportRow } from "@/lib/reports";
import { seedingPdf, type ProgramEvent, type SeedingReport } from "@/lib/seeding-reports";
import type { ReportBrand } from "@/lib/report-brand";
import {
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
} from "@/lib/hytek/hy3Generator";

export {
  buildEv3SetupText,
  buildHyvSetupText,
  buildCompleteHy3Text,
  buildMeetEntriesZipFilename,
  computeHy3Checksum,
  generateHy3File,
  generateHy3FromSchema0050,
  appendHy3Checksum,
  calculateAgeUp,
};

async function createZipArchiveFile(
  zipFilename: string,
  entries: { name: string; data: Uint8Array }[]
): Promise<File> {
  const zip = new JSZip();
  for (const entry of entries) {
    const bareName = entry.name.split(/[\\/]/).pop() || entry.name;
    zip.file(bareName, entry.data, { date: new Date() });
  }
  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  return new File([blob], zipFilename, { type: "application/zip" });
}

/**
 * MÓDULO 4.1: Exportar Plantilla de Eventos (Events for TM)
 * Genera un .zip con .ev3 y .hyv en la raíz listo para Hy-Tek Team Manager.
 */
export async function exportEventsForTmZip(
  meet: {
    name: string;
    location?: string | null;
    startDate: string;
    endDate?: string | null;
    ageUpDate?: string | null;
    course: HyTekCourse;
  },
  events: ParsedSetupEventItem[],
  options: { includeHyv?: boolean; clubCode?: string } = { includeHyv: true }
): Promise<File> {
  if (!events.length) {
    throw new Error("Agrega al menos una prueba para exportar la plantilla de eventos.");
  }
  const ev3Text = buildEv3SetupText(meet, events);
  const files: { name: string; data: Uint8Array }[] = [
    { name: "MeetEvents.ev3", data: encodeWindows1252Bytes(ev3Text) },
  ];
  if (options.includeHyv !== false) {
    const hyvText = buildHyvSetupText(meet, events);
    files.push({ name: "MeetEvents.hyv", data: encodeWindows1252Bytes(hyvText) });
  }
  const zipName = buildMeetEntriesZipFilename(
    options.clubCode || "MM",
    meet.name,
    meet.startDate,
    "Events"
  );
  return createZipArchiveFile(zipName, files);
}

/**
 * MÓDULO 4.2: Exportar Inscripciones (Meet Entries)
 * Sigue la convención `SIGLA-Entries-NombreEvento-Fecha.zip` con .hy3 de 130 chars + checksum 2 dígitos.
 */
export async function exportMeetEntriesZip(
  clubCode: string,
  bundle: Omit<Hy3ExportBundleInput, "mode">
): Promise<{ zipFile: File; hy3Text: string; hy3Filename: string }> {
  const hy3Text = buildCompleteHy3Text({ ...bundle, mode: "entries" });
  const sig = sanitizeHyTekAscii(clubCode, { uppercase: true }).replace(/[^A-Z0-9]/g, "").slice(0, 5) || "CLUB";
  const hy3Filename = `${sig}-Entries.hy3`;
  const zipName = buildMeetEntriesZipFilename(sig, bundle.meet.name, bundle.meet.startDate, "Entries");
  const zipFile = await createZipArchiveFile(zipName, [
    { name: hy3Filename, data: encodeWindows1252Bytes(hy3Text) },
  ]);
  return { zipFile, hy3Text, hy3Filename };
}

/**
 * MÓDULO 4.2b: Exportador .ZIP usando `generateHy3File` / esquema `hytek.*` de la migración 0050.
 */
export async function exportSchema0050EntriesZip(params: {
  meet: Hytek0050MeetRow;
  teamCode: string;
  teamName: string;
  events: Hytek0050EventRow[];
  entries: Hytek0050EntryRow[];
  athletesById: Map<string, Hy3GeneratorAthlete> | Record<string, Hy3GeneratorAthlete>;
  relays?: Hytek0050RelayRow[];
  relaySwimmers?: Hytek0050RelaySwimmerRow[];
}): Promise<{ zipFile: File; hy3Text: string; hy3Filename: string }> {
  const hy3Text = generateHy3FromSchema0050(params);
  const sig = sanitizeHyTekAscii(params.teamCode, { uppercase: true }).replace(/[^A-Z0-9]/g, "").slice(0, 5) || "CLUB";
  const hy3Filename = `${sig}-Entries.hy3`;
  const zipName = buildMeetEntriesZipFilename(sig, params.meet.name, params.meet.start_date, "Entries");
  const zipFile = await createZipArchiveFile(zipName, [
    { name: hy3Filename, data: encodeWindows1252Bytes(hy3Text) },
  ]);
  return { zipFile, hy3Text, hy3Filename };
}

/**
 * MÓDULO 4.2c: Exportar .ZIP directamente desde `MeetConfig` + `EntryRecord[]` de `hy3Generator.ts`.
 */
export async function exportHy3GeneratorEntriesZip(
  meet: Hy3GeneratorMeetConfig,
  entries: Hy3GeneratorEntryRecord[]
): Promise<{ zipFile: File; hy3Text: string; hy3Filename: string }> {
  const hy3Text = generateHy3File(meet, entries);
  const sig = sanitizeHyTekAscii(meet.teamCode, { uppercase: true }).replace(/[^A-Z0-9]/g, "").slice(0, 5) || "CLUB";
  const hy3Filename = `${sig}-Entries.hy3`;
  const zipName = buildMeetEntriesZipFilename(sig, meet.name, meet.startDate, "Entries");
  const zipFile = await createZipArchiveFile(zipName, [
    { name: hy3Filename, data: encodeWindows1252Bytes(hy3Text) },
  ]);
  return { zipFile, hy3Text, hy3Filename };
}

/**
 * MÓDULO 4.3: Exportar Resultados Oficiales (Meet Results)
 * Genera .zip con archivo .hy3 incluyendo tiempos finales (E2), parciales (G1), DQ y relevos (F1/F2/F3).
 */
export async function exportMeetResultsZip(
  clubCode: string,
  bundle: Omit<Hy3ExportBundleInput, "mode">
): Promise<{ zipFile: File; hy3Text: string; hy3Filename: string }> {
  const hy3Text = buildCompleteHy3Text({ ...bundle, mode: "results" });
  const sig = sanitizeHyTekAscii(clubCode, { uppercase: true }).replace(/[^A-Z0-9]/g, "").slice(0, 5) || "MM";
  const hy3Filename = `${sig}-Results.hy3`;
  const zipName = buildMeetEntriesZipFilename(sig, bundle.meet.name, bundle.meet.startDate, "Results");
  const zipFile = await createZipArchiveFile(zipName, [
    { name: hy3Filename, data: encodeWindows1252Bytes(hy3Text) },
  ]);
  return { zipFile, hy3Text, hy3Filename };
}

/**
 * MÓDULO 4.4: Generación de Reportes PDF (Heat Sheets / Entry List por Club / Resultados Oficiales)
 */
export function buildHeatSheetsPdf(
  meetName: string,
  sessionNumber: number,
  events: ProgramEvent[],
  kind: SeedingReport = "program",
  lanes = 8,
  closed = false
): File {
  return seedingPdf(meetName, sessionNumber, events, kind, lanes, closed);
}

export function buildClubEntryListPdf(
  meetName: string,
  meta: string,
  rows: (ReportRow & { federationId?: string | null; birthDate?: string | null })[],
  brand?: ReportBrand
): File {
  return entriesPdf(meetName, meta, rows, brand);
}

export function buildOfficialResultsPdf(
  meetName: string,
  meta: string,
  rows: ReportRow[],
  brand?: ReportBrand
): File {
  return resultsPdf(meetName, meta, rows, brand);
}
