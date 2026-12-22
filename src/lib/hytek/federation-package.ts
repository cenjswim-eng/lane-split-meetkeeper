/**
 * Paquete .zip para la federación (nómina o inscripciones) y su revisión previa.
 * Un solo .hy3 en la raíz del .zip, con el mismo nombre base y sin archivos extra.
 */
import { sanitizeHyTekText, validateHyTekExport } from "./export-preflight";
import { packageHyTekZip } from "./export-zip";

export type FederationKind = "Roster" | "Entries";

export type FederationAthlete = {
  first_name?: string | null;
  last_name?: string | null;
  gender?: string | null;
  birth_date?: string | null;
};

export type FederationPreflight = {
  kind: FederationKind;
  athletes: number;
  individualEntries: number;
  relays: number;
  lines: number;
  ready: boolean;
  /** Lista exacta de lo que hay que corregir antes de descargar. */
  problems: string[];
};

const isRealDate = (value: string | null | undefined): boolean => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

/** Código de equipo Hy-Tek: de 1 a 5 letras o números, sin espacios. */
export function isValidTeamCode(code: string | null | undefined): boolean {
  return /^[A-Z0-9]{1,5}$/.test(String(code ?? "").trim().toUpperCase());
}

/** Nombre base sin espacios ni tildes: `Entries_JSWIM_20270115`. */
export function federationFileBase(kind: FederationKind, teamCode: string, isoDate?: string | null): string {
  const code = sanitizeHyTekText(teamCode).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "CLUB";
  const day = isRealDate(isoDate) ? String(isoDate) : new Date().toISOString().slice(0, 10);
  return `${kind}_${code}_${day.replace(/-/g, "")}`;
}

function toLatin1(content: string | Uint8Array): string {
  if (typeof content === "string") return content;
  let text = "";
  for (let i = 0; i < content.length; i += 8192) text += String.fromCharCode(...content.subarray(i, i + 8192));
  return text;
}

/** Qué le falta a cada atleta para Hy-Tek, con su nombre. */
export function federationAthleteProblems(athletes: FederationAthlete[]): string[] {
  const problems: string[] = [];
  athletes.forEach((a, i) => {
    const last = (a.last_name ?? "").trim();
    const first = (a.first_name ?? "").trim();
    const missing: string[] = [];
    if (!last) missing.push("apellido");
    if (!first) missing.push("nombre");
    const gender = (a.gender ?? "").toUpperCase();
    if (gender !== "M" && gender !== "F") missing.push("sexo (M o F)");
    if (!isRealDate(a.birth_date)) missing.push("fecha de nacimiento válida");
    if (!missing.length) return;
    const label = last || first ? [last, first].filter(Boolean).join(", ") : `Atleta n.º ${i + 1}`;
    problems.push(`${label}: falta ${missing.join(", ")}.`);
  });
  return problems;
}

/**
 * Revisión previa al envío: bloquea si el club no tiene código válido, si a algún
 * atleta le falta apellido, nombre, sexo o nacimiento, o si el .hy3 tiene líneas
 * que no miden 130, checksum inválido, "undefined" / "null" / "NaN" o caracteres no ASCII.
 */
export function federationPreflight(input: {
  kind: FederationKind;
  teamCode: string | null | undefined;
  teamName?: string | null;
  athletes: FederationAthlete[];
  hy3?: string | Uint8Array | null;
  /** Motivo por el que no se pudo generar el archivo, si lo hubo. */
  generationError?: string | null;
  /** Inscripciones elegidas, para el resumen cuando no hay archivo. */
  fallbackEntries?: number;
}): FederationPreflight {
  const problems: string[] = [];
  if (!isValidTeamCode(input.teamCode)) {
    problems.push("Club: el código debe tener de 1 a 5 letras o números, sin espacios (ej. JSWIM).");
  }
  if (input.teamName !== undefined && !String(input.teamName ?? "").trim()) {
    problems.push("Club: falta el nombre del club.");
  }
  if (!input.athletes.length) problems.push("No hay atletas incluidos.");
  problems.push(...federationAthleteProblems(input.athletes));

  let athletes = input.athletes.length;
  let individualEntries = input.fallbackEntries ?? 0;
  let relays = 0;
  let lines = 0;

  if (input.hy3) {
    const check = validateHyTekExport(input.hy3, "hy3");
    lines = check.lines;
    for (const issue of check.errors) {
      problems.push(issue.line > 0 ? `Archivo, línea ${issue.line}: ${issue.reason}` : `Archivo: ${issue.reason}`);
    }
    const records = toLatin1(input.hy3).split("\r\n");
    athletes = records.filter((l) => l.startsWith("D1")).length;
    individualEntries = records.filter((l) => l.startsWith("E1")).length;
    relays = records.filter((l) => l.startsWith("F1")).length;
    if (input.kind === "Entries" && individualEntries + relays === 0) {
      problems.push("No hay inscripciones en el archivo.");
    }
  } else if (!problems.length || input.generationError) {
    problems.push(input.generationError || "No se pudo generar el archivo .hy3.");
  }

  const unique = [...new Set(problems)];
  return { kind: input.kind, athletes, individualEntries, relays, lines, ready: unique.length === 0, problems: unique };
}

/** Crea `Kind_CODE_YYYYMMDD.zip` con `Kind_CODE_YYYYMMDD.hy3` en la raíz (DEFLATE, application/zip). */
export async function packageFederationZip(
  kind: FederationKind,
  teamCode: string,
  isoDate: string | null | undefined,
  hy3: string | Uint8Array,
): Promise<File> {
  const base = federationFileBase(kind, teamCode, isoDate);
  const data = typeof hy3 === "string" ? Uint8Array.from(hy3, (c) => c.charCodeAt(0) & 0xff) : hy3;
  return packageHyTekZip(`${base}.zip`, [{ name: `${base}.hy3`, data }]);
}
