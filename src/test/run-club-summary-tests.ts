import assert from "node:assert";
import {
  buildClubGeneralSummaryFromParsed,
  buildClubGeneralSummaryFromResults,
  formatClubSummaryText,
} from "../lib/hytek/clubSummary.ts";
import type { ParsedFile } from "../lib/hytek/types.ts";

console.log("=== INICIANDO TESTS DE RESUMEN GENERAL DEL CLUB ===\n");

const parsedSample: ParsedFile = {
  format: "HY3",
  meet: {
    name: "3er Campeonato Estadal ADAEL 2026",
    location: "Piscinas Bolivarianas",
    startDate: "2026-06-12",
    endDate: "2026-06-14",
    course: "LCM",
  },
  teams: [
    { code: "JSWIM", name: "J Swim Club Lara", lsc: "ADAEL" },
    { code: "HOCAL", name: "Hogar Canario Larense", lsc: "ADAEL" },
  ],
  athletes: [
    {
      key: "a1",
      tmId: "101",
      federationId: "V29000111",
      firstName: "Valeria",
      lastName: "Mendoza",
      birthDate: "2010-05-14",
      gender: "F",
      teamCode: "JSWIM",
    },
    {
      key: "a2",
      tmId: "102",
      federationId: null,
      firstName: "Mateo",
      lastName: "Rivas",
      birthDate: null,
      gender: "M",
      teamCode: "JSWIM",
    },
    {
      key: "a3",
      tmId: "103",
      federationId: "V28000222",
      firstName: "Lucía",
      lastName: "Torres",
      birthDate: "2011-08-01",
      gender: "F",
      teamCode: "HOCAL",
    },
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
      finalMs: 27400, // mejora 1.10s
      course: "LCM",
      place: 1,
      isDq: false,
      status: "OK",
      round: "F",
      splits: [{ distance: 50, cumulative_ms: 27400 }],
    },
    {
      athleteKey: "a1",
      eventNumber: "5",
      distance: 100,
      stroke: 2,
      gender: "F",
      minAge: 15,
      maxAge: 16,
      seedMs: 68200,
      finalMs: 66900, // mejora 1.30s
      course: "LCM",
      place: 2,
      isDq: false,
      status: "OK",
      round: "F",
      splits: [
        { distance: 50, cumulative_ms: 32500 },
        { distance: 100, cumulative_ms: 66900 },
      ],
    },
    {
      athleteKey: "a2",
      eventNumber: "2",
      distance: 50,
      stroke: 1,
      gender: "M",
      minAge: 15,
      maxAge: 16,
      seedMs: 25900,
      finalMs: null,
      course: "LCM",
      place: null,
      isDq: true,
      status: "DQ",
      round: "F",
      splits: [],
    },
    {
      athleteKey: "a3",
      eventNumber: "1",
      distance: 50,
      stroke: 1,
      gender: "F",
      minAge: 14,
      maxAge: 15,
      seedMs: 29000,
      finalMs: 28100,
      course: "LCM",
      place: 3,
      isDq: false,
      status: "OK",
      round: "F",
      splits: [],
    },
  ],
  warnings: [],
};

// 1. Extracción desde ParsedFile filtrada a JSWIM
console.log("-> 1. Validando extracción desde archivo importado (buildClubGeneralSummaryFromParsed)...");
const fromParsed = buildClubGeneralSummaryFromParsed(parsedSample, {
  targetClubCode: "JSWIM",
  representationType: "club",
});

assert.strictEqual(fromParsed.clubCode, "JSWIM");
assert.strictEqual(fromParsed.clubName, "J Swim Club Lara");
assert.strictEqual(fromParsed.associationName, "ADAEL");
assert.strictEqual(fromParsed.stateName, "Lara");
assert.strictEqual(fromParsed.totals.athletes, 2);
assert.strictEqual(fromParsed.totals.femaleAthletes, 1);
assert.strictEqual(fromParsed.totals.maleAthletes, 1);
assert.strictEqual(fromParsed.totals.results, 3);
assert.strictEqual(fromParsed.totals.validResults, 2);
assert.strictEqual(fromParsed.totals.dqResults, 1);
assert.strictEqual(fromParsed.totals.resultsWithSplits, 2);
assert.strictEqual(fromParsed.totals.totalSplits, 3);
assert.strictEqual(fromParsed.improvements.comparableWithSeed, 2);
assert.strictEqual(fromParsed.improvements.improvedCount, 2);
assert.strictEqual(fromParsed.improvements.improvementRatePct, 100);
assert.strictEqual(fromParsed.improvements.totalSavedMs, 2400);
assert.strictEqual(fromParsed.improvements.bestImprovement?.athleteName, "Mendoza, Valeria");
assert.strictEqual(fromParsed.improvements.bestImprovement?.savedMs, 1300);
assert.strictEqual(fromParsed.medalsAndPoints.gold, 1);
assert.strictEqual(fromParsed.medalsAndPoints.silver, 1);
assert.strictEqual(fromParsed.medalsAndPoints.bronze, 0);
assert.ok((fromParsed.medalsAndPoints.peakAqua?.points ?? 0) > 400);
assert.strictEqual(fromParsed.dataQuality.missingDobAthletes, 1);
assert.strictEqual(fromParsed.dataQuality.missingFedIdAthletes, 1);
assert.strictEqual(fromParsed.dataQuality.dqEvents.length, 1);
assert.strictEqual(fromParsed.byStroke.length, 2);

// 2. Extracción consolidada desde resultados persistidos (incluyendo representación por Estado)
console.log("-> 2. Validando resumen consolidado desde base de datos (buildClubGeneralSummaryFromResults)...");
const fromDb = buildClubGeneralSummaryFromResults(
  [
    {
      id: "r1",
      athlete_id: "ath-1",
      origin_team: "JSWIM",
      representation_type: "club",
      representation_code: "JSWIM",
      representation_name: "J Swim Club Lara",
      seed_time_ms: 28000,
      final_time_ms: 27300,
      is_dq: false,
      course: "LCM",
      place: 1,
      aqua_points: 635,
      meets: { id: "m1", name: "Estadal Lara", start_date: "2026-04-01" },
      events: { distance: 50, stroke: 1, is_relay: false },
      splits: [{ split_distance: 50 }],
    },
    {
      id: "r2",
      athlete_id: "ath-1",
      origin_team: "LAR",
      representation_type: "estado",
      representation_code: "LAR",
      representation_name: "Lara",
      seed_time_ms: 61000,
      final_time_ms: 60100,
      is_dq: false,
      course: "LCM",
      place: 2,
      aqua_points: 670,
      meets: { id: "m2", name: "Juegos Nacionales", start_date: "2026-05-15" },
      events: { distance: 100, stroke: 1, is_relay: false },
      splits: [{ split_distance: 50 }, { split_distance: 100 }],
    },
  ],
  [
    {
      id: "ath-1",
      first_name: "Valeria",
      last_name: "Mendoza",
      birth_date: "2010-05-14",
      gender: "F",
      club_id: "c1",
      club_name: "J Swim Club Lara",
      asociacion_name: "ADAEL",
      estado_name: "Lara",
      team_code: "JSWIM",
      federation_id: "V29000111",
    },
  ],
  { clubId: "c1", clubCode: "JSWIM", clubName: "J Swim Club Lara" }
);

assert.strictEqual(fromDb.totals.results, 2);
assert.strictEqual(fromDb.meetNames.length, 2);
assert.strictEqual(fromDb.representationCounts.club, 1);
assert.strictEqual(fromDb.representationCounts.estado, 1);
assert.strictEqual(fromDb.medalsAndPoints.peakAqua?.points, 670);
assert.strictEqual(fromDb.improvements.totalSavedMs, 1600);

// 3. Texto ejecutivo compartible
const text = formatClubSummaryText(fromDb);
assert.ok(text.includes("J Swim Club Lara"));
assert.ok(text.includes("JSWIM"));
assert.ok(text.includes("Club (1)"));
assert.ok(text.includes("Estado (1)"));

console.log("\n✅ TODOS LOS TESTS DE RESUMEN GENERAL DEL CLUB PASARON (0 fallos)");
