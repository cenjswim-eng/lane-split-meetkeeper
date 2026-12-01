/**
 * Runner directo para validar el Motor de Importación Federativa y Anti-Duplicados
 * usando agy-node --experimental-strip-types.
 */

import assert from "node:assert";
import {
  normalizeDisplayText,
  normalizeComparableText,
  parseStrictDateToIso,
  resolveClubHierarchy,
  runFederativeImportEngine,
  filterHierarchicalResults,
  getConsolidatedAthleteProfile,
  type FederatedAthleteRecord,
  type FederatedResultRecord,
} from "../lib/hytek-bridge/federative-import-engine.ts";

console.log("=== INICIANDO VALIDACIÓN MOTOR FEDERATIVO Y ANTI-DUPLICADOS ===\n");

// 1. Normalización de texto y fechas
console.log("-> 1. Validando normalización de nombres y fechas (Excel, DD/MM/YYYY, MM-DD-YYYY, inválidas)...");
assert.strictEqual(normalizeDisplayText("  maría   de  los  ángeles  "), "María de los Ángeles");
assert.strictEqual(normalizeComparableText("  Pérez Núñez, María José  "), "PEREZ NUNEZ MARIA JOSE");
assert.strictEqual(parseStrictDateToIso("14/05/2010"), "2010-05-14");
assert.strictEqual(parseStrictDateToIso("05-14-2010"), "2010-05-14");
assert.strictEqual(parseStrictDateToIso("05142010"), "2010-05-14");
assert.strictEqual(parseStrictDateToIso(40312), "2010-05-14");
assert.strictEqual(parseStrictDateToIso("2010-05-14T18:30:00Z"), "2010-05-14");
assert.strictEqual(parseStrictDateToIso("2025-02-29"), null);
assert.strictEqual(parseStrictDateToIso("2024-02-29"), "2024-02-29");
assert.strictEqual(parseStrictDateToIso("31/02/2026"), null);
console.log("   [OK] Normalización estricta de texto y fechas validada.");

// 2. Jerarquía federativa de clubes
console.log("\n-> 2. Validando jerarquía Federación -> Estado -> Asociación -> Club...");
const knownClub = resolveClubHierarchy("JSWIM", "Centro Acuático JSwim");
assert.strictEqual(knownClub.isNewPending, false);
assert.strictEqual(knownClub.club.association_code, "ADAEL");
assert.strictEqual(knownClub.club.state_name, "Lara");
assert.strictEqual(knownClub.club.federation_code, "FEVEDA");
assert.strictEqual(knownClub.club.affiliation_status, "afiliado");

const unknownClub = resolveClubHierarchy("NEWCLUB99", "Club Nuevo Futuro");
assert.strictEqual(unknownClub.isNewPending, true);
assert.strictEqual(unknownClub.club.affiliation_status, "pendiente_de_asignacion");
console.log("   [OK] Jerarquía federativa y clubes pendientes validados.");

// 3. Cascada Anti-Duplicados (Niveles 1-4), protección birth_date e historial de clubes
console.log("\n-> 3. Validando cascada anti-duplicados niveles 1-4, conflictos DOB y cambios de club...");
const existingAthletes: FederatedAthleteRecord[] = [
  {
    id: "ath-1",
    federation_id_number: "V-20123456",
    federation_id: "FEVEDA",
    first_name: "Juan Carlos",
    last_name: "Pérez Gómez",
    normalized_full_name: "JUAN CARLOS PEREZ GOMEZ",
    birth_date: "2010-05-14",
    gender: "M",
    current_club_id: "club-jswim",
    current_club_code: "JSWIM",
    last_meet_date: "2026-03-01",
    club_history: [
      {
        club_id: "club-jswim",
        club_code: "JSWIM",
        club_name: "Centro Acuático JSwim",
        from_date: "2026-03-01",
        to_date: null,
        reason: "registro_inicial",
      },
    ],
  },
  {
    id: "ath-2",
    federation_id_number: null,
    federation_id: "FEVEDA",
    first_name: "María Valentina",
    last_name: "Rodríguez Silva",
    normalized_full_name: "MARIA VALENTINA RODRIGUEZ SILVA",
    birth_date: "2011-08-22",
    gender: "F",
    current_club_id: "club-hocal",
    current_club_code: "HOCAL",
    last_meet_date: "2026-03-01",
    club_history: [
      {
        club_id: "club-hocal",
        club_code: "HOCAL",
        club_name: "Hogar Canario Larense",
        from_date: "2026-03-01",
        to_date: null,
        reason: "registro_inicial",
      },
    ],
  },
];

const report = runFederativeImportEngine({
  existingAthletes,
  meetDateOverride: "2026-11-17",
  incomingAthletes: [
    {
      key: "k1",
      federation_id_number: "V-20123456",
      first_name: "Juan Carlos",
      last_name: "Perez Gomez",
      birth_date: "2010-06-14",
      gender: "M",
      club_code: "PIBOL",
    },
    {
      key: "k2",
      federation_id_number: "FEV-99887",
      first_name: "María",
      last_name: "Rodríguez",
      birth_date: "22/08/2011",
      gender: "F",
      club_code: "HOCAL",
    },
    {
      key: "k3",
      first_name: "Sofía",
      last_name: "Mendoza",
      birth_date: "10/01/2012",
      gender: "F",
      club_code: "ACUANUEVO",
      club_name: "Club Acuático Nuevo",
    },
  ],
  incomingResults: [
    {
      athleteKey: "k1",
      meet_name: "JDNJ 2026",
      meet_date: "2026-11-17",
      distance: 100,
      stroke: 1,
      course: "LCM",
      round: "F",
      final_time_ms: 54200,
      seed_time_ms: 55000,
      status: "OK",
      place: 1,
    },
  ],
});

assert.strictEqual(report.athletesMatchedDuplicatesAvoided, 2);
assert.strictEqual(report.athletesCreated, 1);
assert.strictEqual(report.federationIdsBackfilled, 1);
assert.strictEqual(report.clubTransfersRecorded, 1);

const ath1 = report.athletes.find((a) => a.id === "ath-1")!;
assert.strictEqual(ath1.birth_date, "2010-05-14", "No debe sobrescribir birth_date existente");
assert.strictEqual(ath1.current_club_code, "PIBOL");
assert.strictEqual(ath1.club_history.length, 2);
assert(report.conflicts.some((c) => c.conflict_type === "birth_date_mismatch"));
assert(report.conflicts.some((c) => c.conflict_type === "pending_club_assignment"));

const ath2 = report.athletes.find((a) => a.id === "ath-2")!;
assert.strictEqual(ath2.federation_id_number, "FEV-99887");

const consolidated = getConsolidatedAthleteProfile("ath-1", report.athletes, report.results);
assert.strictEqual(consolidated?.results[0]?.club_code_at_meet, "PIBOL");
console.log("   [OK] Cascada 4 niveles, protección birth_date, historial de clubes y conflictos validados.");

// 4. Control Anti-Duplicados de Resultados
console.log("\n-> 4. Validando control anti-duplicados de resultados y auditoría de cambios...");
const existingResults: FederatedResultRecord[] = [
  {
    id: "r1",
    athlete_id: "ath-1",
    club_id_at_meet: "club-jswim",
    club_code_at_meet: "JSWIM",
    association_code: "ADAEL",
    state_name: "Lara",
    federation_code: "FEVEDA",
    meet_name: "JDNJ 2026",
    meet_date: "2026-11-17",
    event_code: "100_FREE",
    distance: 100,
    stroke: 1,
    course: "LCM",
    round: "F",
    final_time_ms: 60500,
    seed_time_ms: 61000,
    status: "OK",
    place: 2,
  },
  {
    id: "r2",
    athlete_id: "ath-1",
    club_id_at_meet: "club-jswim",
    club_code_at_meet: "JSWIM",
    association_code: "ADAEL",
    state_name: "Lara",
    federation_code: "FEVEDA",
    meet_name: "JDNJ 2026",
    meet_date: "2026-11-17",
    event_code: "50_FREE",
    distance: 50,
    stroke: 1,
    course: "LCM",
    round: "P",
    final_time_ms: 28100,
    seed_time_ms: 28500,
    status: "OK",
    place: 1,
  },
];

const dedupReport = runFederativeImportEngine({
  existingAthletes: [existingAthletes[0]!],
  existingResults,
  meetDateOverride: "2026-11-17",
  incomingAthletes: [
    {
      key: "k1",
      federation_id_number: "V-20123456",
      first_name: "Juan Carlos",
      last_name: "Pérez Gómez",
      birth_date: "2010-05-14",
      club_code: "JSWIM",
    },
  ],
  incomingResults: [
    {
      athleteKey: "k1",
      meet_name: "JDNJ 2026",
      meet_date: "2026-11-17",
      distance: 100,
      stroke: 1,
      course: "LCM",
      round: "F",
      final_time_ms: 60500,
      seed_time_ms: 61000,
      status: "OK",
      place: 2,
    },
    {
      athleteKey: "k1",
      meet_name: "JDNJ 2026",
      meet_date: "2026-11-17",
      distance: 50,
      stroke: 1,
      course: "LCM",
      round: "P",
      final_time_ms: null,
      seed_time_ms: 28500,
      status: "DQ",
      place: null,
    },
  ],
});

assert.strictEqual(dedupReport.resultsSkippedDuplicate, 1);
assert.strictEqual(dedupReport.resultsUpdated, 1);
assert.strictEqual(dedupReport.resultsAdded, 0);
assert.strictEqual(dedupReport.resultChanges.length, 1);
assert.strictEqual(dedupReport.resultChanges[0]!.new_status, "DQ");

const filteredLara = filterHierarchicalResults(dedupReport.results, {
  federationCode: "FEVEDA",
  stateName: "Lara",
  associationCode: "ADAEL",
  clubCode: "JSWIM",
});
assert.strictEqual(filteredLara.length, 2);
console.log("   [OK] Deduplicación compuesta, auditoría de cambios y reporte jerárquico validados.");

console.log("\n========================================================");
console.log("TODAS LAS PRUEBAS DEL MOTOR FEDERATIVO PASARON (4/4)");
console.log("========================================================\n");
