import assert from "node:assert";
import {
  buildTeamManager8RosterCl2,
  buildTeamManager8RosterHy3,
  buildTeamManagerRosterPdfData,
  computeHy3LineChecksum,
  type TeamManagerAthlete,
  type TeamManagerClubInfo,
} from "../lib/hytek/teamManagerRosterFormat.ts";

console.log("=== INICIANDO TESTS FORMATO HY-TEK TEAM MANAGER 8.0 (ZIP CL2/HY3 + PDF) ===\n");

const club: TeamManagerClubInfo = {
  code: "JSWIM",
  name: "CENTRO DE ENTRENAMIENTO JSWIM",
  city: "BARQUISIMETO",
  postal_code: "3001",
  country_code: "VEN",
  licensed_to: "Club Deportivo Stade Francais",
};

// Pasados intencionalmente desordenados para validar orden alfabético por apellido
const athletes: TeamManagerAthlete[] = [
  {
    first_name: "Miranda",
    last_name: "Villegas",
    middle_initial: "V",
    gender: "F",
    birth_date: "2011-01-03",
    federation_id: "33.961.139",
    group: "DA",
    team_code: "JSWIM",
  },
  {
    first_name: "Eduardo",
    last_name: "Alvizu",
    middle_initial: "A",
    gender: "M",
    birth_date: "2010-02-27",
    federation_id: "33.440.206",
    group: "DA",
    team_code: "JSWIM",
  },
  {
    first_name: "Manuel",
    last_name: "Cabré",
    middle_initial: "A",
    gender: "M",
    birth_date: "2010-08-13",
    federation_id: "33.633.356",
    group: "DA",
    team_code: "JSWIM",
  },
];

const refDate = new Date(2026, 10, 2, 20, 42, 0); // 2026-11-02 8:42 PM

// 1. Validar CFILE01.CL2 (SDIF v3 TM 8.0)
console.log("-> 1. Validando CFILE01.CL2 (160 chars/línea, A0, C1, D0+D3 pareados, Z0)...");
const cl2 = buildTeamManager8RosterCl2(club, athletes, { fileDate: refDate, year: 2026 });
assert.ok(cl2.endsWith("\r\n"));
const cl2Lines = cl2.split("\r\n").filter(Boolean);
assert.strictEqual(cl2Lines.length, 2 + athletes.length * 2 + 1); // A0 + C1 + (D0+D3)*3 + Z0 = 9 líneas
assert.ok(cl2Lines.every((l) => l.length === 160));

assert.strictEqual(cl2Lines[0]!.slice(0, 43), "A01V3      20Swimmers Only                 ");
assert.strictEqual(cl2Lines[0]!.slice(150, 154), "TM43");
assert.strictEqual(cl2Lines[1]!.slice(0, 17), "C11          JSWI");
assert.strictEqual(cl2Lines[1]!.slice(17, 47).trim(), "CENTRO DE ENTRENAMIENTO JSWIM");

// Verificar orden alfabético: Alvizu primero, Cabré segundo, Villegas tercero
const d0Lines = cl2Lines.filter((l) => l.startsWith("D0"));
const d3Lines = cl2Lines.filter((l) => l.startsWith("D3"));
assert.strictEqual(d0Lines.length, 3);
assert.strictEqual(d3Lines.length, 3);
assert.strictEqual(d0Lines[0]!.slice(11, 39).trim(), "Alvizu, Eduardo A");
assert.strictEqual(d0Lines[0]!.slice(39, 55).trim(), "33.440.206");
assert.strictEqual(d0Lines[0]!.slice(55, 66), "0227201016M");
assert.strictEqual(d3Lines[0]!.slice(0, 12), "D333.440.206");
assert.strictEqual(d3Lines[0]!.slice(31, 46), "X FFFFFFFFFFFFF");

assert.strictEqual(d0Lines[1]!.slice(11, 39).trim(), "Cabré, Manuel A");
assert.strictEqual(d0Lines[2]!.slice(11, 39).trim(), "Villegas, Miranda V");

const z0 = cl2Lines[cl2Lines.length - 1]!;
assert.strictEqual(z0.slice(0, 2), "Z0");
assert.strictEqual(z0.slice(11, 43).trim(), "02Successful Build on 11-02-2026");

// 2. Validar HFILE001.HY3 (130 chars/línea + checksum exacto Win-1252)
console.log("-> 2. Validando HFILE001.HY3 (130 chars/línea, A1/C1/C2/C3/D1 + checksums)...");
const hy3 = buildTeamManager8RosterHy3(club, athletes, { fileDate: refDate, year: 2026 });
assert.ok(hy3.endsWith("\r\n"));
const hy3Lines = hy3.split("\r\n").filter(Boolean);
assert.strictEqual(hy3Lines.length, 4 + athletes.length); // A1, C1, C2, C3 + 3 D1
assert.ok(hy3Lines.every((l) => l.length === 130));

// Verificar cada checksum
for (const l of hy3Lines) {
  const data128 = l.slice(0, 128);
  const chk = l.slice(128, 130);
  assert.strictEqual(chk, computeHy3LineChecksum(data128));
}

assert.strictEqual(hy3Lines[0]!.slice(0, 29), "A103Rosters Only             ");
assert.strictEqual(hy3Lines[0]!.slice(44, 58), "Win-TM 8.0Dh  ");
assert.strictEqual(hy3Lines[0]!.slice(74, 103).trim(), "Club Deportivo Stade Francais");

assert.strictEqual(hy3Lines[1]!.slice(0, 37).trimEnd(), "C1JSWIMCENTRO DE ENTRENAMIENTO JSWIM");
assert.strictEqual(hy3Lines[1]!.slice(119, 122), "AGE");
assert.strictEqual(hy3Lines[2]!.slice(62, 74), "BARQUISIMETO");
assert.strictEqual(hy3Lines[2]!.slice(104, 111), "VEN OTH");

const d1Lines = hy3Lines.filter((l) => l.startsWith("D1"));
assert.strictEqual(d1Lines[0]!.slice(2, 3), "M");
assert.strictEqual(d1Lines[0]!.slice(8, 28).trim(), "Alvizu");
assert.strictEqual(d1Lines[0]!.slice(28, 48).trim(), "Eduardo");
assert.strictEqual(d1Lines[0]!.slice(68, 69), "A");
assert.strictEqual(d1Lines[0]!.slice(69, 83).trim(), "33.440.206");
assert.strictEqual(d1Lines[0]!.slice(88, 96), "02272010");
assert.strictEqual(d1Lines[0]!.slice(96, 99).trim(), "16");
assert.strictEqual(d1Lines[0]!.slice(108, 110), "DA");
assert.strictEqual(d1Lines[1]!.slice(8, 28).trim(), "Cabré");

// 3. Validar datos estructurados del PDF Athlete Roster (TM 8.0)
console.log("-> 3. Validando datos PDF Athlete Roster (HY-TEK's TEAM MANAGER 8.0)...");
const pdfData = buildTeamManagerRosterPdfData(club, athletes, { fileDate: refDate, year: 2026 });
assert.strictEqual(pdfData.licensedTo, "Club Deportivo Stade Francais");
assert.strictEqual(pdfData.softwareLabel, "HY-TEK's TEAM MANAGER 8.0");
assert.strictEqual(pdfData.dateLabel, "2/11/2026");
assert.strictEqual(pdfData.title, "Athlete Roster");
assert.strictEqual(pdfData.clubHeader, "CENTRO DE ENTRENAMIENTO JSWIM [JSWIM]");
assert.strictEqual(pdfData.totalAthletes, 3);
assert.deepStrictEqual(
  pdfData.rows.map((r) => r.name),
  ["Eduardo Alvizu", "Manuel Cabré", "Miranda Villegas"]
);
assert.strictEqual(pdfData.rows[0]!.birthdate, "27/2/2010");
assert.strictEqual(pdfData.rows[0]!.age, "16");
assert.strictEqual(pdfData.rows[0]!.idNumber, "33.440.206");
assert.strictEqual(pdfData.rows[0]!.group, "/DA");
assert.strictEqual(pdfData.rows[0]!.team1, "JSWIM");

console.log("\n✅ TODOS LOS TESTS DE FORMATO ZIP (CL2/HY3) Y PDF ATHLETE ROSTER PASARON (0 fallos)");
