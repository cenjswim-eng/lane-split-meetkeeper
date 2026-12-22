/**
 * Copia en PDF del paquete .zip para la federación: el mismo contenido del .hy3
 * (nómina o inscripciones) en un documento legible. Se entrega junto al .zip,
 * nunca dentro: el .zip debe llevar un solo .hy3 en la raíz.
 */
import { jsPDF } from "jspdf";
import { finishReport, reportHeading, reportMetrics } from "../report-layout";
import { brandedTable, setProfessionalReportTheme, setReportTableBrand } from "../report-table-theme";
import { neutralBrand, type ReportBrand } from "../report-brand";
import { ageAtDec31 } from "../swim";
import type { FederationKind } from "./federation-package";

export type FederationPdfAthlete = {
  first_name?: string | null;
  last_name?: string | null;
  gender?: string | null;
  birth_date?: string | null;
  federation_id?: string | null;
};

export type FederationPdfEntry = FederationPdfAthlete & {
  eventNumber: number | string | null;
  eventName: string;
  /** Tiempo de inscripción ya formateado, o "NT". */
  seed: string;
};

export type FederationPdfInput = {
  kind: FederationKind;
  /** Nombre base compartido con el .zip, p. ej. `Roster_JSWIM_20270115`. */
  base: string;
  clubName: string;
  clubCode: string;
  athletes: readonly FederationPdfAthlete[];
  entries?: readonly FederationPdfEntry[];
  relays?: number;
  meetName?: string | null;
  meetDate?: string | null;
  course?: string | null;
  /** Año para la edad al 31 de diciembre. */
  year: number;
};

const text = (value: string | null | undefined) => (value ?? "").trim();
const dash = (value: string | null | undefined) => text(value) || "—";

/** `2010-05-15` → `15/05/2010`. */
export function federationDate(iso: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(iso));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "—";
}

const byName = (a: FederationPdfAthlete, b: FederationPdfAthlete) =>
  text(a.last_name).localeCompare(text(b.last_name), "es") || text(a.first_name).localeCompare(text(b.first_name), "es");

const sex = (gender: string | null | undefined) => {
  const g = text(gender).toUpperCase();
  return g === "M" || g === "F" ? g : "—";
};

/** Filas de la nómina, ordenadas por apellido y nombre. */
export function federationRosterRows(athletes: readonly FederationPdfAthlete[], year: number): string[][] {
  return [...athletes].sort(byName).map((a, i) => {
    const age = ageAtDec31(text(a.birth_date) || null, year);
    return [String(i + 1), dash(a.last_name), dash(a.first_name), sex(a.gender), federationDate(a.birth_date), age == null ? "—" : String(age), dash(a.federation_id)];
  });
}

/** Filas de inscripciones, ordenadas por atleta y número de prueba. */
export function federationEntryRows(entries: readonly FederationPdfEntry[]): string[][] {
  return [...entries]
    .sort((a, b) => byName(a, b) || Number(a.eventNumber ?? 0) - Number(b.eventNumber ?? 0))
    .map((e, i) => [String(i + 1), [text(e.last_name), text(e.first_name)].filter(Boolean).join(", ") || "—", sex(e.gender), federationDate(e.birth_date), e.eventNumber == null ? "—" : String(e.eventNumber), e.eventName || "—", text(e.seed) || "NT"]);
}

const courseLabel = (course: string | null | undefined) =>
  ({ LCM: "Piscina de 50 m", SCM: "Piscina de 25 m", SCY: "Piscina de 25 yd" } as Record<string, string>)[text(course).toUpperCase()] ?? "";

/** Crea `<base>.pdf` con el mismo contenido que el .zip de federación. */
export function federationPdfCopy(input: FederationPdfInput, brand?: ReportBrand): File {
  const identity = brand ?? neutralBrand(input.clubName || "Swim Lane Coach");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  setReportTableBrand(doc, identity);
  setProfessionalReportTheme(doc);

  const isEntries = input.kind === "Entries";
  const entries = input.entries ?? [];
  const context = [
    `${input.clubName || "Club"} (${input.clubCode})`,
    isEntries ? text(input.meetName) : "",
    isEntries && input.meetDate ? federationDate(input.meetDate) : "",
    isEntries ? courseLabel(input.course) : "",
    `Copia de ${input.base}.zip`,
  ].filter(Boolean).join(" · ");
  let y = reportHeading(doc, isEntries ? "Inscripciones a competencia" : "Nómina del equipo", context, identity);
  y = reportMetrics(doc, [
    { label: "Atletas", value: String(input.athletes.length) },
    { label: "Pruebas individuales", value: String(entries.length) },
    { label: "Relevos", value: String(input.relays ?? 0) },
  ], y, identity);

  if (isEntries) {
    brandedTable(doc, {
      startY: y,
      head: [["N.º", "Atleta", "Sexo", "Nacimiento", "Prueba", "Evento", "Tiempo"]],
      body: federationEntryRows(entries),
      columnStyles: { 0: { cellWidth: 12 }, 2: { cellWidth: 16 }, 3: { cellWidth: 27 }, 4: { cellWidth: 18 }, 6: { cellWidth: 22, halign: "right" } },
    });
  } else {
    brandedTable(doc, {
      startY: y,
      head: [["N.º", "Apellido", "Nombre", "Sexo", "Nacimiento", `Edad al 31/12/${input.year}`, "ID federación"]],
      body: federationRosterRows(input.athletes, input.year),
      columnStyles: { 0: { cellWidth: 12 }, 3: { cellWidth: 16 }, 4: { cellWidth: 27 }, 5: { cellWidth: 30 } },
    });
  }

  finishReport(doc, identity);
  return new File([doc.output("arraybuffer")], `${input.base}.pdf`, { type: "application/pdf", lastModified: Date.now() });
}
