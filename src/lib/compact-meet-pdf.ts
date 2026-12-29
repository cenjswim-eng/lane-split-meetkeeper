import { jsPDF } from "jspdf";
import { compactCells, compactHeaders, compactKpis, type CompactRow } from "./compact-meet-report";
import { formatTimeDiff } from "@/utils/timeDiffUtils";
import { exportFilename } from "./file-delivery";
import { brandedTable as themedTable, setReportTableBrand } from './report-table-theme';
import { drawClubLogoOrInitials, reportPrint } from './report-layout';
import { neutralBrand, type ReportBrand } from './report-brand';

// Print palette aligned with the unified Dashboard athletic blue design system.
export const compactPrintTheme = {
  navy: reportPrint.navy,
  royal: reportPrint.royal,
  ink: reportPrint.ink,
  muted: reportPrint.muted,
  paper: reportPrint.paper,
  band: reportPrint.ice,
  surface: reportPrint.surface,
  rule: reportPrint.rule,
  success: reportPrint.success,
  failure: reportPrint.danger,
};

export interface CompactPdfOptions {
  rows: CompactRow[];
  club: string;
  coach: string;
  meets: string[];
  source: string;
  logo?: string | null;
  issued?: Date;
  brand?: ReportBrand | undefined;
}

export function compactMeetPdf(options: CompactPdfOptions): File {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const identity: ReportBrand = options.brand
    ? { ...options.brand, logo: options.logo ?? options.brand.logo }
    : { ...neutralBrand(options.club || "Swim Lane Coach"), logo: options.logo ?? null };
  setReportTableBrand(doc, identity);

  const { rows } = options;
  if (!rows.length) throw new Error("No hay resultados para los filtros seleccionados.");
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const theme = compactPrintTheme;

  doc.setProperties({
    title: "Reporte Ejecutivo / Resumido por Competencia",
    author: options.coach || "Swim Lane Coach",
    creator: "Swim Lane Coach",
  });

  const issued = (options.issued ?? new Date()).toLocaleDateString("es-VE");
  const truncate = (text: string, max: number) => {
    let value = text;
    while (value.length && doc.getTextWidth(value) > max) value = value.slice(0, -1);
    return value === text ? text : `${value.slice(0, -3)}...`;
  };

  const header = () => {
    doc.setFillColor(theme.navy);
    doc.rect(0, 0, width, 2, "F");
    doc.setFillColor(theme.royal);
    doc.rect(width - 50, 0, 50, 2, "F");

    drawClubLogoOrInitials(doc, identity, 7, 5, 13, 13);
    const x = 23;
    doc.setTextColor(theme.navy);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(truncate(options.club || "Swim Lane Coach", width - x - 7), x, 9.5);
    doc.setFontSize(8.5);
    doc.setTextColor(theme.royal);
    doc.text("Reporte Ejecutivo / Resumido por Competencia", x, 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(theme.muted);
    doc.text(truncate(options.meets.join(" | "), width - x - 7), x, 18.2);
    doc.setFontSize(7);
    doc.text(truncate(`Emisión: ${issued} · Entrenador: ${options.coach || "—"}`, width - 14), 7, 22.8);
    doc.setDrawColor(theme.royal);
    doc.setLineWidth(0.4);
    doc.line(7, 24.5, width - 7, 24.5);
  };

  const body: ({ content: string; colSpan?: number; styles?: { fillColor: string; fontStyle: "bold"; textColor?: string } } | string)[][] = [];
  let last = "";
  for (const row of rows) {
    if (last !== row.athleteId) {
      body.push([{ content: row.athlete, colSpan: 7, styles: { fillColor: theme.band, fontStyle: "bold", textColor: theme.navy } }]);
      last = row.athleteId;
    }
    body.push(compactCells(row));
  }

  const colored = new Map<number, CompactRow>();
  let index = 0, previous = "";
  for (const row of rows) {
    if (previous !== row.athleteId) {
      index++;
      previous = row.athleteId;
    }
    colored.set(index++, row);
  }

  const kpi = compactKpis(rows);
  body.push([
    {
      content: `TOTAL · ${kpi.swims} pruebas nadadas · ${kpi.pbs} PB (${kpi.pbPercent}%) · ${kpi.targets} objetivos logrados · Tiempo descontado: ${formatTimeDiff(-kpi.savedMs)}s`,
      colSpan: 7,
      styles: { fillColor: theme.band, fontStyle: "bold", textColor: theme.navy },
    },
  ]);

  themedTable(doc, {
    startY: 27,
    margin: { left: 7, right: 7, top: 27, bottom: 28 },
    head: [compactHeaders],
    body,
    theme: "grid",
    showHead: "everyPage",
    rowPageBreak: "avoid",
    styles: { font: "helvetica", fontSize: 8, cellPadding: 1.8, textColor: theme.ink, lineColor: theme.rule, lineWidth: 0.15, overflow: "linebreak" },
    alternateRowStyles: { fillColor: theme.surface },
    headStyles: { fillColor: theme.navy, textColor: theme.paper, fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 33 },
      1: { cellWidth: 63 },
      2: { cellWidth: 25, halign: "right" },
      3: { cellWidth: 27, halign: "right" },
      4: { cellWidth: 26, halign: "right", fontStyle: "bold" },
      5: { cellWidth: 42, halign: "right" },
      6: { cellWidth: 67, halign: "right" },
    },
    didParseCell: (data) => {
      const row = colored.get(data.row.index);
      if (data.section !== "body" || !row) return;
      if (data.column.index === 5 && row.pbDiffMs != null) {
        data.cell.styles.textColor = row.pbDiffMs < 0 ? theme.success : row.pbDiffMs > 0 ? theme.failure : theme.muted;
      }
      if (data.column.index === 6 && row.targetDiffMs != null) {
        data.cell.styles.textColor = row.targetDiffMs <= 0 ? theme.success : theme.failure;
        data.cell.styles.fontStyle = "bold";
      }
    },
    didDrawPage: header,
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(theme.muted);
    const notes = [
      options.source,
      "PB histórico: mejor tiempo disponible; Diff PB: mejor registro de fecha estrictamente anterior, misma prueba/piscina.",
      "Edad para mínimas: 31 de diciembre del año de competencia. Sin orden fiable, nados del mismo día no se comparan entre sí.",
      "* Fecha de inicio del torneo: el resultado no guarda fecha individual; confirme la fecha de cada prueba en la vista previa.",
    ];
    const lines = notes.flatMap((n) => doc.splitTextToSize(n, width - 14) as string[]);
    doc.text(lines, 7, height - 23, { lineHeightFactor: 1.12 });
    doc.setFont("helvetica", "bold");
    doc.setTextColor(theme.navy);
    doc.text("Generado con Swim Lane Coach", 7, height - 4);
    doc.text(`Página ${p} de ${totalPages}`, width - 7, height - 4, { align: "right" });
  }

  return new File([doc.output("blob")], exportFilename("Swim Lane Coach", "_reporte_ejecutivo.pdf"), { type: "application/pdf" });
}

/** Rasterize private signed logos locally; fails safely to null so report generation continues with initials fallback. */
export async function compactLogo(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 160;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return null;
    }
    const scale = Math.min(160 / bitmap.width, 160 / bitmap.height);
    ctx.drawImage(bitmap, (160 - bitmap.width * scale) / 2, (160 - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
    bitmap.close();
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}
