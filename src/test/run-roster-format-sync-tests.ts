import assert from "node:assert/strict";
import {
  buildTeamManager8RosterCl2,
  buildTeamManager8RosterHy3,
  buildTeamManagerRosterPdfData,
  findAthletesNeedingRosterNormalization,
  formatRosterCedula,
  formatRosterTitleCase,
  normalizeRosterPersonData,
  type TeamManagerAthlete,
  type TeamManagerClubInfo,
} from "../lib/hytek/teamManagerRosterFormat.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

test("formatRosterCedula formats Venezuelan IDs with thousands dots and strips V-/spaces", () => {
  assert.equal(formatRosterCedula("33440206"), "33.440.206");
  assert.equal(formatRosterCedula("V-33440206"), "33.440.206");
  assert.equal(formatRosterCedula("v 33.440.206 "), "33.440.206");
  assert.equal(formatRosterCedula("E-18104633"), "18.104.633");
  assert.equal(formatRosterCedula("9123456"), "9.123.456");
  assert.equal(formatRosterCedula("33.440.206"), "33.440.206");
  assert.equal(formatRosterCedula("APE200412F"), "APE200412F");
  assert.equal(formatRosterCedula(""), "");
  assert.equal(formatRosterCedula(null), "");
});

test("formatRosterTitleCase preserves Spanish accents and lowercase connectors", () => {
  assert.equal(formatRosterTitleCase("ALVIZU"), "Alvizu");
  assert.equal(formatRosterTitleCase("  CABRÉ  "), "Cabré");
  assert.equal(formatRosterTitleCase("MARÍA JOSÉ"), "María José");
  assert.equal(formatRosterTitleCase("MARIA DE LOS ANGELES"), "Maria de los Angeles");
  assert.equal(formatRosterTitleCase("DE LA CRUZ"), "De la Cruz");
  assert.equal(formatRosterTitleCase("jean-paul o'connor"), "Jean-Paul O'Connor");
});

test("normalizeRosterPersonData extracts trailing middle initial and normalizes commas", () => {
  const n1 = normalizeRosterPersonData({
    first_name: "EDUARDO A",
    last_name: "ALVIZU",
    middle_initial: null,
    federation_id: "V-33440206",
    gender: "m",
  });
  assert.equal(n1.first_name, "Eduardo");
  assert.equal(n1.last_name, "Alvizu");
  assert.equal(n1.middle_initial, "A");
  assert.equal(n1.federation_id, "33.440.206");
  assert.equal(n1.gender, "M");
  assert.equal(n1.displayName, "Eduardo Alvizu");
  assert.equal(n1.rosterName, "Alvizu, Eduardo");

  const n2 = normalizeRosterPersonData({
    first_name: "",
    last_name: "CABRÉ, MANUEL A",
    federation_id: "33633356",
    gender: "M",
  });
  assert.equal(n2.first_name, "Manuel");
  assert.equal(n2.last_name, "Cabré");
  assert.equal(n2.middle_initial, "A");
  assert.equal(n2.federation_id, "33.633.356");
});

test("findAthletesNeedingRosterNormalization detects legacy rows and ignores compliant ones", () => {
  const existing = [
    {
      id: "ok-1",
      first_name: "Eduardo",
      last_name: "Alvizu",
      middle_initial: "A",
      federation_id: "33.440.206",
      gender: "M",
    },
    {
      id: "fix-1",
      first_name: "MANUEL A",
      last_name: "CABRÉ",
      middle_initial: null,
      federation_id: "V-33633356",
      gender: "M",
    },
    {
      id: "fix-2",
      first_name: "miranda",
      last_name: "villegas",
      middle_initial: "v",
      federation_id: "33961139",
      gender: "F",
    },
  ];

  const diffs = findAthletesNeedingRosterNormalization(existing);
  assert.equal(diffs.length, 2);
  assert.equal(diffs[0]!.id, "fix-1");
  assert.deepEqual(diffs[0]!.patch, {
    first_name: "Manuel",
    last_name: "Cabré",
    middle_initial: "A",
    federation_id: "33.633.356",
  });
  assert.equal(diffs[1]!.id, "fix-2");
  assert.deepEqual(diffs[1]!.patch, {
    first_name: "Miranda",
    last_name: "Villegas",
    middle_initial: "V",
    federation_id: "33.961.139",
  });
});

test("TM 8.0 CL2, HY3 and PDF builders automatically output normalized Title Case and dotted cedulas", () => {
  const club: TeamManagerClubInfo = {
    code: "JSWIM",
    name: "CENTRO DE ENTRENAMIENTO JSWIM",
  };
  const messyAthletes: TeamManagerAthlete[] = [
    {
      first_name: "EDUARDO A",
      last_name: "ALVIZU",
      gender: "M",
      birth_date: "2010-02-27",
      federation_id: "V33440206",
      team_code: "JSWIM",
    },
    {
      first_name: "MANUEL",
      last_name: "CABRÉ",
      middle_initial: "a",
      gender: "M",
      birth_date: "2010-08-13",
      federation_id: "33633356",
      team_code: "JSWIM",
    },
  ];

  const refDate = new Date(2026, 10, 2, 20, 42, 0);
  const pdf = buildTeamManagerRosterPdfData(club, messyAthletes, { fileDate: refDate, year: 2026 });
  assert.equal(pdf.rows[0]!.name, "Eduardo Alvizu");
  assert.equal(pdf.rows[0]!.idNumber, "33.440.206");
  assert.equal(pdf.rows[1]!.name, "Manuel Cabré");
  assert.equal(pdf.rows[1]!.idNumber, "33.633.356");

  const cl2 = buildTeamManager8RosterCl2(club, messyAthletes, { fileDate: refDate, year: 2026 });
  const d0 = cl2.split("\r\n").filter((l) => l.startsWith("D0"));
  assert.equal(d0[0]!.slice(11, 39).trim(), "Alvizu, Eduardo A");
  assert.equal(d0[0]!.slice(39, 55).trim(), "33.440.206");

  const hy3 = buildTeamManager8RosterHy3(club, messyAthletes, { fileDate: refDate, year: 2026 });
  const d1 = hy3.split("\r\n").filter((l) => l.startsWith("D1"));
  assert.equal(d1[0]!.slice(8, 28).trim(), "Alvizu");
  assert.equal(d1[0]!.slice(28, 48).trim(), "Eduardo");
  assert.equal(d1[0]!.slice(68, 69), "A");
  assert.equal(d1[0]!.slice(69, 83).trim(), "33.440.206");
});

console.log(`\n${passed}/${passed} roster format sync tests passed.`);
