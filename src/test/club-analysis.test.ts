import { describe, expect, it } from "vitest";
import { clubAnalysisDigest, clubAnalysisDigestSchema, hasEnoughClubData } from "@/lib/club-analysis";
import type { ClubGeneralSummary } from "@/lib/hytek/clubSummary";

const summary = {
  scopeLabel: "Resumen Consolidado del Club (Todas las Competencias)",
  clubCode: "TIB", clubName: "Tiburones", associationName: null, stateName: null,
  meetNames: ["Copa Uno", "Copa Dos"], courses: ["LCM"], dateRange: { start: "2026-03-01", end: "2026-11-20" },
  totals: { athletes: 2, maleAthletes: 1, femaleAthletes: 1, unknownGenderAthletes: 0, results: 10, individualResults: 9, relayResults: 1, validResults: 8, dqResults: 1, nsResults: 1, ntResults: 0, resultsWithSplits: 4, totalSplits: 16 },
  improvements: { comparableWithSeed: 6, improvedCount: 4, worsenedCount: 2, unchangedCount: 0, improvementRatePct: 66.666, totalSavedMs: 5200,
    bestImprovement: { athleteName: "Valentina Quintero", eventLabel: "100 Libre", seedFormatted: "1:10.00", finalFormatted: "1:07.50", savedMs: 2500 } },
  medalsAndPoints: { gold: 1, silver: 2, bronze: 0, top8: 5, totalAquaPoints: 3200, avgAquaPoints: 400.04,
    peakAqua: { athleteName: "Valentina Quintero", points: 512, eventLabel: "100 Libre", timeFormatted: "1:07.50", course: "LCM" } },
  representationCounts: { club: 10, asociacion: 0, estado: 0 },
  dataQuality: { missingDobAthletes: 0, missingFedIdAthletes: 1, dqEvents: [{ athleteName: "Samuel Urdaneta", eventLabel: "50 Pecho", meetName: "Copa Uno" }] },
  byCategory: [{ category: "Infantil B", athletes: 2, swims: 10, validSwims: 8, gold: 1, silver: 2, bronze: 0, improvedCount: 4, avgAqua: 400 }],
  byStroke: [{ strokeCode: 3, strokeName: "Pecho", swims: 3, validSwims: 2, improvedCount: 1, avgAqua: 350, fastestAthlete: "Samuel Urdaneta", fastestEvent: "50 Pecho", fastestTime: "40.10", fastestCourse: "LCM" }],
  athletes: [],
} as unknown as ClubGeneralSummary;

const roster = [
  { id: "a1", gender: "F", birth_date: "2013-05-04", federation_id: "V-31222333", is_active: true, registration_expires_on: "2026-12-31" },
  { id: "a2", gender: "M", birth_date: "2013-09-17", federation_id: null, is_active: true, registration_expires_on: "2025-12-31" },
  { id: "a3", gender: "M", birth_date: null, federation_id: null, is_active: false, registration_expires_on: null },
];

const digest = clubAnalysisDigest(summary, {
  roster,
  athleteIdsWithResults: new Set(["a1"]),
  standards: { bestMarks: 7, qualifying: 2 },
  attendance: { from: "2026-09-17", to: "2026-12-16", total: 40, attended: 31, absent: 6, late: 3, excused: 3 },
  today: "2026-12-16",
});

describe("club analysis digest", () => {
  it("never carries names, birth dates or identity numbers to the AI", () => {
    const sent = JSON.stringify(digest);
    for (const secret of ["Valentina", "Quintero", "Samuel", "Urdaneta", "2013-05-04", "2013-09-17", "31222333", "a1", "a2"]) {
      expect(sent).not.toContain(secret);
    }
  });

  it("summarises club operation: fichas vencidas, activos sin competir y asistencia", () => {
    expect(digest.roster).toMatchObject({ active: 2, inactive: 1, female: 1, male: 1, expiredRegistrations: 1, missingFederationId: 1, activeWithoutResults: 1 });
    expect(digest.roster.byCategory).toEqual([{ category: "13-14", athletes: 2 }]);
    expect(digest.results.athletesWithResults).toBe(1);
    expect(digest.attendance?.attendedPct).toBe(77.5);
    expect(digest.improvement.ratePct).toBe(66.7);
    expect(digest.standards).toEqual({ bestMarks: 7, qualifying: 2 });
  });

  it("omits attendance when nothing was recorded and rejects unknown fields from a caller", () => {
    const empty = clubAnalysisDigest(summary, { roster, athleteIdsWithResults: new Set(), standards: null, attendance: { from: "2026-09-17", to: "2026-12-16", total: 0, attended: 0, absent: 0, late: 0, excused: 0 }, today: "2026-12-16" });
    expect(empty.attendance).toBeNull();
    expect(Object.keys(clubAnalysisDigestSchema.parse({ ...digest, athletes: [{ name: "Valentina" }] }))).not.toContain("athletes");
  });

  it("requires a roster or results before spending an analysis", () => {
    expect(hasEnoughClubData(digest)).toBe(true);
    const none = { ...digest, roster: { ...digest.roster, active: 0 }, results: { ...digest.results, individual: 0, relay: 0 } };
    expect(hasEnoughClubData(none)).toBe(false);
  });
});
