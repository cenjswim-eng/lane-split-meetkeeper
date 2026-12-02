import assert from "node:assert/strict";
import {
  normalizeTeamCodeHy3,
  normalizeHy3Text,
  normalizeTeamInput,
  normalizeAthleteInput,
  checkDuplicateAthlete,
  transferAthlete,
  calculateRosterCategory,
} from "../lib/hytek/rosterService.ts";
import type { RosterAthlete } from "../types/roster.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

test("HY3 normalization enforces upper team_code <= 5 and cleans double spaces/accents", () => {
  assert.equal(normalizeTeamCodeHy3(" j swim! "), "JSWIM");
  assert.equal(normalizeTeamCodeHy3("un"), "UN");
  assert.equal(normalizeHy3Text("  Pérez   Ñáñez 🏊 ", 20), "Perez Nanez");

  const team = normalizeTeamInput({
    team_code: " jswim ",
    name: "Club Natación   Ñandú Barquisimeto Larga Descripción",
    lsc_code: "lar",
    country_code: "ven",
  });
  assert.equal(team.team_code, "JSWIM");
  assert.equal(team.name.length, 30);
  assert.equal(team.short_name.length, 16);
  assert.equal(team.lsc_code, "LAR");
  assert.equal(team.country_code, "VEN");

  const ath = normalizeAthleteInput({
    team_id: null,
    first_name: "José   María  ",
    last_name: "Pérez  Ñáñez",
    middle_initial: "c",
    gender: "M",
    birth_date: "2012-05-14",
    federation_id: "v-12.345.678",
  });
  assert.equal(ath.first_name, "Jose Maria");
  assert.equal(ath.last_name, "Perez Nanez");
  assert.equal(ath.middle_initial, "C");
  assert.equal(ath.federation_id, "V12345678");
  assert.equal(ath.is_unattached, true);
});

test("checkDuplicateAthlete detects exact federation_id and accent/case fuzzy name+dob", () => {
  const existing: RosterAthlete[] = [
    {
      id: "ath-100",
      team_id: "team-1",
      first_name: "Jose",
      last_name: "Perez",
      gender: "M",
      birth_date: "2012-05-14",
      federation_id: "V12345678",
      country_code: "VEN",
      is_unattached: false,
      status: "ACTIVE",
    },
  ];

  // Exacto por federation_id (incluso con formato distinto)
  const dupFed = checkDuplicateAthlete(
    { first_name: "Otro", last_name: "Nombre", birth_date: "2012-05-14", federation_id: "v-12.345.678" },
    existing
  );
  assert.equal(dupFed.isDuplicate, true);
  assert.equal(dupFed.matchType, "exact_federation_id");
  assert.equal(dupFed.existingAthlete?.id, "ath-100");
  assert.deepEqual(dupFed.suggestedActions, ["update", "transfer", "cancel"]);

  // Exacto por nombre ignorando acentos y mayúsculas + mismo DOB
  const dupName = checkDuplicateAthlete(
    { first_name: "JOSÉ", last_name: "PÉREZ", birth_date: "2012-05-14" },
    existing
  );
  assert.equal(dupName.isDuplicate, true);
  assert.equal(dupName.matchType, "exact_name_dob");

  // Difuso por pequeño typo en apellido + mismo DOB
  const dupFuzzy = checkDuplicateAthlete(
    { first_name: "Jose", last_name: "Peres", birth_date: "2012-05-14" },
    existing
  );
  assert.equal(dupFuzzy.isDuplicate, true);
  assert.equal(dupFuzzy.matchType, "fuzzy_name_dob");

  // Distinto DOB -> no duplicado
  const notDup = checkDuplicateAthlete(
    { first_name: "Jose", last_name: "Perez", birth_date: "2011-05-14" },
    existing
  );
  assert.equal(notDup.isDuplicate, false);
});

test("transferAthlete changes team_id/unattached while preserving athlete id & profile", () => {
  const ath: RosterAthlete = {
    id: "ath-keep-id",
    team_id: "team-old",
    first_name: "Ana",
    last_name: "Gomez",
    gender: "F",
    birth_date: "2013-07-20",
    federation_id: "V98765432",
    country_code: "VEN",
    is_unattached: false,
    status: "ACTIVE",
  };

  const toClub = transferAthlete(ath, { targetTeamId: "team-new", targetTeamCode: "MIR" });
  assert.equal(toClub.id, "ath-keep-id");
  assert.equal(toClub.team_id, "team-new");
  assert.equal(toClub.is_unattached, false);
  assert.equal(toClub.federation_id, "V98765432");

  const toUn = transferAthlete(toClub, { targetTeamId: null, markUnattached: true });
  assert.equal(toUn.id, "ath-keep-id");
  assert.equal(toUn.team_id, null);
  assert.equal(toUn.is_unattached, true);
});

test("calculateRosterCategory computes current age, Dec 31 age, and category classification", () => {
  const cat = calculateRosterCategory("2013-11-10", new Date("2026-06-01T12:00:00Z"), 2026);
  assert.equal(cat.currentAge, 12);
  assert.equal(cat.ageAtDec31, 13);
  assert.equal(cat.ageGroupCode, "13-14");
  assert.equal(cat.categoryLabel, "Juvenil A (13-14)");
});

console.log(`\nAll ${passed} rosterService tests passed!`);
