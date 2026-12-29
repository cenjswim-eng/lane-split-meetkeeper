import { jsPDF } from 'jspdf';
import { privateSurname, type ReportPrivacy, type ReportBrand } from './report-brand';
import { brandPdf } from './branded-pdf';
import { brandedTable, setProfessionalReportTheme, setReportTableBrand } from './report-table-theme';
import { finishReport, reportHeading } from './report-layout';
import { formatTime, eventLabel } from './swim';
import type { coachQuery } from './coach-data';
import { internalRanking, aquaRanking } from './entry-rules';
import { athleteProgressPdf } from './reports';
import { rankedAthleteRecords } from './athlete-records';
import { rankingPdf, aquaRankingPdf } from './coach-reports';

export type CoachData = Awaited<ReturnType<NonNullable<typeof coachQuery.queryFn>>>;
export type SharedSelection = {
  kind: 'athlete' | 'meet' | 'ranking';
  clubId: string;
  athleteId?: string | undefined;
  meetId?: string | undefined;
  rankingMode?: 'time' | 'aqua' | undefined;
};

/** A fresh, selected-club snapshot: never publish the original full/private PDF. */
export async function shareablePdf(data: CoachData, selection: SharedSelection, privacy: ReportPrivacy, brand: ReportBrand) {
  const athletes = data.athletes.filter((a) => a.club_id === selection.clubId);
  const ids = new Set(athletes.map((a) => a.id));
  if (selection.kind === 'athlete' && !ids.has(selection.athleteId ?? '')) {
    throw Error('El atleta no pertenece al club seleccionado.');
  }
  const results = data.results.filter(
    (r) =>
      ids.has(r.athlete_id) &&
      (selection.kind !== 'athlete' || r.athlete_id === selection.athleteId) &&
      (selection.kind !== 'meet' || r.meets?.id === selection.meetId)
  );

  if (selection.kind === 'athlete') {
    const athlete = athletes.find((a) => a.id === selection.athleteId);
    if (!athlete) throw Error('Atleta no disponible.');
    const safeResults = rankedAthleteRecords(results).map((r) => ({
      ...r,
      aqua_points: privacy.aqua ? r.aqua_points : null,
    }));
    if (!safeResults.length) throw Error('Sin marcas vigentes para compartir.');
    const file = athleteProgressPdf(
      { ...athlete, last_name: privateSurname(athlete.last_name, privacy.fullSurname), federation_id: null, teams: { name: brand.name } },
      safeResults,
      data.standards,
      data.activeVersion,
      [],
      brand,
      privacy
    );
    return { file: await brandPdf(file, brand, 'Reporte individual'), title: 'Reporte individual' };
  }

  if (selection.kind === 'ranking') {
    const safe = results.map((r) => ({
      ...r,
      athletes: r.athletes ? { ...r.athletes, last_name: privateSurname(r.athletes.last_name, privacy.fullSurname) } : null,
    }));
    const ranked = selection.rankingMode === 'aqua' ? aquaRanking(safe) : internalRanking(safe);
    if (!ranked.length) throw Error('No hay marcas vigentes del club para este ranking.');
    const file = selection.rankingMode === 'aqua' ? aquaRankingPdf(safe, brand, privacy) : rankingPdf(safe, brand);
    return { file: await brandPdf(file, brand, 'Ranking del club'), title: 'Ranking del club' };
  }

  const rows = results;
  if (!rows.length) throw Error('No hay resultados de este club para compartir.');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  setReportTableBrand(doc, brand);
  setProfessionalReportTheme(doc);
  const title = 'Resultados de competencia';
  const startY = reportHeading(doc, title, `${brand.name} · Reporte compartido del club`, brand);
  const columns = [
    'Atleta',
    'Prueba',
    'Piscina',
    'Tiempo',
    'Competencia',
    'Fecha',
    ...(privacy.birthDate ? ['Nacimiento'] : []),
    ...(privacy.aqua ? ['AQUA'] : []),
  ];

  const timeColIdx = 3;
  const aquaColIdx = privacy.aqua ? columns.length - 1 : -1;

  brandedTable(doc, {
    startY,
    head: [columns],
    body: rows.map((r) => {
      const a = athletes.find((x) => x.id === r.athlete_id);
      return [
        `${a?.first_name ?? ''} ${privateSurname(a?.last_name ?? '', privacy.fullSurname)}`,
        r.events ? eventLabel(r.events.distance, r.events.stroke) : '—',
        r.course ?? '—',
        r.is_dq ? 'DQ' : formatTime(r.final_time_ms),
        r.meets?.name ?? '—',
        r.meets?.start_date ?? '—',
        ...(privacy.birthDate ? [a?.birth_date ?? '—'] : []),
        ...(privacy.aqua ? [(r as { aqua_points?: number | null }).aqua_points ?? '—'] : []),
      ];
    }),
    columnStyles: {
      2: { halign: 'center', cellWidth: 16 },
      [timeColIdx]: { halign: 'right', cellWidth: 24, fontStyle: 'bold' },
      5: { halign: 'center', cellWidth: 24 },
      ...(aquaColIdx >= 0 ? { [aquaColIdx]: { halign: 'right', cellWidth: 18, fontStyle: 'bold' } } : {}),
    },
  });

  finishReport(doc, brand);
  return {
    file: await brandPdf(new File([doc.output('blob')], 'reporte_compartido.pdf', { type: 'application/pdf' }), brand, title),
    title,
  };
}
