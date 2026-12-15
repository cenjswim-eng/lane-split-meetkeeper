import { exportFilename } from "@/lib/file-delivery";
import { eventLabel, formatTime } from "@/lib/swim";
import { internalRanking, aquaRanking } from "@/lib/entry-rules";
import type { DashboardResult } from "@/lib/dashboard-summary";
import {
  getResultEffectiveRepresentation,
  resolveAthleteMasterHierarchy,
  type EntityMappingRule,
  type RepresentationAthleteLike,
  type RepresentationClubLike,
} from "@/lib/hytek/representationFilter";
import type { ClubGeneralSummary } from "@/lib/hytek/clubSummary";
import { jsPDF } from "jspdf";
import { brandedTable as autoTable,setReportTableBrand } from './report-table-theme';
import type { ReportBrand,ReportPrivacy } from './report-brand';

type Cell = string | number | null;
export async function workbookFile(name: string, sheets: { name: string; headers: string[]; rows: Cell[][] }[]) {
  const Excel = await import("exceljs");
  const book = new Excel.Workbook();
  book.creator = "Swim Lane Coach";
  for (const sheet of sheets) {
    const page = book.addWorksheet(sheet.name.slice(0, 31));
    page.columns = sheet.headers.map(header => ({ header, width: 24 }));
    for (const row of sheet.rows) page.addRow(row.map(value => value ?? "—"));
    page.views = [{ state: "frozen", ySplit: 1 }];
    page.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, sheet.rows.length + 1), column: sheet.headers.length } };
    page.getRow(1).font = { bold: true };
  }
  const bytes = await book.xlsx.writeBuffer();
  return new File([new Uint8Array(bytes)], exportFilename(name, ".xlsx"), { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function rankingRows(
  results: DashboardResult[],
  athletes: readonly RepresentationAthleteLike[] = [],
  clubs: readonly RepresentationClubLike[] = [],
  mappings: readonly EntityMappingRule[] = []
) {
  const athMap = new Map(athletes.map((a) => [a.id, a]));
  return internalRanking(results).map((r) => {
    const ath = athMap.get(r.athlete_id) ?? (r.athletes as RepresentationAthleteLike | null) ?? null;
    const rep = getResultEffectiveRepresentation(r, ath, clubs, mappings);
    const master = resolveAthleteMasterHierarchy(ath, clubs, mappings);
    const typeTag = rep.type === "estado" ? "Estado" : rep.type === "asociacion" ? "Asociación" : "Club";
    return [
      r.rank,
      `${r.athletes?.first_name ?? ""} ${r.athletes?.last_name ?? ""}`.trim(),
      r.athletes?.gender ?? "—",
      r.category,
      r.events ? eventLabel(r.events.distance, r.events.stroke) : "—",
      r.course ?? "—",
      formatTime(r.final_time_ms),
      r.aqua_points ?? 0,
      `${rep.label} [${typeTag}]`,
      master.clubName || master.clubCode || "Sin club base",
      r.meets?.name ?? "—",
      r.meets?.start_date ?? "—",
    ];
  });
}
export const rankingHeaders = [
  "Puesto",
  "Atleta",
  "Sexo",
  "Categoría",
  "Prueba",
  "Piscina",
  "Tiempo",
  "Puntos AQUA",
  "Representó a (Evento)",
  "Club Base",
  "Competencia",
  "Fecha",
];
export const aquaRankingHeaders = ["Puesto", "Atleta", "AQUA", "Sexo", "Prueba", "Piscina", "Tiempo", "Representó a (Evento)", "Club Base", "Competencia", "Fecha"];
export function aquaRankingRows(
  results: (DashboardResult & { aqua_points: number | null })[],
  athletes: readonly RepresentationAthleteLike[] = [],
  clubs: readonly RepresentationClubLike[] = [],
  mappings: readonly EntityMappingRule[] = []
) {
  const athMap = new Map(athletes.map((a) => [a.id, a]));
  return aquaRanking(results).map((r) => {
    const ath = athMap.get(r.athlete_id) ?? (r.athletes as RepresentationAthleteLike | null) ?? null;
    const rep = getResultEffectiveRepresentation(r, ath, clubs, mappings);
    const master = resolveAthleteMasterHierarchy(ath, clubs, mappings);
    const typeTag = rep.type === "estado" ? "Estado" : rep.type === "asociacion" ? "Asociación" : "Club";
    return [
      r.rank,
      `${r.athletes?.first_name ?? ""} ${r.athletes?.last_name ?? ""}`.trim(),
      r.aqua_points ?? 0,
      r.athletes?.gender ?? "—",
      r.events ? eventLabel(r.events.distance, r.events.stroke) : "—",
      r.course ?? "—",
      formatTime(r.final_time_ms),
      `${rep.label} [${typeTag}]`,
      master.clubName || master.clubCode || "Sin club base",
      r.meets?.name ?? "—",
      r.meets?.start_date ?? "—",
    ];
  });
}
export function aquaRankingPdf(results: (DashboardResult & { aqua_points: number | null })[],brand?:ReportBrand,privacy?:ReportPrivacy) {
  const doc = new jsPDF({ orientation: "landscape" });
  setReportTableBrand(doc,brand);
  doc.setProperties({ title: "Ranking interno AQUA", author: "Swim Lane Coach", creator: "Swim Lane Coach" });
  doc.setFontSize(17); doc.text("Ranking interno · Puntos AQUA", 14, 16);
  doc.setFontSize(10); doc.text("Últimos 9 meses · Mejor puntuación individual por atleta", 14, 23);
  const hideAqua=privacy&&!privacy.aqua;
  autoTable(doc, { startY: 29, head: [hideAqua?aquaRankingHeaders.filter((_,i)=>i!==2):aquaRankingHeaders], body: aquaRankingRows(results).map(row=>hideAqua?row.filter((_,i)=>i!==2):row), styles: { fontSize: 8 } });
  for (let p = 1; p <= doc.getNumberOfPages(); p++) { doc.setPage(p); doc.setFontSize(8); doc.text("Swim Lane Coach · Compatible con Meet Manager y Team Manager", 14, doc.internal.pageSize.getHeight() - 6); }
  return new File([doc.output("blob")], "Swim Lane Coach_ranking_AQUA.pdf", { type: "application/pdf" });
}
export function rankingPdf(
  results: DashboardResult[],
  brand?: ReportBrand,
  athletes: readonly RepresentationAthleteLike[] = [],
  clubs: readonly RepresentationClubLike[] = [],
  mappings: readonly EntityMappingRule[] = [],
  subtitle = "Por prueba, piscina, sexo y categoría al 31/12"
) {
  const doc = new jsPDF({ orientation: "landscape" });
  setReportTableBrand(doc,brand);
  doc.setProperties({ title: "Ranking de resultados", author: "Swim Lane Coach", creator: "Swim Lane Coach" });
  doc.setFontSize(17); doc.text("Ranking de resultados por entidad", 14, 16);
  doc.setFontSize(10); doc.text(subtitle, 14, 23);
  autoTable(doc, { startY: 29, head: [rankingHeaders], body: rankingRows(results, athletes, clubs, mappings), styles: { fontSize: 8 } });
  for (let p = 1; p <= doc.getNumberOfPages(); p++) { doc.setPage(p); doc.setFontSize(8); doc.text("Swim Lane Coach · Compatible con Meet Manager y Team Manager", 14, doc.internal.pageSize.getHeight() - 6); }
  return new File([doc.output("blob")], "Swim Lane Coach_ranking.pdf", { type: "application/pdf" });
}

export async function clubSummaryWorkbookFile(summary: ClubGeneralSummary) {
  return workbookFile(`${summary.clubCode || "club"}_resumen_general`, [
    {
      name: "Resumen General",
      headers: ["Indicador", "Valor"],
      rows: [
        ["Club", `${summary.clubName} (${summary.clubCode})`],
        ["Asociación / Estado", `${summary.associationName ?? "—"} / ${summary.stateName ?? "—"}`],
        ["Torneos analizados", summary.meetNames.join(", ") || "—"],
        ["Piscinas", summary.courses.join(", ") || "—"],
        ["Atletas totales (F / M)", `${summary.totals.athletes} (${summary.totals.femaleAthletes} F / ${summary.totals.maleAthletes} M)`],
        ["Resultados totales (Ind / Rel)", `${summary.totals.results} (${summary.totals.individualResults} ind / ${summary.totals.relayResults} rel)`],
        ["Marcas válidas / DQ / NS / NT", `${summary.totals.validResults} / ${summary.totals.dqResults} / ${summary.totals.nsResults} / ${summary.totals.ntResults}`],
        ["Resultados con parciales", `${summary.totals.resultsWithSplits} (${summary.totals.totalSplits} parciales)`],
        ["Mejoras vs Sembrado", `${summary.improvements.improvedCount}/${summary.improvements.comparableWithSeed} (${summary.improvements.improvementRatePct}%)`],
        ["Tiempo total descontado (s)", Number((summary.improvements.totalSavedMs / 1000).toFixed(2))],
        ["Medallas (Oro / Plata / Bronce / Top 8)", `${summary.medalsAndPoints.gold} / ${summary.medalsAndPoints.silver} / ${summary.medalsAndPoints.bronze} / ${summary.medalsAndPoints.top8}`],
        ["Puntos AQUA (Máx / Promedio / Total)", `${summary.medalsAndPoints.peakAqua?.points ?? 0} / ${summary.medalsAndPoints.avgAquaPoints} / ${summary.medalsAndPoints.totalAquaPoints}`],
        ["Representación (Club / Asociación / Estado)", `${summary.representationCounts.club} / ${summary.representationCounts.asociacion} / ${summary.representationCounts.estado}`],
        ["Alertas datos (sin F.Nac / sin ID)", `${summary.dataQuality.missingDobAthletes} / ${summary.dataQuality.missingFedIdAthletes}`],
      ],
    },
    {
      name: "Por Categoría",
      headers: ["Categoría", "Atletas", "Nados", "Válidos", "Oro", "Plata", "Bronce", "Mejoras", "AQUA Prom."],
      rows: summary.byCategory.map((c) => [c.category, c.athletes, c.swims, c.validSwims, c.gold, c.silver, c.bronze, c.improvedCount, c.avgAqua]),
    },
    {
      name: "Por Estilo",
      headers: ["Estilo", "Nados", "Válidos", "Mejoras", "AQUA Prom.", "Marca Más Rápida", "Atleta", "Prueba"],
      rows: summary.byStroke.map((s) => [s.strokeName, s.swims, s.validSwims, s.improvedCount, s.avgAqua, s.fastestTime ?? "—", s.fastestAthlete ?? "—", s.fastestEvent ?? "—"]),
    },
    {
      name: "Atletas del Club",
      headers: ["Atleta", "Sexo", "Categoría", "Nados", "Válidos", "DQ", "Mejoras", "Tiempo Desc. (s)", "Oro", "Plata", "Bronce", "Mejor AQUA", "Mejor Prueba", "Mejor Marca", "Representó a"],
      rows: summary.athletes.map((a) => [
        a.athleteName,
        a.gender,
        a.category,
        a.swims,
        a.validSwims,
        a.dqCount,
        a.improvedCount,
        Number((a.totalSavedMs / 1000).toFixed(2)),
        a.gold,
        a.silver,
        a.bronze,
        a.bestAqua,
        a.bestEvent ?? "—",
        a.bestTime ?? "—",
        a.representedEntities.join(" · ") || summary.clubCode,
      ]),
    },
  ]);
}

export function clubSummaryPdf(summary: ClubGeneralSummary, brand?: ReportBrand) {
  const doc = new jsPDF({ orientation: "landscape" });
  setReportTableBrand(doc, brand);
  doc.setProperties({ title: `Resumen General del Club — ${summary.clubName}`, author: "Swim Lane Coach", creator: "Swim Lane Coach" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(`Resumen General del Club — ${summary.clubName} (${summary.clubCode})`, 14, 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `${summary.scopeLabel} · Atletas: ${summary.totals.athletes} (${summary.totals.femaleAthletes}F/${summary.totals.maleAthletes}M) · Marcas válidas: ${summary.totals.validResults}/${summary.totals.results} · Mejoras: ${summary.improvements.improvedCount}/${summary.improvements.comparableWithSeed} (${summary.improvements.improvementRatePct}%) · Medallas: ${summary.medalsAndPoints.gold}O/${summary.medalsAndPoints.silver}P/${summary.medalsAndPoints.bronze}B · Máx AQUA: ${summary.medalsAndPoints.peakAqua?.points ?? 0}`,
    14,
    22
  );

  autoTable(doc, {
    startY: 27,
    head: [["Categoría", "Atletas", "Nados", "Válidos", "Oro", "Plata", "Bronce", "Mejoras", "AQUA Prom."]],
    body: summary.byCategory.map((c) => [c.category, c.athletes, c.swims, c.validSwims, c.gold, c.silver, c.bronze, c.improvedCount, c.avgAqua]),
    styles: { fontSize: 8 },
  });

  const nextY = ((doc as any).lastAutoTable?.finalY ?? 60) + 6;
  autoTable(doc, {
    startY: nextY,
    head: [["Atleta", "Sexo", "Categoría", "Nados", "Válidos", "Mejoras", "Podios (O/P/B)", "Mejor AQUA", "Mejor Marca", "Representó a"]],
    body: summary.athletes.map((a) => [
      a.athleteName,
      a.gender,
      a.category,
      a.swims,
      a.validSwims,
      a.improvedCount,
      `${a.gold}/${a.silver}/${a.bronze}`,
      a.bestAqua || "—",
      a.bestEvent ? `${a.bestEvent} (${a.bestTime ?? "—"})` : "—",
      a.representedEntities.join(" · ") || summary.clubCode,
    ]),
    styles: { fontSize: 8 },
  });

  for (let p = 1; p <= doc.getNumberOfPages(); p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.text("Swim Lane Coach · Resumen General del Club", 14, doc.internal.pageSize.getHeight() - 6);
  }
  return new File([doc.output("blob")], `${summary.clubCode || "club"}_resumen_general.pdf`, { type: "application/pdf" });
}
