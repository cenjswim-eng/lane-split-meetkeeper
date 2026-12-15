import { describe, it, expect } from "vitest";
import {
  buildClubGeneralSummaryFromParsed,
  buildClubGeneralSummaryFromResults,
  formatClubSummaryText,
} from "../lib/hytek/clubSummary";
import type { ParsedFile } from "../lib/hytek/types";

describe("Resumen General del Club desde resultados importados", () => {
  it("extrae métricas completas, medallas, mejoras vs sembrado y alertas de calidad", () => {
    const parsed: ParsedFile = {
      format: "HY3",
      meet: { name: "Estadal Lara", location: "Barquisimeto", startDate: "2026-06-10", endDate: "2026-06-12", course: "LCM" },
      teams: [{ code: "JSWIM", name: "J Swim Club Lara", lsc: "ADAEL" }],
      athletes: [
        { key: "a1", tmId: "1", federationId: "V1", firstName: "Ana", lastName: "Pérez", birthDate: "2010-01-10", gender: "F", teamCode: "JSWIM" },
      ],
      results: [
        {
          athleteKey: "a1",
          eventNumber: "1",
          distance: 50,
          stroke: 1,
          gender: "F",
          minAge: 15,
          maxAge: 16,
          seedMs: 28500,
          finalMs: 27400,
          course: "LCM",
          place: 1,
          isDq: false,
          status: "OK",
          round: "F",
          splits: [{ distance: 50, cumulative_ms: 27400 }],
        },
      ],
      warnings: [],
    };

    const summary = buildClubGeneralSummaryFromParsed(parsed, { targetClubCode: "JSWIM" });
    expect(summary.totals.athletes).toBe(1);
    expect(summary.totals.validResults).toBe(1);
    expect(summary.improvements.improvedCount).toBe(1);
    expect(summary.improvements.totalSavedMs).toBe(1100);
    expect(summary.medalsAndPoints.gold).toBe(1);
    expect(formatClubSummaryText(summary)).toContain("J Swim Club Lara");
  });

  it("consolida participaciones por Club y Estado desde la base de datos", () => {
    const summary = buildClubGeneralSummaryFromResults(
      [
        {
          id: "r1",
          athlete_id: "a1",
          representation_type: "estado",
          representation_code: "LAR",
          representation_name: "Lara",
          seed_time_ms: 60000,
          final_time_ms: 59000,
          is_dq: false,
          course: "LCM",
          place: 2,
          aqua_points: 680,
          meets: { id: "m1", name: "Nacional", start_date: "2026-05-01" },
          events: { distance: 100, stroke: 1, is_relay: false },
          splits: [],
        },
      ],
      [{ id: "a1", first_name: "Ana", last_name: "Pérez", birth_date: "2010-01-10", gender: "F", club_id: "c1", club_name: "J Swim Club Lara", team_code: "JSWIM" }],
      { clubId: "c1", clubCode: "JSWIM", clubName: "J Swim Club Lara" }
    );
    expect(summary.representationCounts.estado).toBe(1);
    expect(summary.medalsAndPoints.silver).toBe(1);
    expect(summary.medalsAndPoints.peakAqua?.points).toBe(680);
  });
});
