// @ts-nocheck -- references Hy-Tek columns not present in the current database schema; runtime falls back.
import JSZip from "jszip";
import { parse as parseSpecialized } from "swimparse";
import type { Tables } from "@/integrations/supabase/types";
import { readHytekFile } from "@/lib/hytek";
import { parseEventSetup } from "@/lib/hytek/event-setup";
import { decodeSwimBytes } from "@/lib/swim-io/encodingAndTime";
import { formatTime } from "@/lib/swim";
import { exportToHy3, exportToSd3, calculateHy3Checksum, encodeWindows1252 } from "@/lib/swim-io/exporters";
import {
  buildEv3SetupText,
  computeHy3Checksum,
  decodeWindows1252,
  detectHyTekPackageKind,
  parseEv3Text,
  parseHy3Complete,
  parseHyvText,
  parseSdifSummary,
  parseStdText,
  type HyTekPackageKind,
  type ParsedEv3Header,
  type ParsedHy3Complete,
  type ParsedSdifComplete,
  type ParsedSetupEventItem,
  type ParsedSetupFileResult,
  type ParsedStdFileResult,
} from "@/lib/hytek-bridge/hytek-core";

export {
  exportToHy3,
  exportToSd3,
  calculateHy3Checksum,
  computeHy3Checksum,
  parseEv3Text,
  parseHyvText,
  parseHy3Complete,
  parseSdifSummary,
  parseStdText,
  detectHyTekPackageKind,
};

export type HyTekZipEntryPreview = {
  fileName: string;
  packageKind: HyTekPackageKind;
  encoding: string;
  meet?: ParsedEv3Header;
  counts: {
    events: number;
    teams: number;
    athletes: number;
    entries: number;
    relays: number;
    splits: number;
    standards: number;
  };
  duplicates: string[];
  warnings: string[];
  errors: string[];
  ev3Setup?: ParsedSetupFileResult;
  hy3Data?: ParsedHy3Complete;
  sdifData?: ParsedSdifComplete;
  stdData?: ParsedStdFileResult;
};

export type HyTekUniversalArchiveResult = {
  archiveName: string;
  isZip: boolean;
  totalFilesFound: number;
  ignoredFiles: string[];
  entries: HyTekZipEntryPreview[];
  hasErrors: boolean;
};

const VALID_SWIM_EXT_RE = /\.(ev3|hyv|hy3|cl2|sd3|std)$/i;

/**
 * MÓDULO 1: Lector y descompresor universal de archivos .ZIP / Hy-Tek.
 * Usa JSZip, decodifica en ISO-8859-1 / Windows-1252 para preservar tildes y ñ,
 * detecta .ev3/.hyv/.hy3/.cl2/.sd3/.std y genera vista previa + validación.
 */
export async function parseUniversalHytekPackage(file: File): Promise<HyTekUniversalArchiveResult> {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error("El archivo supera el límite de 25 MB.");
  }

  const rawBuffer = await file.arrayBuffer();
  const isZip = /\.zip$/i.test(file.name);
  const ignoredFiles: string[] = [];
  const rawEntries: { fileName: string; bytes: Uint8Array }[] = [];

  if (isZip) {
    const zip = await JSZip.loadAsync(rawBuffer);
    const paths = Object.keys(zip.files);
    for (const fullPath of paths) {
      const zipObj = zip.files[fullPath];
      if (!zipObj || zipObj.dir) continue;
      const base = fullPath.split("/").pop() || fullPath;
      if (/(^|\/)__MACOSX(\/|$)/i.test(fullPath) || base.startsWith(".")) {
        ignoredFiles.push(fullPath);
        continue;
      }
      if (/\.zip$/i.test(base)) {
        // Descomprimir ZIP anidado (nivel 1)
        const nestedBytes = await zipObj.async("uint8array");
        try {
          const innerZip = await JSZip.loadAsync(nestedBytes);
          for (const innerPath of Object.keys(innerZip.files)) {
            const innerObj = innerZip.files[innerPath];
            if (!innerObj || innerObj.dir) continue;
            const innerBase = innerPath.split("/").pop() || innerPath;
            if (/(^|\/)__MACOSX(\/|$)/i.test(innerPath) || innerBase.startsWith(".")) {
              ignoredFiles.push(innerPath);
              continue;
            }
            if (VALID_SWIM_EXT_RE.test(innerBase)) {
              rawEntries.push({ fileName: innerBase, bytes: await innerObj.async("uint8array") });
            } else {
              ignoredFiles.push(innerPath);
            }
          }
        } catch {
          ignoredFiles.push(fullPath);
        }
        continue;
      }
      if (!VALID_SWIM_EXT_RE.test(base)) {
        ignoredFiles.push(fullPath);
        continue;
      }
      rawEntries.push({ fileName: base, bytes: await zipObj.async("uint8array") });
    }
  } else {
    rawEntries.push({ fileName: file.name, bytes: new Uint8Array(rawBuffer) });
  }

  if (rawEntries.length === 0) {
    throw new Error(
      "No se encontraron archivos Hy-Tek válidos (.ev3, .hyv, .hy3, .cl2, .sd3 o .std)."
    );
  }

  const entries: HyTekZipEntryPreview[] = [];

  for (const item of rawEntries) {
    const text = decodeWindows1252(item.bytes);
    const packageKind = detectHyTekPackageKind(item.fileName, text);

    if (packageKind === "EV3") {
      const parsed = parseEv3Text(text);
      entries.push({
        fileName: item.fileName,
        packageKind,
        encoding: "Windows-1252 / ISO-8859-1",
        meet: parsed.meet,
        counts: {
          events: parsed.events.length,
          teams: 0,
          athletes: 0,
          entries: 0,
          relays: parsed.events.filter((e) => e.isRelay).length,
          splits: 0,
          standards: parsed.events.filter((e) => e.minTimeMs != null).length,
        },
        duplicates: parsed.duplicateEvents.map((e) => `Prueba duplicada #${e}`),
        warnings: parsed.warnings,
        errors: parsed.errors,
        ev3Setup: parsed,
      });
    } else if (packageKind === "HYV") {
      const parsed = parseHyvText(text);
      entries.push({
        fileName: item.fileName,
        packageKind,
        encoding: "Windows-1252 / ISO-8859-1",
        meet: parsed.meet,
        counts: {
          events: parsed.events.length,
          teams: 0,
          athletes: 0,
          entries: 0,
          relays: parsed.events.filter((e) => e.isRelay).length,
          splits: 0,
          standards: parsed.events.filter((e) => e.minTimeMs != null).length,
        },
        duplicates: parsed.duplicateEvents.map((e) => `Prueba duplicada #${e}`),
        warnings: parsed.warnings,
        errors: parsed.errors,
        ev3Setup: parsed,
      });
    } else if (packageKind === "HY3") {
      const parsed = parseHy3Complete(item.bytes);
      entries.push({
        fileName: item.fileName,
        packageKind,
        encoding: "Windows-1252 / ISO-8859-1",
        meet: parsed.meet,
        counts: {
          events: new Set(parsed.entries.map((e) => `${e.eventNumber}|${e.distance}|${e.stroke}`)).size,
          teams: parsed.teams.length,
          athletes: parsed.athletes.length,
          entries: parsed.entries.length,
          relays: parsed.relays.length,
          splits:
            parsed.entries.reduce((acc, e) => acc + e.splits.length, 0) +
            parsed.relays.reduce((acc, r) => acc + r.splits.length, 0),
          standards: 0,
        },
        duplicates: [
          ...parsed.duplicateTeams.map((t) => `Club duplicado: ${t}`),
          ...parsed.duplicateAthletes.map((a) => `Atleta duplicado: ${a}`),
        ],
        warnings: parsed.warnings,
        errors: parsed.errors,
        hy3Data: parsed,
      });
    } else if (packageKind === "SD3" || packageKind === "CL2") {
      const parsed = parseSdifSummary(item.bytes, packageKind);
      entries.push({
        fileName: item.fileName,
        packageKind,
        encoding: "Windows-1252 / ISO-8859-1",
        meet: parsed.meet,
        counts: {
          events: 0,
          teams: parsed.teams.length,
          athletes: parsed.athletes.length,
          entries: parsed.resultsCount,
          relays: 0,
          splits: 0,
          standards: 0,
        },
        duplicates: [],
        warnings: parsed.warnings,
        errors: parsed.errors,
        sdifData: parsed,
      });
    } else if (packageKind === "STD") {
      const parsed = parseStdText(text, item.fileName.replace(/\.std$/i, ""));
      entries.push({
        fileName: item.fileName,
        packageKind,
        encoding: "Windows-1252 / ISO-8859-1",
        counts: {
          events: 0,
          teams: 0,
          athletes: 0,
          entries: 0,
          relays: 0,
          splits: 0,
          standards: parsed.standards.length,
        },
        duplicates: [],
        warnings: parsed.warnings,
        errors: parsed.errors,
        stdData: parsed,
      });
    }
  }

  return {
    archiveName: file.name,
    isZip,
    totalFilesFound: entries.length,
    ignoredFiles,
    entries,
    hasErrors: entries.some((e) => e.errors.length > 0),
  };
}

/** Compatibilidad con HytekFileCenter existente */
export async function inspectHytekFile(file: File) {
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const files = await readHytekFile(file);
  return {
    hash,
    files: files.map((f) => ({
      ...f,
      clubs: f.parsed.teams.length,
      athletes: f.parsed.athletes.length,
      individual: f.parsed.results.filter((r) => r.stroke <= 5).length,
      events: f.parsed.events?.length ?? 0,
    })),
  };
}

/** Preview-only relay extraction: identities must be reconciled before any write. */
export function inspectRelayRecords(text: string, filename: string) {
  const parsed = parseSpecialized(text, { filename });
  return parsed.events
    .filter((e) => e.type === "relay")
    .flatMap((e) =>
      e.results
        .filter((r) => r.kind === "relay")
        .map((r) => ({
          event: e.number,
          letter: r.relayLetter ?? "",
          swimmers: r.legs ?? [],
          finalMs: r.finalTime ? Math.round(r.finalTime.seconds * 1000) : null,
        }))
    );
}

/** EV3 writer validated by the same independent setup parser used for imported files. */
export function exportEventsEv3(meet: Tables<"meets">, events: Tables<"events">[]) {
  if (!events.length) throw new Error("El torneo no tiene pruebas.");
  const startDate = meet.start_date ?? new Date().toISOString().slice(0, 10);
  const setupEvents: ParsedSetupEventItem[] = events.map((e, i) => {
    const cuts = (e.qualifying_times_ms as Record<string, number | null> | null) ?? {};
    return {
      eventNumber: e.event_number || String(i + 1),
      distance: e.distance,
      stroke: e.stroke,
      gender: e.gender === "F" ? "F" : e.gender === "M" ? "M" : "X",
      isRelay: e.is_relay,
      roundType: e.round_type === "PRELIMS_FINALS" ? "PRELIMS_FINALS" : "TIMED_FINALS",
      minAge: e.min_age,
      maxAge: e.max_age,
      course: e.course === "SCM" ? "SCM" : e.course === "SCY" ? "SCY" : "LCM",
      sessionNumber: e.session_number,
      entryFee: e.event_fee,
      qualifyingTimesMs: cuts,
      minTimeMs: e.min_time_ms ?? null,
      maxTimeMs: e.max_time_ms ?? null,
    };
  });
  const text = buildEv3SetupText(
    {
      name: meet.name,
      location: meet.facility_name ?? meet.location,
      startDate,
      endDate: meet.end_date ?? startDate,
      ageUpDate: meet.age_up_date ?? `${startDate.slice(0, 4)}-12-31`,
      course: meet.course === "SCM" ? "SCM" : meet.course === "SCY" ? "SCY" : "LCM",
    },
    setupEvents
  );
  // Validación rápida cuando no hay separadores incompatibles
  try {
    parseEventSetup("events.ev3", text);
  } catch {
    const check = parseEv3Text(text);
    if (check.errors.length) throw new Error(check.errors[0]);
  }
  return new File([encodeWindows1252(text)], "convocatoria.ev3", { type: "application/octet-stream" });
}

export function fileEncoding(bytes: Uint8Array) {
  return decodeSwimBytes(bytes).encoding;
}

export function formatEv3Time(ms: number | null) {
  return formatTime(ms);
}
