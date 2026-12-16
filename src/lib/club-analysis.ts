import { z } from "zod";
import type { ClubGeneralSummary } from "./hytek/clubSummary";
import { ageAtDec31, ageGroup } from "./swim";

/**
 * Club analysis digest: the only data sent to the AI model.
 * Totals and group breakdowns only; never names, birth dates, IDs or notes.
 */
const count = z.number().int().min(0).max(1_000_000);
const pct = z.number().min(0).max(100);
const label = z.string().trim().min(1).max(60);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const clubAnalysisDigestSchema = z.object({
  scope: z.string().trim().min(1).max(160),
  competitions: count,
  dateRange: z.object({ start: day.nullable(), end: day.nullable() }),
  roster: z.object({
    active: count,
    inactive: count,
    female: count,
    male: count,
    expiredRegistrations: count,
    missingBirthDate: count,
    missingFederationId: count,
    activeWithoutResults: count,
    byCategory: z.array(z.object({ category: label, athletes: count })).max(30),
  }),
  results: z.object({
    athletesWithResults: count,
    individual: count,
    relay: count,
    valid: count,
    disqualified: count,
    noShow: count,
    withSplits: count,
  }),
  improvement: z.object({ comparable: count, improved: count, worsened: count, ratePct: pct }),
  medals: z.object({ gold: count, silver: count, bronze: count, top8: count, avgAqua: z.number().min(0).max(2000) }),
  byCategory: z.array(z.object({
    category: label, athletes: count, swims: count, valid: count, improved: count,
    gold: count, silver: count, bronze: count, avgAqua: z.number().min(0).max(2000),
  })).max(30),
  byStroke: z.array(z.object({ stroke: label, swims: count, valid: count, improved: count, avgAqua: z.number().min(0).max(2000) })).max(12),
  standards: z.object({ bestMarks: count, qualifying: count }).nullable(),
  attendance: z.object({ from: day, to: day, records: count, attendedPct: pct, absent: count, late: count, excused: count }).nullable(),
});
export type ClubAnalysisDigest = z.infer<typeof clubAnalysisDigestSchema>;

export interface ClubAnalysisRosterAthlete {
  id: string;
  gender: string | null;
  birth_date: string | null;
  federation_id: string | null;
  is_active: boolean;
  registration_expires_on: string | null;
}

export interface ClubAnalysisExtras {
  roster: readonly ClubAnalysisRosterAthlete[];
  /** Athlete ids that have at least one result in the analysed scope. */
  athleteIdsWithResults: ReadonlySet<string>;
  standards: { bestMarks: number; qualifying: number } | null;
  attendance: { from: string; to: string; total: number; attended: number; absent: number; late: number; excused: number } | null;
  today: string;
}

const round1 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 10) / 10;

export function clubAnalysisDigest(summary: ClubGeneralSummary, extras: ClubAnalysisExtras): ClubAnalysisDigest {
  const year = Number(extras.today.slice(0, 4));
  const active = extras.roster.filter((a) => a.is_active);
  const categories = new Map<string, number>();
  for (const a of active) {
    const category = ageGroup(ageAtDec31(a.birth_date, year)) || "Sin categoría";
    categories.set(category, (categories.get(category) ?? 0) + 1);
  }
  const attendance = extras.attendance && extras.attendance.total > 0
    ? {
        from: extras.attendance.from,
        to: extras.attendance.to,
        records: extras.attendance.total,
        attendedPct: round1((extras.attendance.attended / extras.attendance.total) * 100),
        absent: extras.attendance.absent,
        late: extras.attendance.late,
        excused: extras.attendance.excused,
      }
    : null;
  return clubAnalysisDigestSchema.parse({
    scope: summary.scopeLabel.slice(0, 160) || "Club",
    competitions: summary.meetNames.length,
    dateRange: { start: summary.dateRange.start?.slice(0, 10) ?? null, end: summary.dateRange.end?.slice(0, 10) ?? null },
    roster: {
      active: active.length,
      inactive: extras.roster.length - active.length,
      female: active.filter((a) => a.gender === "F").length,
      male: active.filter((a) => a.gender === "M").length,
      expiredRegistrations: active.filter((a) => a.registration_expires_on != null && a.registration_expires_on < extras.today).length,
      missingBirthDate: active.filter((a) => !a.birth_date).length,
      missingFederationId: active.filter((a) => !a.federation_id).length,
      activeWithoutResults: active.filter((a) => !extras.athleteIdsWithResults.has(a.id)).length,
      byCategory: [...categories].map(([category, athletes]) => ({ category: category.slice(0, 60), athletes })).slice(0, 30),
    },
    results: {
      athletesWithResults: extras.athleteIdsWithResults.size,
      individual: summary.totals.individualResults,
      relay: summary.totals.relayResults,
      valid: summary.totals.validResults,
      disqualified: summary.totals.dqResults,
      noShow: summary.totals.nsResults,
      withSplits: summary.totals.resultsWithSplits,
    },
    improvement: {
      comparable: summary.improvements.comparableWithSeed,
      improved: summary.improvements.improvedCount,
      worsened: summary.improvements.worsenedCount,
      ratePct: Math.min(100, Math.max(0, round1(summary.improvements.improvementRatePct))),
    },
    medals: {
      gold: summary.medalsAndPoints.gold,
      silver: summary.medalsAndPoints.silver,
      bronze: summary.medalsAndPoints.bronze,
      top8: summary.medalsAndPoints.top8,
      avgAqua: round1(summary.medalsAndPoints.avgAquaPoints),
    },
    byCategory: summary.byCategory.slice(0, 30).map((c) => ({
      category: (c.category || "Sin categoría").slice(0, 60), athletes: c.athletes, swims: c.swims, valid: c.validSwims,
      improved: c.improvedCount, gold: c.gold, silver: c.silver, bronze: c.bronze, avgAqua: round1(c.avgAqua),
    })),
    byStroke: summary.byStroke.slice(0, 12).map((s) => ({
      stroke: (s.strokeName || `Estilo ${s.strokeCode}`).slice(0, 60), swims: s.swims, valid: s.validSwims, improved: s.improvedCount, avgAqua: round1(s.avgAqua),
    })),
    standards: extras.standards,
    attendance,
  });
}

/** An analysis needs at least a roster or some results; otherwise the model would have nothing to reason from. */
export function hasEnoughClubData(digest: ClubAnalysisDigest): boolean {
  return digest.roster.active > 0 || digest.results.individual + digest.results.relay > 0;
}

const text = (max: number) => z.string().trim().min(1).max(max);
const area = z.object({ titulo: text(160), evidencia: text(600), acciones: z.array(text(400)).min(1).max(6) });
export const clubAnalysisSchema = z.object({
  resumen: text(1500),
  fortalezas: z.array(z.object({ titulo: text(160), detalle: text(600) })).max(6),
  mejoras_resultados: z.array(area).max(6),
  mejoras_funcionamiento: z.array(area).max(6),
  plan: z.array(z.object({ plazo: text(60), accion: text(400) })).max(8),
  datos_faltantes: z.array(text(300)).max(8),
});
export type ClubAnalysis = z.infer<typeof clubAnalysisSchema>;

/** Plain-text version for copying or sharing after the coach reviews it. */
export function clubAnalysisText(scope: string, analysis: ClubAnalysis): string {
  const lines = ["Swim Lane Coach · Análisis del club", scope, "", analysis.resumen];
  const areas = (title: string, items: ClubAnalysis["mejoras_resultados"]) => {
    if (!items.length) return;
    lines.push("", title.toUpperCase());
    for (const item of items) {
      lines.push(`• ${item.titulo}: ${item.evidencia}`);
      for (const action of item.acciones) lines.push(`   - ${action}`);
    }
  };
  if (analysis.fortalezas.length) {
    lines.push("", "FORTALEZAS");
    for (const f of analysis.fortalezas) lines.push(`• ${f.titulo}: ${f.detalle}`);
  }
  areas("Resultados: en qué trabajar", analysis.mejoras_resultados);
  areas("Funcionamiento del club", analysis.mejoras_funcionamiento);
  if (analysis.plan.length) {
    lines.push("", "PLAN DE TRABAJO");
    for (const p of analysis.plan) lines.push(`• ${p.plazo}: ${p.accion}`);
  }
  return lines.join("\n");
}
