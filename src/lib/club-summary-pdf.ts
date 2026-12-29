import { jsPDF } from "jspdf";
import { reportHeading, reportMetrics, finishReport } from "./report-layout";
import { brandedTable, setProfessionalReportTheme, setReportTableBrand } from "./report-table-theme";
import { neutralBrand, type ReportBrand } from "./report-brand";
import { ageAtDec31, ageGroup, formatTime } from "./swim";
import { exportFilename } from "./file-delivery";

export interface ClubSummaryPdfAthlete {
  id: string;
  first_name: string;
  last_name: string;
  gender: string | null;
  birth_date: string | null;
  federation_id?: string | null;
  is_active?: boolean;
  bestTimeMs?: number | null;
  bestAqua?: number | null;
}

export interface ClubSummaryPdfMeet {
  id: string;
  name: string;
  start_date: string | null;
  location?: string | null;
  course?: string | null;
  swimsCount?: number;
}

/**
 * Ficha / Resumen del Club en PDF:
 * - Encabezado automático con nombre y logo de activeClub (con fallback limpio).
 * - Listado de atletas activos agrupados por categoría (edad al 31/12).
 * - Resumen de competencias del club, sin cortes de fila entre páginas (`rowPageBreak: 'avoid'`).
 */
export function buildClubSummaryDirectoryPdf(params: {
  clubName: string;
  clubCode?: string | null;
  seasonYear?: number;
  athletes: readonly ClubSummaryPdfAthlete[];
  meets: readonly ClubSummaryPdfMeet[];
  brand?: ReportBrand;
}): File {
  const seasonYear = params.seasonYear ?? new Date().getFullYear();
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const identity = params.brand ?? {
    ...neutralBrand(),
    name: params.clubName || "Club",
  };
  setReportTableBrand(doc, identity);
  setProfessionalReportTheme(doc);

  const activeAthletes = params.athletes.filter((a) => a.is_active !== false);

  // Agrupar atletas por categoría al 31 de diciembre
  const byCategory = new Map<string, Array<ClubSummaryPdfAthlete & { ageDec31: number | null }>>();
  for (const ath of activeAthletes) {
    const age = ageAtDec31(ath.birth_date, seasonYear);
    const cat = ageGroup(age);
    const arr = byCategory.get(cat) ?? [];
    arr.push({ ...ath, ageDec31: age });
    byCategory.set(cat, arr);
  }

  const orderedCategories = [...byCategory.entries()].sort((a, b) => a[0].localeCompare(b[0], "es"));
  const topAqua = activeAthletes.reduce((max, a) => Math.max(max, a.bestAqua ?? 0), 0);

  const headingY = reportHeading(
    doc,
    `Ficha y Resumen del Club · ${params.clubName}${params.clubCode ? ` (${params.clubCode})` : ""}`,
    `Atletas activos por categoría al 31/12/${seasonYear} y resumen de competencias`,
    identity
  );

  const startY = reportMetrics(
    doc,
    [
      { label: "Atletas activos", value: String(activeAthletes.length) },
      { label: "Categorías (31/12)", value: String(orderedCategories.length) },
      { label: "Competencias", value: String(params.meets.length) },
      { label: "Mejor AQUA", value: topAqua > 0 ? String(topAqua) : "—" },
    ],
    headingY,
    identity
  );

  // 1. Tabla por categoría al 31/12 (sin cortes de filas a mitad de página)
  const categoryRows: Array<[string, string, string, string, string, string, string]> = [];
  for (const [cat, list] of orderedCategories) {
    const sorted = [...list].sort((a, b) => a.last_name.localeCompare(b.last_name, "es"));
    for (const a of sorted) {
      categoryRows.push([
        cat,
        `${a.last_name}, ${a.first_name}`,
        a.gender || "—",
        a.ageDec31 != null ? `${a.ageDec31} años` : "—",
        a.federation_id || "—",
        a.bestTimeMs ? formatTime(a.bestTimeMs) : "—",
        a.bestAqua ? String(a.bestAqua) : "—",
      ]);
    }
  }

  brandedTable(doc, {
    startY,
    showHead: "everyPage",
    rowPageBreak: "avoid",
    head: [["Categoría (31/12)", "Atleta", "Sexo", "Edad", "ID Federado", "Mejor Marca", "AQUA"]],
    body:
      categoryRows.length > 0
        ? categoryRows
        : [["—", "Sin atletas activos registrados en el club.", "—", "—", "—", "—", "—"]],
    columnStyles: {
      0: { cellWidth: 36, fontStyle: "bold" },
      1: { cellWidth: "auto" },
      2: { cellWidth: 16, halign: "center" },
      3: { cellWidth: 24, halign: "right" },
      4: { cellWidth: 36, halign: "right" },
      5: { cellWidth: 30, halign: "right", fontStyle: "bold" },
      6: { cellWidth: 22, halign: "right", fontStyle: "bold" },
    },
  });

  // 2. Resumen de competencias del club
  const afterCatY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? startY + 20;
  let meetsStartY = afterCatY + 10;
  if (meetsStartY > doc.internal.pageSize.getHeight() - 45) {
    doc.addPage();
    meetsStartY = 28;
  }

  brandedTable(doc, {
    startY: meetsStartY,
    showHead: "everyPage",
    rowPageBreak: "avoid",
    head: [["#", "Competencia", "Fecha", "Sede", "Piscina", "Marcas registradas"]],
    body:
      params.meets.length > 0
        ? params.meets.map((m, idx) => [
            String(idx + 1),
            m.name,
            m.start_date || "—",
            m.location || "—",
            m.course || "—",
            String(m.swimsCount ?? 0),
          ])
        : [["—", "Sin competencias registradas", "—", "—", "—", "0"]],
    columnStyles: {
      0: { cellWidth: 14, halign: "right" },
      1: { cellWidth: "auto", fontStyle: "bold" },
      2: { cellWidth: 28, halign: "center" },
      3: { cellWidth: 55 },
      4: { cellWidth: 22, halign: "center" },
      5: { cellWidth: 34, halign: "right", fontStyle: "bold" },
    },
  });

  finishReport(doc, identity);
  return new File([doc.output("blob")], exportFilename(`${params.clubCode || params.clubName}_ficha_club`, ".pdf"), {
    type: "application/pdf",
  });
}
